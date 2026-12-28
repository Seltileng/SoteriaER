-- SoteriaER — seed data. CLEARLY FICTIONAL.
-- Every hospital name below is invented, every phone number is in the
-- reserved 0800 000 xxxx fictional range, and coordinates are approximate
-- (city centres). Safe to run against a dev project; do NOT treat any of
-- this as real availability. Run schema.sql first.
--
-- To link real staff accounts after creating them in Authentication -> Users:
--   insert into public.profiles (user_id, role, hospital_id)
--   values ('<auth-user-uuid>', 'staff', (select id from public.hospitals where name like '%Lagoon%'))
--   on conflict (user_id) do update set role = excluded.role, hospital_id = excluded.hospital_id;
-- Admins need no hospital:
--   insert into public.profiles (user_id, role, hospital_id)
--   values ('<auth-user-uuid>', 'admin', null)
--   on conflict (user_id) do update set role = excluded.role, hospital_id = null;

insert into public.hospitals (name, phone, lat, lng, accepting, beds, oxygen, blood, verified, updated_at)
values
  -- Lagos (near Yaba 6.5158, 3.3717)
  ('Soteria Sample — Lagoon Road Hospital, Lagos (FICTIONAL)', '+234 800 000 0101', 6.5175, 3.3550, true,  true,  true,  true,  true,  now() - interval '4 minutes'),
  ('Soteria Sample — Island General Hospital, Lagos (FICTIONAL)', '+234 800 000 0102', 6.4560, 3.3980, true,  false, true,  false, true,  now() - interval '12 minutes'),
  ('Soteria Sample — Ikeja Specialist Hospital, Lagos (FICTIONAL)', '+234 800 000 0103', 6.6018, 3.3416, true,  true,  false, false, true,  now() - interval '25 minutes'),
  ('Soteria Sample — Ebute General Hospital, Lagos (FICTIONAL)', '+234 800 000 0104', 6.4860, 3.3790, false, true,  true,  false, true,  now() - interval '18 minutes'),
  -- >30 minutes old: demonstrates stale = true
  ('Soteria Sample — Lekki Medical Centre, Lagos (FICTIONAL)', '+234 800 000 0105', 6.4420, 3.5200, true,  true,  true,  true,  true,  now() - interval '90 minutes'),
  -- Unverified: must never appear in public results
  ('Soteria Sample — Unverified Clinic, Lagos (FICTIONAL)', '+234 800 000 0106', 6.5000, 3.3600, true,  true,  true,  true,  false, now() - interval '3 minutes'),

  -- Abuja (near Wuse 2, 9.0765, 7.4647)
  ('Soteria Sample — Capital Teaching Hospital, Abuja (FICTIONAL)', '+234 800 000 0111', 9.0376, 7.4897, true,  true,  true,  true,  true,  now() - interval '5 minutes'),
  ('Soteria Sample — Garki General Hospital, Abuja (FICTIONAL)', '+234 800 000 0112', 9.0180, 7.4830, false, true,  false, true,  true,  now() - interval '20 minutes'),

  -- Port Harcourt (near Old GRA, 4.812, 7.006)
  ('Soteria Sample — Rivers Teaching Hospital, Port Harcourt (FICTIONAL)', '+234 800 000 0114', 4.8990, 6.9160, true,  true,  true,  true,  true,  now() - interval '8 minutes'),
  ('Soteria Sample — Meridian Hospital, Port Harcourt (FICTIONAL)', '+234 800 000 0115', 4.8120, 7.0060, false, true,  true,  true,  true,  now() - interval '15 minutes'),

  -- Ibadan (near Bodija, 7.399, 3.899)
  ('Soteria Sample — Ibadan University Hospital (FICTIONAL)', '+234 800 000 0117', 7.3990, 3.8990, true,  true,  true,  true,  true,  now() - interval '10 minutes'),

  -- Kano (near Nassarawa, 12.0, 8.52)
  ('Soteria Sample — Kano Specialist Hospital (FICTIONAL)', '+234 800 000 0119', 12.0000, 8.5200, true,  true,  true,  true,  true,  now() - interval '11 minutes'),

  -- Enugu (near Independence Layout, 6.433, 7.5)
  ('Soteria Sample — Enugu Teaching Hospital (FICTIONAL)', '+234 800 000 0121', 6.3320, 7.4170, true,  true,  true,  true,  true,  now() - interval '14 minutes'),

  -- Kaduna (near Kaduna Central, 10.516, 7.433)
  ('Soteria Sample — Kaduna General Hospital (FICTIONAL)', '+234 800 000 0123', 10.5160, 7.4330, true,  true,  true,  false, true,  now() - interval '19 minutes'),

  -- Benin City (near Ugbowo, 6.402, 5.61)
  ('Soteria Sample — Benin Teaching Hospital (FICTIONAL)', '+234 800 000 0124', 6.4020, 5.6100, true,  true,  true,  true,  true,  now() - interval '9 minutes')
on conflict (name) do nothing;

-- One fictional alert for the first Lagos hospital, so a staff login has
-- something to show. Contains no personal details.
insert into public.alerts (hospital_id, note)
select id, 'Sample alert (FICTIONAL): two adults, possible leg fractures, arriving in about 20 minutes.'
from public.hospitals
where name like 'Soteria Sample — Lagoon Road Hospital%'
  and not exists (
    select 1 from public.alerts a
    join public.hospitals h on h.id = a.hospital_id
    where h.name like 'Soteria Sample — Lagoon Road Hospital%'
      and a.note like 'Sample alert (FICTIONAL)%'
  );
