-- SoteriaER — platform features migration (accounts, doctors, booking,
-- payments, ratings, privacy, audit log).
--
-- DO NOT run this against the live database until it has been reviewed and
-- approved. Run after supabase/schema.sql (idempotent).

create extension if not exists pgcrypto;

-- ----------------------------------------------------------- profile roles
alter table public.profiles add column if not exists email text;

update public.profiles p
set email = u.email
from auth.users u
where p.user_id = u.id and p.email is null;

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('user', 'doctor', 'hospital', 'staff', 'admin'));

-- Keep account creation self-service only for patient/doctor/hospital.
-- Privileged roles are still assigned server-side or in the SQL Editor.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested text;
  assigned text;
begin
  requested := lower(coalesce(new.raw_user_meta_data ->> 'account_type', ''));
  if requested in ('doctor', 'hospital') then
    assigned := requested;
  else
    assigned := 'user';
  end if;

  insert into public.profiles (user_id, role, full_name, phone, email)
  values (
    new.id,
    assigned,
    nullif(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), ''),
    nullif(btrim(coalesce(new.raw_user_meta_data ->> 'phone', '')), ''),
    new.email
  )
  on conflict (user_id) do nothing;

  if nullif(btrim(coalesce(new.raw_user_meta_data ->> 'consent_version', '')), '') is not null then
    insert into public.consents (user_id, version, accepted_at)
    values (new.id, new.raw_user_meta_data ->> 'consent_version', now());
  end if;
  return new;
end;
$$;

-- --------------------------------------------------------------- consents
create table if not exists public.consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  version text not null,
  accepted_at timestamptz not null default now()
);
create index if not exists consents_user_idx on public.consents (user_id, accepted_at desc);

-- ------------------------------------------------------ doctor credentials
create table if not exists public.doctor_credentials (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references public.profiles (user_id) on delete cascade,
  file_name text not null,
  storage_path text not null unique,
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 5242880),
  sha256 text not null,
  uploaded_at timestamptz not null default now()
);
create index if not exists doctor_credentials_doctor_idx on public.doctor_credentials (doctor_id);

create table if not exists public.doctor_profiles (
  user_id uuid primary key references public.profiles (user_id) on delete cascade,
  email text not null default '',
  full_name text not null default '',
  phone text not null default '',
  specialty text not null default '',
  bio text not null default '',
  hospital_id uuid references public.hospitals (id) on delete set null,
  consultation_fee_ngn integer check (consultation_fee_ngn is null or consultation_fee_ngn >= 10000),
  status text not null default 'pending'
    constraint doctor_profiles_status_check check (status in ('pending', 'approved', 'rejected')),
  rejection_reason text not null default '',
  credential_id uuid references public.doctor_credentials (id) on delete set null,
  reviewed_at timestamptz,
  reviewed_by uuid references public.profiles (user_id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists doctor_profiles_status_idx on public.doctor_profiles (status);
create index if not exists doctor_profiles_hospital_idx on public.doctor_profiles (hospital_id);

-- -------------------------------------------------------- doctor invitations
create table if not exists public.doctor_invitations (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals (id) on delete cascade,
  email text not null,
  full_name text not null,
  token text not null unique,
  status text not null default 'pending'
    constraint doctor_invitations_status_check check (status in ('pending', 'accepted', 'revoked', 'expired')),
  invited_by uuid references public.profiles (user_id) on delete set null,
  accepted_by uuid references public.profiles (user_id) on delete set null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists doctor_invitations_hospital_idx on public.doctor_invitations (hospital_id, created_at desc);

-- --------------------------------------------------------------- availability
create table if not exists public.doctor_availability (
  id uuid primary key default gen_random_uuid(),
  doctor_id uuid not null references public.profiles (user_id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint doctor_availability_range check (ends_at > starts_at),
  unique (doctor_id, starts_at)
);
create index if not exists doctor_availability_doctor_start_idx
  on public.doctor_availability (doctor_id, starts_at);

-- ----------------------------------------------------------- donation causes
create table if not exists public.donation_causes (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  description text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- appointments
create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  patient_id uuid not null references public.profiles (user_id) on delete cascade,
  doctor_id uuid not null references public.profiles (user_id) on delete cascade,
  hospital_id uuid references public.hospitals (id) on delete set null,
  availability_id uuid references public.doctor_availability (id) on delete set null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'pending_payment'
    constraint appointments_status_check check (status in ('pending_payment', 'confirmed', 'cancelled', 'completed')),
  is_emergency boolean not null default false,
  currency text not null default 'NGN' check (currency in ('NGN', 'USD')),
  fee_minor integer not null default 0 check (fee_minor >= 0),
  donation_minor integer not null default 0 check (donation_minor >= 0),
  total_minor integer not null default 0 check (total_minor >= 0),
  doctor_share_minor integer not null default 0 check (doctor_share_minor >= 0),
  platform_share_minor integer not null default 0 check (platform_share_minor >= 0),
  hospital_share_minor integer not null default 0 check (hospital_share_minor >= 0),
  donation_cause_id uuid references public.donation_causes (id) on delete set null,
  video_link text,
  payment_status text not null default 'not_required'
    constraint appointments_payment_status_check check (payment_status in ('not_required', 'pending', 'paid', 'refunded', 'failed')),
  payment_reference text,
  reminder_sent_at timestamptz,
  cancelled_at timestamptz,
  cancellation_reason text not null default '',
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint appointments_range check (ends_at > starts_at),
  constraint appointments_emergency_free check (not is_emergency or (fee_minor = 0 and total_minor = 0 and donation_minor = 0))
);
create index if not exists appointments_patient_idx on public.appointments (patient_id, starts_at desc);
create index if not exists appointments_doctor_idx on public.appointments (doctor_id, starts_at desc);
create index if not exists appointments_hospital_idx on public.appointments (hospital_id, starts_at desc);

-- One active booking per availability slot — the database enforces no double-booking.
create unique index if not exists appointments_active_slot_unique
  on public.appointments (availability_id)
  where availability_id is not null and status in ('pending_payment', 'confirmed');

-- ----------------------------------------------------------------- payments
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments (id) on delete cascade,
  reference text not null unique,
  amount_minor integer not null check (amount_minor >= 0),
  currency text not null check (currency in ('NGN', 'USD')),
  status text not null default 'pending'
    constraint payments_status_check check (status in ('pending', 'success', 'failed')),
  provider text not null default 'paystack',
  authorization_url text,
  access_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  verified_at timestamptz
);
create index if not exists payments_appointment_idx on public.payments (appointment_id);

create table if not exists public.refunds (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null references public.appointments (id) on delete cascade,
  payment_reference text not null,
  amount_minor integer not null check (amount_minor >= 0),
  currency text not null check (currency in ('NGN', 'USD')),
  status text not null default 'processed',
  reason text not null default '',
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------- clinical records
create table if not exists public.consultation_notes (
  appointment_id uuid primary key references public.appointments (id) on delete cascade,
  doctor_id uuid not null references public.profiles (user_id) on delete cascade,
  notes_encrypted text not null default '',
  updated_at timestamptz not null default now()
);

create table if not exists public.patient_profiles (
  user_id uuid primary key references public.profiles (user_id) on delete cascade,
  date_of_birth date,
  blood_group text,
  medical_history_encrypted text,
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------------ ratings
create table if not exists public.doctor_ratings (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null unique references public.appointments (id) on delete cascade,
  doctor_id uuid not null references public.profiles (user_id) on delete cascade,
  patient_id uuid not null references public.profiles (user_id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  comment text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists doctor_ratings_doctor_idx on public.doctor_ratings (doctor_id);

-- ------------------------------------------------------------------ reports
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles (user_id) on delete cascade,
  appointment_id uuid references public.appointments (id) on delete set null,
  category text not null,
  description text not null,
  status text not null default 'open'
    constraint reports_status_check check (status in ('open', 'reviewing', 'resolved', 'dismissed')),
  resolution_note text not null default '',
  resolved_by uuid references public.profiles (user_id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists reports_status_idx on public.reports (status, created_at desc);

-- ---------------------------------------------------------------- audit logs
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references public.profiles (user_id) on delete set null,
  actor_email text not null default '',
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_created_idx on public.audit_logs (created_at desc);

-- ------------------------------------------------------------ notifications
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  appointment_id uuid references public.appointments (id) on delete cascade,
  type text not null,
  title text not null,
  body text not null default '',
  scheduled_for timestamptz not null default now(),
  status text not null default 'sent' check (status in ('scheduled', 'sent')),
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, scheduled_for);

-- ------------------------------------------------- private credential bucket
insert into storage.buckets (id, name, public)
values ('doctor-credentials', 'doctor-credentials', false)
on conflict (id) do update set public = false;

-- ------------------------------------------------------- table privileges
revoke all on public.consents, public.doctor_credentials, public.doctor_profiles,
  public.doctor_invitations, public.doctor_availability, public.donation_causes,
  public.appointments, public.payments, public.refunds, public.consultation_notes,
  public.patient_profiles, public.doctor_ratings, public.reports,
  public.audit_logs, public.notifications
  from anon, authenticated;

grant select on public.consents, public.doctor_profiles, public.doctor_invitations,
  public.doctor_availability, public.appointments, public.payments, public.refunds,
  public.consultation_notes, public.patient_profiles, public.doctor_ratings,
  public.reports, public.notifications
  to authenticated;
grant select on public.donation_causes to anon, authenticated;
grant all on all tables in schema public to service_role;

-- ---------------------------------------------------------------- RLS
alter table public.consents enable row level security;
alter table public.doctor_credentials enable row level security;
alter table public.doctor_profiles enable row level security;
alter table public.doctor_invitations enable row level security;
alter table public.doctor_availability enable row level security;
alter table public.donation_causes enable row level security;
alter table public.appointments enable row level security;
alter table public.payments enable row level security;
alter table public.refunds enable row level security;
alter table public.consultation_notes enable row level security;
alter table public.patient_profiles enable row level security;
alter table public.doctor_ratings enable row level security;
alter table public.reports enable row level security;
alter table public.audit_logs enable row level security;
alter table public.notifications enable row level security;

create or replace function public.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid() and p.role = 'admin'
  );
$$;

create or replace function public.my_hospital_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select p.hospital_id from public.profiles p where p.user_id = auth.uid();
$$;

-- Consents: own rows only.
drop policy if exists consents_read_own on public.consents;
create policy consents_read_own on public.consents for select to authenticated
  using (user_id = auth.uid() or public.is_platform_admin());

-- Credentials metadata: owning doctor, their hospital, or platform admin.
-- The encrypted file itself lives in a private bucket with no client policies.
drop policy if exists doctor_credentials_read_scoped on public.doctor_credentials;
create policy doctor_credentials_read_scoped on public.doctor_credentials for select to authenticated
  using (
    doctor_id = auth.uid()
    or public.is_platform_admin()
    or exists (
      select 1 from public.doctor_profiles dp
      where dp.user_id = doctor_credentials.doctor_id
        and dp.hospital_id = public.my_hospital_id()
    )
  );

drop policy if exists doctor_profiles_read_scoped on public.doctor_profiles;
create policy doctor_profiles_read_scoped on public.doctor_profiles for select to authenticated
  using (
    user_id = auth.uid()
    or public.is_platform_admin()
    or hospital_id = public.my_hospital_id()
  );

drop policy if exists doctor_invitations_read_scoped on public.doctor_invitations;
create policy doctor_invitations_read_scoped on public.doctor_invitations for select to authenticated
  using (hospital_id = public.my_hospital_id() or public.is_platform_admin());

drop policy if exists availability_read_scoped on public.doctor_availability;
create policy availability_read_scoped on public.doctor_availability for select to authenticated
  using (
    doctor_id = auth.uid()
    or public.is_platform_admin()
    or exists (
      select 1 from public.doctor_profiles dp
      where dp.user_id = doctor_availability.doctor_id and dp.status = 'approved'
    )
  );

drop policy if exists causes_read_active on public.donation_causes;
create policy causes_read_active on public.donation_causes for select to anon, authenticated
  using (active);

drop policy if exists appointments_read_scoped on public.appointments;
create policy appointments_read_scoped on public.appointments for select to authenticated
  using (
    patient_id = auth.uid()
    or doctor_id = auth.uid()
    or hospital_id = public.my_hospital_id()
    or public.is_platform_admin()
  );

drop policy if exists payments_read_scoped on public.payments;
create policy payments_read_scoped on public.payments for select to authenticated
  using (
    public.is_platform_admin()
    or exists (
      select 1 from public.appointments a
      where a.id = payments.appointment_id
        and (a.patient_id = auth.uid() or a.doctor_id = auth.uid() or a.hospital_id = public.my_hospital_id())
    )
  );

drop policy if exists refunds_read_scoped on public.refunds;
create policy refunds_read_scoped on public.refunds for select to authenticated
  using (
    public.is_platform_admin()
    or exists (
      select 1 from public.appointments a
      where a.id = refunds.appointment_id
        and (a.patient_id = auth.uid() or a.doctor_id = auth.uid() or a.hospital_id = public.my_hospital_id())
    )
  );

drop policy if exists consultation_notes_read_scoped on public.consultation_notes;
create policy consultation_notes_read_scoped on public.consultation_notes for select to authenticated
  using (
    doctor_id = auth.uid()
    or exists (
      select 1 from public.appointments a
      where a.id = consultation_notes.appointment_id
        and (a.patient_id = auth.uid() or a.doctor_id = auth.uid())
    )
  );

drop policy if exists patient_profiles_read_own on public.patient_profiles;
create policy patient_profiles_read_own on public.patient_profiles for select to authenticated
  using (user_id = auth.uid() or public.is_platform_admin());

drop policy if exists doctor_ratings_read_scoped on public.doctor_ratings;
create policy doctor_ratings_read_scoped on public.doctor_ratings for select to authenticated
  using (
    patient_id = auth.uid()
    or doctor_id = auth.uid()
    or public.is_platform_admin()
  );

drop policy if exists reports_read_scoped on public.reports;
create policy reports_read_scoped on public.reports for select to authenticated
  using (reporter_id = auth.uid() or public.is_platform_admin());

drop policy if exists audit_logs_read_admin on public.audit_logs;
create policy audit_logs_read_admin on public.audit_logs for select to authenticated
  using (public.is_platform_admin());

drop policy if exists notifications_read_own on public.notifications;
create policy notifications_read_own on public.notifications for select to authenticated
  using (user_id = auth.uid());

-- No insert/update/delete policies are granted on platform tables: all
-- mutations go through the Express API with the server-only service role.


-- Existing helper: let linked hospital accounts read their own hospital's
-- alerts via direct PostgREST access (the Express API uses the service role).
create or replace function public.has_hospital_access(p_hospital_id uuid)
returns boolean
language sql
stable
as $$
  select exists (
    select 1 from public.profiles p
    where p.user_id = auth.uid()
      and (
        p.role = 'admin'
        or (p.role in ('staff', 'hospital') and p.hospital_id = p_hospital_id)
      )
  );
$$;
