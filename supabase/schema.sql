-- SoteriaER — schema
-- Run once in Supabase Dashboard -> SQL Editor (or via `supabase db push`).
-- Tables: hospitals, profiles, alerts. Row Level Security is enabled on all.
-- The backend uses the service-role key (server only, bypasses RLS); the
-- policies below are defence-in-depth for direct anon/authenticated access.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- hospitals
create table if not exists public.hospitals (
  id         uuid primary key default gen_random_uuid(),
  name       text not null unique
             constraint hospitals_name_len check (char_length(btrim(name)) between 2 and 120),
  phone      text not null
             constraint hospitals_phone_len check (char_length(phone) between 7 and 30),
  lat        double precision not null
             constraint hospitals_lat_ng check (lat between 4 and 14),
  lng        double precision not null
             constraint hospitals_lng_ng check (lng between 2 and 15),
  accepting  boolean not null default false,
  beds       boolean not null default false,
  oxygen     boolean not null default false,
  blood      boolean not null default false,
  verified   boolean not null default false,
  updated_at timestamptz not null default now()
);

create index if not exists hospitals_verified_idx on public.hospitals (verified);
create index if not exists hospitals_accepting_idx on public.hospitals (accepting);

-- Every update refreshes updated_at (drives the 30-minute `stale` flag,
-- including staff "Confirm still correct" saves with unchanged values).
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists hospitals_touch_updated_at on public.hospitals;
create trigger hospitals_touch_updated_at
  before update on public.hospitals
  for each row execute function public.touch_updated_at();

-- ----------------------------------------------------------------- profiles
create table if not exists public.profiles (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  role        text not null constraint profiles_role_check check (role in ('staff', 'admin')),
  hospital_id uuid references public.hospitals (id) on delete set null,
  constraint profiles_staff_needs_hospital
    check (role = 'admin' or hospital_id is not null)
);

create index if not exists profiles_hospital_idx on public.profiles (hospital_id);

-- -------------------------------------------------------------------- alerts
-- No victim names or personal details: only a hospital and a short note.
create table if not exists public.alerts (
  id           uuid primary key default gen_random_uuid(),
  hospital_id  uuid not null references public.hospitals (id) on delete cascade,
  note         text not null default ''
               constraint alerts_note_len check (char_length(note) <= 240),
  created_at   timestamptz not null default now()
);

create index if not exists alerts_hospital_created_idx
  on public.alerts (hospital_id, created_at desc);

-- Table privileges (RLS below then restricts which rows each role can touch).
-- Tables created over the Management API do not get these automatically.
grant select on public.hospitals to anon, authenticated;
grant update on public.hospitals to authenticated;
grant select on public.profiles to authenticated;
grant select on public.alerts to authenticated;
grant all on all tables in schema public to service_role;

-- -------------------------------------------------------- Row Level Security
alter table public.hospitals enable row level security;
alter table public.profiles  enable row level security;
alter table public.alerts    enable row level security;

-- Helpers: is the caller staff/admin for a given hospital (via profiles)?
create or replace function public.has_hospital_access(p_hospital_id uuid)
returns boolean
language sql
stable
as $$
  select exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid()
      and (p.role = 'admin' or p.hospital_id = p_hospital_id)
  );
$$;

-- Hospitals: anyone (anon/authenticated) may read *verified* rows only.
drop policy if exists hospitals_public_read_verified on public.hospitals;
create policy hospitals_public_read_verified
  on public.hospitals for select
  to anon, authenticated
  using (verified);

-- Hospitals: staff/admin may update rows they are linked to (direct access).
-- Writes normally go through the API with the service-role key.
drop policy if exists hospitals_staff_update_own on public.hospitals;
create policy hospitals_staff_update_own
  on public.hospitals for update
  to authenticated
  using (public.has_hospital_access(id))
  with check (public.has_hospital_access(id));

-- Profiles: a signed-in user may read only their own profile row.
drop policy if exists profiles_read_own on public.profiles;
create policy profiles_read_own
  on public.profiles for select
  to authenticated
  using (user_id = auth.uid());

-- Alerts: staff/admin may read alerts for their own hospital.
-- There is deliberately NO insert policy for anon/authenticated:
-- public alerts are created only by the API (service role), after
-- validation and rate limiting. No policy = denied under RLS.
drop policy if exists alerts_staff_read_own on public.alerts;
create policy alerts_staff_read_own
  on public.alerts for select
  to authenticated
  using (public.has_hospital_access(hospital_id));

-- No insert/update/delete policies on hospitals/profiles/alerts for
-- anon/authenticated beyond the above: those operations are service-role
-- (API) or performed in the SQL Editor only.
