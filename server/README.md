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
