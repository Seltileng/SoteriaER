-- SoteriaER — imported hospital listings + PostGIS nearby search.
-- Run after supabase/demo.sql. Idempotent.

-- Supabase installs an event trigger that auto-enables RLS on newly created
-- tables. PostGIS owns spatial_ref_sys, so the extension creation itself
-- needs that trigger briefly paused (and restored immediately afterwards).
do $$
begin
  if exists (select 1 from pg_event_trigger where evtname = 'ensure_rls') then
    execute 'alter event trigger ensure_rls disable';
  end if;
end;
$$;
create extension if not exists postgis;
do $$
begin
  if exists (select 1 from pg_event_trigger where evtname = 'ensure_rls') then
    execute 'alter event trigger ensure_rls enable';
  end if;
end;
$$;

-- Imported records keep their original dataset fields. `phone` is only for
-- claimed/staff-managed hospitals; imported rows carry the dataset's
-- emergency_number unchanged instead of forcing it into the phone field.
alter table public.hospitals add column if not exists source_id text;
alter table public.hospitals add column if not exists country text;
alter table public.hospitals add column if not exists state_province text;
alter table public.hospitals add column if not exists emergency_number text;

-- Names are not unique in the worldwide dataset (different countries can
-- share a hospital name), so identity is source_id for imports and id for
-- everything else. Keep every row distinct.
alter table public.hospitals drop constraint if exists hospitals_name_key;
drop index if exists public.hospitals_name_key;

alter table public.hospitals alter column phone drop not null;
alter table public.hospitals drop constraint if exists hospitals_phone_len;
alter table public.hospitals
  add constraint hospitals_phone_len
  check (phone is null or char_length(phone) between 7 and 30);

alter table public.hospitals drop constraint if exists hospitals_source_id_len;
alter table public.hospitals
  add constraint hospitals_source_id_len
  check (source_id is null or char_length(source_id) between 1 and 64);

alter table public.hospitals drop constraint if exists hospitals_source_id_key;
drop index if exists public.hospitals_source_id_key;
alter table public.hospitals
  add constraint hospitals_source_id_key unique (source_id);
create index if not exists hospitals_country_idx
  on public.hospitals (country);
create index if not exists hospitals_listed_idx
  on public.hospitals (is_demo, verified);

-- ------------------------------------------------------------ PostGIS location
alter table public.hospitals add column if not exists location geography(Point, 4326);

-- Backfill existing rows without refreshing their status timestamps.
alter table public.hospitals disable trigger hospitals_touch_updated_at;
update public.hospitals
set location = ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography
where location is null;
alter table public.hospitals enable trigger hospitals_touch_updated_at;

create or replace function public.set_hospital_location()
returns trigger
language plpgsql
as $$
begin
  if new.lat is null or new.lng is null then
    new.location := null;
  else
    new.location := ST_SetSRID(ST_MakePoint(new.lng, new.lat), 4326)::geography;
  end if;
  return new;
end;
$$;

drop trigger if exists hospitals_set_location on public.hospitals;
create trigger hospitals_set_location
  before insert or update of lat, lng on public.hospitals
  for each row execute function public.set_hospital_location();

create index if not exists hospitals_location_gix
  on public.hospitals using gist (location);

-- ------------------------------------------------------------ nearby query
-- Returns only rows inside the visible bounding box (and/or radius) with a
-- stable page of results. Imported unverified listings are public here, but
-- alerts remain blocked for unverified rows in the API. Real and demo modes
-- are always separated by p_demo.
create or replace function public.nearby_hospitals(
  p_demo boolean default false,
  p_south double precision default null,
  p_west double precision default null,
  p_north double precision default null,
  p_east double precision default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_m double precision default null,
  p_limit integer default 100,
  p_offset integer default 0
)
returns table (
  id uuid,
  name text,
  phone text,
  lat double precision,
  lng double precision,
  accepting boolean,
  beds boolean,
  oxygen boolean,
  blood boolean,
  verified boolean,
  updated_at timestamptz,
  is_demo boolean,
  source_id text,
  country text,
  state_province text,
  emergency_number text,
  distance_km double precision,
  total_count bigint
)
language sql
stable
as $$
with params as (
  select
    case
      when p_lat is not null and p_lng is not null
        then ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography
      else null
    end as origin
),
candidates as (
  select
    h.id,
    h.name,
    h.phone,
    h.lat,
    h.lng,
    h.accepting,
    h.beds,
    h.oxygen,
    h.blood,
    h.verified,
    h.updated_at,
    h.is_demo,
    h.source_id,
    h.country,
    h.state_province,
    h.emergency_number,
    case
      when params.origin is not null and h.location is not null
        then ST_Distance(h.location, params.origin) / 1000.0
      else null
    end as distance_km
  from public.hospitals h
  cross join params
  where h.is_demo = coalesce(p_demo, false)
    and (h.verified or h.source_id is not null)
    and (
      p_south is null or p_west is null or p_north is null or p_east is null
      or (
        h.location is not null
        and (
          case
            -- Full-world view: geography envelopes cannot span 360 degrees.
            when p_west <= -180 and p_east >= 180 then
              h.lat between p_south and p_north
            -- Normal viewport: use the indexed geography column.
            when p_west <= p_east and (p_east - p_west) < 180 then
              ST_Intersects(
                h.location,
                ST_MakeEnvelope(p_west, p_south, p_east, p_north, 4326)::geography
              )
            -- Very wide viewport: planar geometry handles spans over 180 degrees.
            when p_west <= p_east then
              ST_Intersects(
                h.location::geometry,
                ST_MakeEnvelope(p_west, p_south, p_east, p_north, 4326)
              )
            -- Viewport crossing the antimeridian, split into two indexed boxes.
            when (180 - p_west) < 180 and (p_east + 180) < 180 then
              ST_Intersects(
                h.location,
                ST_MakeEnvelope(p_west, p_south, 180, p_north, 4326)::geography
              )
              or ST_Intersects(
                h.location,
                ST_MakeEnvelope(-180, p_south, p_east, p_north, 4326)::geography
              )
            else
              ST_Intersects(
                h.location::geometry,
                ST_MakeEnvelope(p_west, p_south, 180, p_north, 4326)
              )
              or ST_Intersects(
                h.location::geometry,
                ST_MakeEnvelope(-180, p_south, p_east, p_north, 4326)
              )
          end
        )
      )
    )
    and (
      p_radius_m is null
      or params.origin is null
      or (h.location is not null and ST_DWithin(h.location, params.origin, p_radius_m))
    )
),
counted as (
  select candidates.*, count(*) over() as total_count
  from candidates
)
select
  counted.id,
  counted.name,
  counted.phone,
  counted.lat,
  counted.lng,
  counted.accepting,
  counted.beds,
  counted.oxygen,
  counted.blood,
  counted.verified,
  counted.updated_at,
  counted.is_demo,
  counted.source_id,
  counted.country,
  counted.state_province,
  counted.emergency_number,
  counted.distance_km,
  counted.total_count
from counted
order by
  counted.verified desc,
  (counted.verified and counted.updated_at >= now() - interval '30 minutes') desc,
  (counted.verified and counted.accepting) desc,
  counted.distance_km asc nulls last,
  counted.name asc,
  counted.id asc
limit greatest(1, least(coalesce(p_limit, 100), 1000))
offset greatest(0, coalesce(p_offset, 0));
$$;

revoke all on function public.nearby_hospitals(
  boolean, double precision, double precision, double precision, double precision,
  double precision, double precision, double precision, integer, integer
) from public;
grant execute on function public.nearby_hospitals(
  boolean, double precision, double precision, double precision, double precision,
  double precision, double precision, double precision, integer, integer
) to service_role;
