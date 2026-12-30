-- SoteriaER — worldwide coordinates + strict demo-data isolation.
-- Run after supabase/platform.sql. Idempotent.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- demo flags
alter table public.hospitals add column if not exists is_demo boolean not null default false;
alter table public.profiles add column if not exists is_demo boolean not null default false;
alter table public.alerts add column if not exists is_demo boolean not null default false;
alter table public.consents add column if not exists is_demo boolean not null default false;
alter table public.doctor_credentials add column if not exists is_demo boolean not null default false;
alter table public.doctor_profiles add column if not exists is_demo boolean not null default false;
alter table public.doctor_invitations add column if not exists is_demo boolean not null default false;
alter table public.doctor_availability add column if not exists is_demo boolean not null default false;
alter table public.appointments add column if not exists is_demo boolean not null default false;
alter table public.payments add column if not exists is_demo boolean not null default false;
alter table public.refunds add column if not exists is_demo boolean not null default false;
alter table public.consultation_notes add column if not exists is_demo boolean not null default false;
alter table public.patient_profiles add column if not exists is_demo boolean not null default false;
alter table public.doctor_ratings add column if not exists is_demo boolean not null default false;
alter table public.reports add column if not exists is_demo boolean not null default false;
alter table public.notifications add column if not exists is_demo boolean not null default false;

create index if not exists hospitals_demo_idx on public.hospitals (is_demo);
create index if not exists profiles_demo_idx on public.profiles (is_demo);
create index if not exists appointments_demo_idx on public.appointments (is_demo);
create index if not exists alerts_demo_idx on public.alerts (is_demo);

-- ------------------------------------------------------- worldwide coordinates
alter table public.hospitals drop constraint if exists hospitals_lat_ng;
alter table public.hospitals drop constraint if exists hospitals_lng_ng;
alter table public.hospitals drop constraint if exists hospitals_lat_worldwide;
alter table public.hospitals drop constraint if exists hospitals_lng_worldwide;
alter table public.hospitals
  add constraint hospitals_lat_worldwide check (lat between -90 and 90);
alter table public.hospitals
  add constraint hospitals_lng_worldwide check (lng between -180 and 180);

-- ---------------------------------------------------------- profile guards
-- Role and hospital links are server-assigned; demo status is never client editable.
create or replace function public.guard_profile_roles()
returns trigger
language plpgsql
as $$
begin
  if new.role is distinct from old.role
     or new.hospital_id is distinct from old.hospital_id
     or new.is_demo is distinct from old.is_demo then
    if auth.uid() is not null
       and coalesce(auth.role(), '') <> 'service_role' then
      raise exception 'Only an admin can change roles.';
    end if;
  end if;
  return new;
end;
$$;

-- ------------------------------------------------------- demo helper
create or replace function public.is_demo_account()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select p.is_demo from public.profiles p where p.user_id = auth.uid()),
    false
  );
$$;

-- ---------------------------------------------------------------- RLS
-- Every direct (anon/authenticated) read is scoped to the caller's data mode:
-- real accounts only see real rows, and demo accounts only see demo rows.

drop policy if exists hospitals_public_read_verified on public.hospitals;
create policy hospitals_public_read_verified
  on public.hospitals for select
  to anon, authenticated
  using (verified and is_demo = public.is_demo_account());

drop policy if exists hospitals_staff_update_own on public.hospitals;
create policy hospitals_staff_update_own
  on public.hospitals for update
  to authenticated
  using (public.has_hospital_access(id) and is_demo = public.is_demo_account())
  with check (public.has_hospital_access(id) and is_demo = public.is_demo_account());

drop policy if exists profiles_read_own on public.profiles;
create policy profiles_read_own
  on public.profiles for select
  to authenticated
  using (user_id = auth.uid() and is_demo = public.is_demo_account());

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own
  on public.profiles for update
  to authenticated
  using (user_id = auth.uid() and is_demo = public.is_demo_account())
  with check (user_id = auth.uid() and is_demo = public.is_demo_account());

drop policy if exists alerts_staff_read_own on public.alerts;
create policy alerts_staff_read_own
  on public.alerts for select
  to authenticated
  using (public.has_hospital_access(hospital_id) and is_demo = public.is_demo_account());

drop policy if exists consents_read_own on public.consents;
create policy consents_read_own on public.consents for select to authenticated
  using (
    (user_id = auth.uid() or public.is_platform_admin())
    and is_demo = public.is_demo_account()
  );

drop policy if exists doctor_credentials_read_scoped on public.doctor_credentials;
create policy doctor_credentials_read_scoped on public.doctor_credentials for select to authenticated
  using (
    (
      doctor_id = auth.uid()
      or public.is_platform_admin()
      or exists (
        select 1 from public.doctor_profiles dp
        where dp.user_id = doctor_credentials.doctor_id
          and dp.hospital_id = public.my_hospital_id()
      )
    )
    and is_demo = public.is_demo_account()
  );

drop policy if exists doctor_profiles_read_scoped on public.doctor_profiles;
create policy doctor_profiles_read_scoped on public.doctor_profiles for select to authenticated
  using (
    (
      user_id = auth.uid()
      or public.is_platform_admin()
      or hospital_id = public.my_hospital_id()
    )
    and is_demo = public.is_demo_account()
  );

drop policy if exists doctor_invitations_read_scoped on public.doctor_invitations;
create policy doctor_invitations_read_scoped on public.doctor_invitations for select to authenticated
  using (
    (hospital_id = public.my_hospital_id() or public.is_platform_admin())
    and is_demo = public.is_demo_account()
  );

drop policy if exists availability_read_scoped on public.doctor_availability;
create policy availability_read_scoped on public.doctor_availability for select to authenticated
  using (
    (
      doctor_id = auth.uid()
      or public.is_platform_admin()
      or exists (
        select 1 from public.doctor_profiles dp
        where dp.user_id = doctor_availability.doctor_id and dp.status = 'approved'
      )
    )
    and is_demo = public.is_demo_account()
  );

drop policy if exists appointments_read_scoped on public.appointments;
create policy appointments_read_scoped on public.appointments for select to authenticated
  using (
    (
      patient_id = auth.uid()
      or doctor_id = auth.uid()
      or hospital_id = public.my_hospital_id()
      or public.is_platform_admin()
    )
    and is_demo = public.is_demo_account()
  );

drop policy if exists payments_read_scoped on public.payments;
create policy payments_read_scoped on public.payments for select to authenticated
  using (
    (
      public.is_platform_admin()
      or exists (
        select 1 from public.appointments a
        where a.id = payments.appointment_id
          and (a.patient_id = auth.uid() or a.doctor_id = auth.uid() or a.hospital_id = public.my_hospital_id())
      )
    )
    and is_demo = public.is_demo_account()
  );

drop policy if exists refunds_read_scoped on public.refunds;
create policy refunds_read_scoped on public.refunds for select to authenticated
  using (
    (
      public.is_platform_admin()
      or exists (
        select 1 from public.appointments a
        where a.id = refunds.appointment_id
          and (a.patient_id = auth.uid() or a.doctor_id = auth.uid() or a.hospital_id = public.my_hospital_id())
      )
    )
    and is_demo = public.is_demo_account()
  );

drop policy if exists consultation_notes_read_scoped on public.consultation_notes;
create policy consultation_notes_read_scoped on public.consultation_notes for select to authenticated
  using (
    (
      doctor_id = auth.uid()
      or exists (
        select 1 from public.appointments a
        where a.id = consultation_notes.appointment_id
          and (a.patient_id = auth.uid() or a.doctor_id = auth.uid())
      )
    )
    and is_demo = public.is_demo_account()
  );

drop policy if exists patient_profiles_read_own on public.patient_profiles;
create policy patient_profiles_read_own on public.patient_profiles for select to authenticated
  using (
    (user_id = auth.uid() or public.is_platform_admin())
    and is_demo = public.is_demo_account()
  );

drop policy if exists doctor_ratings_read_scoped on public.doctor_ratings;
create policy doctor_ratings_read_scoped on public.doctor_ratings for select to authenticated
  using (
    (
      patient_id = auth.uid()
      or doctor_id = auth.uid()
      or public.is_platform_admin()
    )
    and is_demo = public.is_demo_account()
  );

drop policy if exists reports_read_scoped on public.reports;
create policy reports_read_scoped on public.reports for select to authenticated
  using (
    (reporter_id = auth.uid() or public.is_platform_admin())
    and is_demo = public.is_demo_account()
  );

drop policy if exists notifications_read_own on public.notifications;
create policy notifications_read_own on public.notifications for select to authenticated
  using (user_id = auth.uid() and is_demo = public.is_demo_account());
