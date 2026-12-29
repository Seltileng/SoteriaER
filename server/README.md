# SoteriaER backend

Node.js + Express API backed by Supabase (PostgreSQL + Auth). It serves
`GET /api/hospitals` (verified hospitals that can accept road-crash victims
now), public alerts, staff updates and admin management. Hospital JSON is
camelCase: `id, name, phone, lat, lng, accepting, beds, oxygen, blood,
verified, updatedAt, distanceKm, stale`. `stale` is true when `updatedAt`
is over 30 minutes old. No victim names or personal details are collected —
an alert is only `{ hospitalId, note }` (note ≤ 240 chars, optional).

## 1. Create the Supabase project and tables

1. Create a project at [supabase.com](https://supabase.com).
2. SQL Editor → run [`../supabase/schema.sql`](../supabase/schema.sql)
   (tables `hospitals`, `profiles`, `alerts`, indexes, a trigger that
   refreshes `updated_at` on every update, and Row Level Security on all
   three tables with least-privilege policies).
3. Add real, verified hospitals through the admin page or `POST /api/admin/hospitals`
   after creating an admin account. There is no seed data.

## 2. Create staff/admin users and link profiles

Authentication → Users → Add user (email + password) for each staff member
and admin. Then, in the SQL Editor (replace the UUIDs):

```sql
-- staff linked to their hospital
insert into public.profiles (user_id, role, hospital_id)
values ('<staff-auth-user-uuid>', 'staff',
        (select id from public.hospitals where name = '<hospital name>'))
on conflict (user_id) do update
  set role = excluded.role, hospital_id = excluded.hospital_id;

-- admin (no hospital needed)
insert into public.profiles (user_id, role, hospital_id)
values ('<admin-auth-user-uuid>', 'admin', null)
on conflict (user_id) do update
  set role = excluded.role, hospital_id = null;
```

### Or provision everything with your access token

If `SUPABASE_ACCESS_TOKEN` (personal access token) is in the repo-root `.env`
or `server/.env`, this applies `supabase/schema.sql` via the Supabase Management API
and generates `server/.env` (URL + service-role key) for you. Idempotent:

```bash
npm run provision            # add -- --ref=<project-ref> if you have several projects
```

## 3. Configure and run the API

```bash
cd server
cp .env.example .env     # fill SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, FRONTEND_ORIGIN
npm install
npm run dev              # http://localhost:4000  (node --watch)
npm test                 # API tests against an in-memory repository
```

> ⚠️ `SUPABASE_SERVICE_ROLE_KEY` bypasses Row Level Security. Keep it in
> `server/.env` on the server only — never commit it, never prefix it with
> `VITE_`, never send it to the browser. The frontend only needs the anon
> key (`VITE_SUPABASE_ANON_KEY`) for sign-in.

## 4. Point the frontend at it

In the repo root `.env`:

```bash
VITE_API_URL=http://localhost:4000
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
```

Set `FRONTEND_ORIGIN` in `server/.env` to the deployed frontend URL in
production (comma-separate for multiple origins). Only that origin passes
CORS.

## Endpoints

| Method | Endpoint | Auth | Notes |
| --- | --- | --- | --- |
| `GET` | `/api/hospitals?lat=&lng=` | none | Verified hospitals only; accepting first, then nearest (Haversine `distanceKm`). Both coordinates or neither. |
| `POST` | `/api/alerts` | none | `{ hospitalId, note? }`. Rate-limited (default 10 / 10 min / IP, env-tunable). 404 for unknown/unverified hospitals. |
| `GET` | `/api/staff/hospital` | staff | The hospital linked to the caller. |
| `PATCH` | `/api/staff/hospital` | staff | `{ accepting?, beds?, oxygen?, blood? }` booleans only; refreshes `updatedAt`. |
| `GET` | `/api/staff/alerts` | staff | Alerts for the caller's hospital, newest first. |
| `GET` | `/api/admin/hospitals` | admin | Full hospital list including unverified listings, sorted by name. |
| `POST` | `/api/admin/hospitals` | admin | `{ name, phone, lat, lng, accepting?, beds?, oxygen?, blood?, verified? }`; coordinates must be inside Nigeria (lat 4–14, lng 2–15). |
| `PATCH` | `/api/admin/hospitals/:id` | admin | Partial update of any hospital field. |
| `DELETE` | `/api/admin/hospitals/:id` | admin | Deletes the hospital (alerts cascade). `204`. |

Staff/admin routes verify the Supabase access token
(`Authorization: Bearer …`, checked via `supabase.auth.getUser`) and then
load the caller's `profiles` row. Staff can only ever touch their own
hospital; unknown request fields are rejected with `400`.

## Smoke test

```bash
curl 'http://localhost:4000/api/hospitals?lat=6.5158&lng=3.3717'
curl -X POST http://localhost:4000/api/alerts \
  -H 'Content-Type: application/json' \
  -d '{"hospitalId":"<hospital-id>","note":"arriving in 15 minutes"}'
```

## Deploy

Run `npm start` behind any Node host (Render/Railway/Fly/VM) with the env
vars above, set `TRUST_PROXY=true` if behind a proxy, and point
`VITE_API_URL` at it. Health check: `GET /health`.

### Vercel

Create the API as its own Vercel project with **Root Directory = `server`**.
Vercel's zero-config Express support detects `src/index.js` (it imports
`express` and default-exports the app), so no `vercel.json`, rewrite or
`api/` wrapper is needed. `app.listen()` only runs when the file is executed
directly outside Vercel. Set these environment variables in the Vercel project
for Production/Preview (never commit `server/.env`):

```text
SUPABASE_URL=https://<project-ref>.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service-role key>
FRONTEND_ORIGIN=https://soteriaer.vercel.app
PAYSTACK_CALLBACK_URL=https://soteriaer.vercel.app/patient
SOTERIA_ENCRYPTION_KEY=<64 hex chars>
PAYSTACK_SECRET_KEY=<live secret key>
NGN_PER_USD=1600
```

`FRONTEND_ORIGIN` accepts comma-separated origins. Redeploy after changing
environment variables. Paystack webhook URL:
`https://<api-project>.vercel.app/api/payments/webhook`. Confirm the
deployment works with `GET https://<api-project>.vercel.app/health`
(expect `{"ok":true}`). `TRUST_PROXY` is enabled automatically when Vercel's
`VERCEL` env var is present. The server's `package.json` pins Node to `22.x`.


## Platform features (accounts, doctors, bookings, payments)

> **Database note:** `supabase/platform.sql` is prepared but must be reviewed
> and applied deliberately (SQL Editor or Management API) after
> `supabase/schema.sql`. Do not apply it automatically to production without
> approval. It is idempotent.

New environment variables in `server/.env`:

| Variable | Purpose |
| --- | --- |
| `SOTERIA_ENCRYPTION_KEY` | 32-byte key (64 hex chars, e.g. `openssl rand -hex 32`) used for AES-256-GCM encryption of credential PDFs, consultation notes and medical history. Required for those routes; keep it secret and backed up. |
| `PAYSTACK_SECRET_KEY` | Paystack secret key (server only). Used for transaction initialize/verify/refund and webhook signature verification. |
| `PAYSTACK_CALLBACK_URL` | Frontend return URL, normally `<FRONTEND_ORIGIN>/patient`. Paystack appends `reference`/`trxref`; the dashboard verifies it server-side. |
| `NGN_PER_USD` | Conversion rate used for USD consultations (default `1600`). |

Role model: `user` (patient), `doctor`, `hospital`, `staff` (legacy linked
hospital staff) and `admin` (platform admin). Sign-up metadata
(`account_type`) is whitelisted by the database trigger to
`user`/`doctor`/`hospital` only; admin roles are never self-assigned.

### Platform endpoints (summary)

- Consent: `POST /api/consent`
- Public: `GET /api/doctors`, `GET /api/doctors/:id/availability`, `GET /api/causes`, `GET /api/invites/:token`
- Hospital: `POST /api/hospital/onboard`, `GET /api/hospital/dashboard`, `POST /api/hospital/doctors/invite`, `DELETE /api/hospital/invites/:id`, `DELETE /api/hospital/doctors/:doctorId`
- Doctor: `GET/PUT /api/doctor/profile`, `POST/GET /api/doctor/credentials*`, `GET/POST/DELETE /api/doctor/availability`, `GET /api/doctor/appointments`, `PATCH /api/doctor/appointments/:id/complete`, `GET /api/doctor/dashboard`
- Invite accept: `POST /api/invites/accept`
- Appointments: `GET/POST /api/appointments`, `GET /api/appointments/:id`, `PATCH /api/appointments/:id/reschedule`, `POST /api/appointments/:id/cancel`, `POST /api/appointments/:id/rating`, `GET/PUT /api/appointments/:id/notes`
- Patient: `GET/PUT /api/patient/profile`, `GET /api/patient/appointments`, `GET /api/patient/dashboard`, `GET /api/patient/receipts`
- Payments: `POST /api/payments/initialize`, `POST /api/payments/verify`, `POST /api/payments/webhook` (Paystack signature over raw body)
- Reports: `POST /api/reports`, `GET /api/reports/mine`
- Admin: `GET /api/admin/dashboard`, `GET /api/admin/doctors?status=`, `GET /api/admin/doctors/:id/credential`, `PATCH /api/admin/doctors/:id/status`, CRUD `/api/admin/causes` (max 10 active), `GET /api/admin/reports`, `PATCH /api/admin/reports/:id`, `GET /api/admin/audit-log`

Fee split: Soteria receives 4% of the consultation fee (2% base + 2%
platform share), the doctor receives 95% when hospital-affiliated and the
hospital 1%; solo doctors receive 96% (keeping the hospital share). An
optional 2% donation is added on top of the fee and goes to the chosen
cause. Emergency appointments (`isEmergency: true`) are always free — no
fee, commission, donation or payment is required. Ratings are shown publicly
only once a doctor has at least 50 ratings, and each patient can rate a
completed consultation once.

`POST /api/payments/webhook` must be reachable publicly by Paystack; point
the Paystack dashboard webhook URL at it.
