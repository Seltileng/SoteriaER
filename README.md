# SoteriaER

**Find a hospital that can take them. Now.**

SoteriaER is a mobile-first web app for Nigeria that helps bystanders and families find the nearest hospital able to accept a road-crash victim right now. It ranks hospitals that have confirmed they are accepting emergencies first, then sorts by distance, and shows reported beds, oxygen and blood availability, last update time, tap-to-call, directions and a heads-up alert to the hospital.

Built with **React 19 + Vite + React Router + Leaflet/OpenStreetMap + Supabase Auth**.

> SoteriaER does not provide medical advice, and an alert is never a bed reservation. In a real emergency, call **112**.

---

## Quick start

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # production build in dist/
npm run preview  # serve the production build
npm run lint     # ESLint (flat config)
```

No environment variables are required to try the app. With `VITE_API_URL` unset, SoteriaER runs in **sample mode** against a local sample backend stored in the browser.

### Sample accounts

| Role  | Email               | Password        | Hospital                        |
| ----- | ------------------- | --------------- | ------------------------------- |
| Staff | `staff@soteria.ng`  | `soteria-demo`  | Lagos University Teaching Hospital (LUTH) |
| Admin | `admin@soteria.ng`  | `soteria-demo`  | Hospital network admin          |

On the login page you can tap either sample account to fill the form. In sample mode the staff account is linked to the sample LUTH record, which is the top option for Yaba and Surulere.

### Seeing the "top hospital stopped accepting" alert

1. Open the public home page in one tab and pick **Yaba, Lagos** (or **Surulere, Lagos**). LUTH is the top recommended hospital.
2. In a second tab, sign in as the staff sample account and switch **Accepting emergencies** off at LUTH (or sign in as admin and remove LUTH).
3. Return to the first tab. Because sample changes are broadcast between tabs, the results refresh immediately and show a clear "stopped accepting" banner with the next available option. In live mode the same check runs on each 15-second refresh.

---

## What is in the app

### Public home (`/`) — no login

- Asks for the crash location using the device location (with a friendly error + manual fallback) or a manual area list covering Lagos, Abuja, Port Harcourt, Ibadan, Kano, Enugu, Kaduna and Benin City.
- Shows nearest hospitals first in a list **and** on a lazy-loaded Leaflet/OSM map (side by side on desktop, List/Map tabs on mobile).
- Cards show accepting status, distance, beds / oxygen / blood, last update time, **Call**, **Directions** (Google Maps) and **Alert hospital**.
- Ranking: `accepting + fresh` → `accepting + stale ("Unconfirmed")` → `not accepting`, each group sorted by distance, then name.
- Refreshes every 15 seconds while the tab is visible and online; also refreshes on reconnect, on tab focus and when sample data changes.
- If the previous top hospital stops accepting (or is removed), a prominent banner names the next option, or tells you to call 112 if none remain.
- If no hospital is accepting, a critical banner says so and points to 112.
- A visible **Call 112** button floats on every public page.
- Loading skeletons, empty state, error state with retry, offline/refresh-problem banners and stale ("Unconfirmed") marking.
- Every demo record is labelled **Sample data** at page, card, modal and map level.

### Staff login (`/login`)

- Email/password sign-in via Supabase Auth in live mode, or the sample accounts in sample mode.
- Redirects back to the page you were trying to reach.

### Staff dashboard (`/staff`) — requires sign-in

- Large one-tap toggles for **Accepting emergencies**, **Beds**, **Oxygen** and **Blood**.
- **Confirm still correct** button to refresh `updatedAt` so the hospital stops showing as stale.
- Incoming alerts from the public "Alert hospital" form, with a new-alert count, dismissible seen state and polling.
- Saves are optimistic with per-toggle saving/error feedback and a retry-safe flow.

### Admin (`/admin`) — requires sign-in

- Network stats: total, verified, accepting now (fresh), needs review.
- Search by name or phone.
- **Add hospital** modal with validation (name, phone, latitude/longitude inside Nigeria, reported status toggles, verified toggle). Everything starts off for safety.
- **Verify / Unverify** and **Remove** (with confirmation dialog).
- Loading, error, empty, no-search-match and offline states.

---

## Environment variables

Copy `.env.example` to `.env` and fill in as needed:

| Variable                   | Purpose                                                                 |
| -------------------------- | ----------------------------------------------------------------------- |
| `VITE_API_URL`             | Base URL of the SoteriaER API, e.g. `https://api.example.com` (no trailing slash). |
| `VITE_SUPABASE_URL`        | Supabase project URL (for live staff/admin auth).                       |
| `VITE_SUPABASE_ANON_KEY`   | Supabase anon/public key.                                               |
| `VITE_DEMO_MODE`           | Optional. `true` forces sample mode even if an API URL is present.      |

### Sample mode vs live mode

- **Sample mode** (`VITE_API_URL` empty, or `VITE_DEMO_MODE=true`): all data lives in `localStorage` (`soteriaer_demo_db_v1`) and is clearly labelled sample data. The sample database resets itself if it is older than 12 hours, and can be cleared by removing that key. Auth is local and accepts only the two sample accounts. Sample phone numbers are fictional (`+234 800 000 0101`–`0125`).
- **Live mode** (`VITE_API_URL` set): requests go to the real API. Sample hospitals are **never** mixed into or substituted for live results. If the API is unreachable, the home page shows cached live results (if any, at most 24 hours old, forced to "Unconfirmed") along with a clear warning; otherwise it shows an error state with retry. Staff/admin mutations never silently fall back to sample data.
- If `VITE_API_URL` is set but `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` are missing, staff/admin login shows a configuration message and cannot sign in. Public search still works.

---

## API contract

All live requests send `Accept: application/json`, and staff/admin requests also send `Authorization: Bearer <supabase access token>`.

| Method   | Endpoint                        | Auth  | Notes |
| -------- | ------------------------------- | ----- | ----- |
| `GET`    | `/api/hospitals?lat=&lng=`      | none  | Public list. `distanceKm` and `stale` may be supplied by the server; if `distanceKm` is missing the client computes it with the haversine formula. |
| `POST`   | `/api/alerts`                   | none  | Body `{ hospitalId, note }`. |
| `GET`    | `/api/staff/hospital`           | staff | Hospital linked to the signed-in staff user. |
| `PATCH`  | `/api/staff/hospital`           | staff | Body `{ accepting, beds, oxygen, blood }`. `Confirm still correct` sends the current values. |
| `GET`    | `/api/staff/alerts`             | staff | Incoming alerts for that hospital. |
| `POST`   | `/api/admin/hospitals`          | admin | Body `{ name, phone, lat, lng, accepting, beds, oxygen, blood, verified }`. |
| `PATCH`  | `/api/admin/hospitals/:id`      | admin | Partial update, e.g. `{ verified: true }`. |
| `DELETE` | `/api/admin/hospitals/:id`      | admin | Remove a hospital. |

### Hospital fields

`id`, `name`, `phone`, `lat`, `lng`, `accepting`, `beds`, `oxygen`, `blood`, `verified`, `updatedAt`, `distanceKm`, `stale`.

The client normalises both camelCase (`updatedAt`, `distanceKm`) and snake_case (`updated_at`, `distance_km`) and unwraps either a bare object/array or `{ hospital }` / `{ hospitals }` / `{ alerts }` envelopes. Booleans accept `true/false` or `0/1`.

### Assumptions made where the brief was silent

- **Admin list**: there is no dedicated admin list endpoint in the brief, so the admin page loads hospitals through the public `GET /api/hospitals?lat=9.0765&lng=7.3986` (central Nigeria, so all entries are returned) and filters client-side.
- **Auth**: routes are gated by the `profiles` role loaded by the frontend (`/admin` = admin, `/staff` = staff/admin, `/profile` = any signed-in user); the backend independently enforces roles on `/api/admin/*` and scopes `/api/staff/*` to the caller's hospital.
- **Response bodies**: `POST /api/alerts` and `DELETE` may return empty or any JSON body. `PATCH`/`POST` responses may return the updated hospital or just `{}`/the fallback; the UI merges returned fields tolerantly and falls back to the submitted values.

### Ranking, staleness and caching

- Staleness: the API's `stale` flag is used; sample data also marks entries stale after 90 minutes without an update.
- Ranking buckets: `0` accepting + fresh, `1` accepting + stale (shown as **Unconfirmed**; no longer treated as a confirmed "accepting now"), `2` not accepting. Within a bucket, sort by `distanceKm` ascending, then name. Hospitals without valid coordinates are listed last.
- "Accepting now" counts only `accepting && !stale`.
- The top-change detector compares the previous top-ranked hospital with each new fetch and alerts when it stopped accepting or disappeared from the list.
- Polling only runs while the tab is visible and `navigator.onLine` is true; it also refreshes when the tab becomes visible or the browser reconnects.
- Live results are cached in `localStorage` (`soteriaer_hospital_cache_v1`) per rounded location for up to 24 hours and only read when an initial live fetch fails. Cached entries older than a minute are forced to `stale`.
- "Alert sent" state is remembered per session in `sessionStorage` (`soteriaer_alerted_hospitals_v1`) to avoid accidental duplicate alerts; the note itself is freely editable/sendable again in a new session.

---

## Backend API (`server/`)

The live backend lives in [`server/`](server/README.md): Node.js/Express +
Supabase (PostgreSQL + Auth), with SQL in [`supabase/schema.sql`](supabase/schema.sql)
(tables, RLS, fictional seed in `supabase/seed.sql`). Quick start: run the SQL
in the Supabase SQL Editor, link staff/admin `profiles`, copy
`server/.env.example` to `server/.env` (the service-role key stays on the
server only), then `npm --prefix server install && npm run api`. Details,
endpoint table and smoke tests are in [`server/README.md`](server/README.md).

## Supabase Auth setup (live mode)

Email + password and 6-digit email codes (no phone/SMS, social or
passwordless-only login). Sign-up (`/signup`), two-tab login (**Password** /
**Email code**), check-your-email with code entry + resend/cooldown,
forgot/reset password via code or link, `/profile` and an account menu with
log out are implemented; public search, the call button and alerts need no
account.

1. Follow the step-by-step guide in [`supabase/AUTH_SETUP.md`](supabase/AUTH_SETUP.md):
   run [`supabase/schema.sql`](supabase/schema.sql) (a trigger gives every new
   account a `profiles` row with role `user`; only an admin can promote to
   `staff`/`admin`; RLS restricts users to their own row), enable the Email
   provider with **Confirm email ON**, **Magic link / OTP sign-in ON** and
   minimum password length 8, set **Email OTP length 6** and **10-minute
   expiry**, and set the Site URL / redirect URLs (`<origin>/auth/callback`,
   `<origin>/reset-password`) plus `{{ .Token }}` in the Confirm signup,
   Magic link and Reset password email templates.
2. Put the project URL and anon key (`VITE_SUPABASE_URL`,
   `VITE_SUPABASE_ANON_KEY`) in `.env` — see `.env.example`. Never put the
   service-role key in the frontend.
3. The SoteriaER API verifies the Supabase JWT on staff/admin routes and uses
   the `profiles` role: staff must also be linked to a hospital so
   `GET /api/staff/hospital` returns it. Sample mode (no `VITE_API_URL`)
   keeps local sample accounts and simulates this flow in-browser.

## Deploying

`npm run build` outputs a static SPA in `dist/`. Because routes like `/staff`, `/admin` and `/login` are client-side, configure a rewrite to `index.html`:

- **Netlify**: `public/_redirects` is included (`/* /index.html 200`).
- **Vercel**: `vercel.json` rewrites all paths to `/index.html`.
- **Nginx**: `try_files $uri $uri/ /index.html;`.
- **Other static hosts**: enable SPA fallback / 404 → `index.html`.

The public search and map are split from the staff/admin bundle, and the Leaflet map is loaded lazily, so first paint on the public page does not pay for auth or map code. The Manrope variable font is self-hosted via `@fontsource-variable/manrope` (no external font requests). Map tiles come from OpenStreetMap and require network access; if tiles fail, a warning overlay is shown while the rest of the app keeps working.

---

## Project structure

```
src/
  App.jsx                 Public routes + lazy staff area
  StaffArea.jsx           AuthProvider-wrapped /login, /staff, /admin routes
  main.jsx                Entry: BrowserRouter, Manrope, styles
  styles.css              Design system and responsive layout
  components/             Header, layout, cards, map, modals, toggles, call 112, etc.
  context/AuthContext.jsx Demo or Supabase auth
  hooks/                  useOnlineStatus, useMediaQuery
  lib/
    config.js             Env flags (DEMO_MODE, refresh interval)
    api.js                API client + sample-mode branching
    demoBackend.js        localStorage sample backend for hospitals/alerts/auth
    demoData.js           Clearly labelled sample hospitals, areas and accounts
    hospitals.js          Normalisation, availability, ranking, summaries
    geo.js / format.js    Haversine distance and formatting helpers
    supabase.js           Lazy Supabase client
  pages/                  Home, Login, StaffDashboard, Admin, NotFound
```

## Known limitations

- The sample backend is per-browser (`localStorage`); changes do not sync between devices. Cross-tab updates work in the same browser via `storage` events and the sample refresh event.
- Live mode is wired to the documented contract above; the backend in `server/` has been provisioned against a real Supabase project (schema, seed, RLS and the public/alert endpoints verified live), but no real staff/admin accounts have been created in it yet.
- Directions open Google Maps in a new tab, which needs a connection.
