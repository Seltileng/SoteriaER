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
-- One row per auth user. Every new account starts as role 'user' (created by
-- the on_auth_user_created trigger below); only an admin may later set
-- 'staff' (linked to a hospital) or 'admin'. Users can edit only their own
-- full_name/phone (see grants + RLS + guard trigger below).
create table if not exists public.profiles (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  role        text not null default 'user'
              constraint profiles_role_check check (role in ('user', 'doctor', 'hospital', 'staff', 'admin')),
  full_name   text,
  phone       text,
  hospital_id uuid references public.hospitals (id) on delete set null,
  constraint profiles_staff_needs_hospital
    check (role <> 'staff' or hospital_id is not null)
);

-- Idempotent upgrades for databases created before the 'user' role existed.
alter table public.profiles add column if not exists full_name text;
alter table public.profiles add column if not exists phone text;
alter table public.profiles alter column role set default 'user';
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('user', 'doctor', 'hospital', 'staff', 'admin'));
alter table public.profiles drop constraint if exists profiles_staff_needs_hospital;
alter table public.profiles add constraint profiles_staff_needs_hospital
  check (role <> 'staff' or hospital_id is not null);

create index if not exists profiles_hospital_idx on public.profiles (hospital_id);

-- Trigger: create the profile row automatically when an auth user signs up.
-- full_name comes from sign-up metadata (options.data.full_name). The role
-- is always 'user' here — never trust client-supplied role metadata.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (user_id, role, full_name)
  values (
    new.id,
    'user',
    nullif(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), '')
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill profiles for accounts created before the trigger existed.
insert into public.profiles (user_id, role, full_name)
select u.id, 'user', nullif(btrim(coalesce(u.raw_user_meta_data ->> 'full_name', '')), '')
from auth.users u
on conflict (user_id) do nothing;

-- Guard: a signed-in user (via PostgREST, auth.role() = 'authenticated') may
-- never change role/hospital_id. The SQL Editor (auth.uid() null) and the
-- service role (used by the API / admin tooling) still can.
create or replace function public.guard_profile_roles()
returns trigger
language plpgsql
as $$
begin
  if new.role is distinct from old.role
     or new.hospital_id is distinct from old.hospital_id then
    if auth.uid() is not null
       and coalesce(auth.role(), '') <> 'service_role' then
      raise exception 'Only an admin can change roles.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_roles on public.profiles;
create trigger profiles_guard_roles
  before update on public.profiles
  for each row execute function public.guard_profile_roles();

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
-- Users may update only their name/phone on their own row (RLS scopes the
-- row); role and hospital_id are not granted, and the guard trigger above
-- blocks role changes even if a grant is added later by mistake.
grant update (full_name, phone) on public.profiles to authenticated;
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
      and (p.role = 'admin' or (p.role = 'staff' and p.hospital_id = p_hospital_id))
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

-- Profiles: a signed-in user may read and update only their own profile row.
-- There is deliberately NO insert/delete policy for anon/authenticated:
-- rows are created by the trigger above and roles are changed only by an
-- admin (SQL Editor / service role).
drop policy if exists profiles_read_own on public.profiles;
create policy profiles_read_own
  on public.profiles for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own
  on public.profiles for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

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
