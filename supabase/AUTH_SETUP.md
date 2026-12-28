# SoteriaER — email-only Supabase Auth setup

Email + password only. No phone/OTP, social login, or magic links. Public
emergency search, the **Call 112** button and hospital alerts work without an
account; `/profile`, `/staff` and `/admin` require sign-in (staff/admin pages
also require the matching role).

Pages added by the app:

| Route | Page |
| --- | --- |
| `/signup` | Full name, email, password, confirm password (≥ 8 chars) |
| `/login` | Log in (returns you to where you were) |
| `/check-email` | “Check your email” with resend + 60 s cooldown |
| `/forgot-password` | Request a reset link (never reveals if the email exists) |
| `/reset-password` | Choose a new password (arrive via the emailed link) |
| `/auth/callback` | Landing page for confirmation/reset email links |
| `/profile` | Your name, optional phone (add later), read-only role |

Sessions persist across page reloads (`persistSession` + token auto-refresh in
`src/lib/supabase.js`). Log out from the account menu in the header.

## 1. Database (profiles, roles, RLS)

Run `schema.sql` in **Supabase Dashboard → SQL Editor** (or
`npm --prefix server run provision`, which applies it via the Management API).
It:

- creates `public.profiles (user_id, role, full_name, phone, hospital_id)`
  with `role ∈ ('user', 'staff', 'admin')`, default `'user'`;
- adds an `on_auth_user_created` trigger on `auth.users` that inserts a
  `role = 'user'` profile for every new sign-up, copying `full_name` from
  sign-up metadata (backfills existing users too);
- enables Row Level Security: users can read/update only their **own** row
  and only the `full_name`/`phone` columns; a guard trigger additionally
  blocks any signed-in user from changing `role` or `hospital_id`;
- there are no insert/delete policies for `anon`/`authenticated` — profiles
  are created by the trigger and roles are changed by an admin only, in the
  SQL Editor or with the service-role key (server side only).

Promote someone (SQL Editor, replace the placeholders):

```sql
-- make a hospital staff account (must be linked to a hospital)
update public.profiles
set role = 'staff',
    hospital_id = (select id from public.hospitals where name ilike '%<hospital name>%')
where user_id = (select id from auth.users where email = '<staff@example.com>');

-- make an admin
update public.profiles
set role = 'admin', hospital_id = null
where user_id = (select id from auth.users where email = '<admin@example.com>');
```

Users cannot change their own role: there is no role field anywhere in the
app UI, the column is not granted to `authenticated`, and the guard trigger
rejects changes made with a user JWT.

## 2. Enable email auth, require confirmation

**Dashboard → Authentication → Providers → Email**

- **Enable Email provider: ON.** Leave every other provider (Google, Apple,
  phone, …) **OFF** — sign-up is email + password only.
- **Confirm email: ON.** New users get a confirmation email and cannot log
  in until they click it (the app shows “Check your email” after sign-up).
- **Disable magic-link / email OTP sign-in** (`external_email_magic_link_disabled =
  true`): keeps password sign-in, confirmation links and recovery links
  working, while `/auth/v1/otp` returns “Login with magic link is disabled”.
- **Secure email change: ON** (recommended; requires confirming the new
  address too).
- Password requirements (Authentication → Providers → Email → Password, or
  Authentication → Settings): **minimum length 8**. The app also validates
  ≥ 8 characters client-side. Minimum/maximum password length settings are
  enforced by Supabase on sign-up and reset.
- Optional but recommended: enable **leaked password protection** and set
  reasonable **rate limits** (Authentication → Rate Limits) for sign-up,
  sign-in and token refresh.

> The default Supabase mailer is rate-limited (a few emails/hour) and is
> meant for development. For production, configure custom SMTP
> (Authentication → Emails → SMTP Settings — e.g. Brevo) so confirmation and
> reset emails actually arrive.

## 3. Site URL and redirect URLs

**Dashboard → Authentication → URL Configuration**

- **Site URL** (the fallback if no redirect is supplied):
  - Local development: `http://localhost:5173`
  - Live: `https://YOUR-PRODUCTION-DOMAIN` — set this to the deployed app
    origin when you deploy (no trailing path).
- **Redirect URLs** — add one line per URL (wildcards supported):

  ```
  http://localhost:5173/auth/callback
  http://localhost:5173/reset-password
  https://YOUR-PRODUCTION-DOMAIN/auth/callback
  https://YOUR-PRODUCTION-DOMAIN/reset-password
  ```

  Replace `YOUR-PRODUCTION-DOMAIN` with your real domain, and add the exact
  dev origin if you use a different local port/host (e.g. `127.0.0.1:5173`).

The app sends Supabase these `emailRedirectTo` / `redirectTo` values:

- sign-up confirmation → `<origin>/auth/callback`
- password reset → `<origin>/auth/callback?next=/reset-password`

`/auth/callback` exchanges the tokens in the link for a session, then sends
the user back to where they were (stored before sign-up, kept in
sessionStorage across the trip to the inbox) or to `/profile` / `/staff`
depending on role. Reset links land on `/reset-password` via the same page.

## 4. Email templates

**Dashboard → Authentication → Email Templates.** Keep the
`{{ .ConfirmationURL }}` placeholder exactly as-is — it carries the token.
Suggested minimal templates (subject + body):

**Confirm signup** — Subject: `Confirm your SoteriaER email`

```html
<h2>Welcome to SoteriaER</h2>
<p>Confirm your email address to finish creating your account:</p>
<p><a href="{{ .ConfirmationURL }}">Confirm my email</a></p>
<p>If you didn't create this account, ignore this email.</p>
```

**Reset password** — Subject: `Reset your SoteriaER password`

```html
<h2>Reset your SoteriaER password</h2>
<p>Choose a new password (at least 8 characters):</p>
<p><a href="{{ .ConfirmationURL }}">Reset my password</a></p>
<p>If you didn't request this, ignore this email — your password won't change.</p>
```

(The “Change email address” template can stay as the default if enabled.)

## 5. Frontend environment variables

Copy `.env.example` to `.env` at the repo root:

```bash
VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
```

The anon key is a public key and is safe in the frontend — RLS is what
protects data. **Never** put `SUPABASE_SERVICE_ROLE_KEY` in `.env` or prefix
it with `VITE_`; it lives only in `server/.env`.

## 6. Manual test checklist

1. **Sign up** at `/signup` with a fresh email → you land on
   “Check your email”; no session yet.
2. **Resend** — click resend; button shows a 60 s cooldown; a second
   confirmation email arrives.
3. **Login before confirming** — rejected with “Confirm your email first”.
4. **Confirm** — click the email link → you are signed in and returned to
   where you started (e.g. `/profile`, or the protected page you originally
   opened, which redirected you to `/login` first).
5. Check in the Dashboard that a `profiles` row exists with `role = 'user'`
   and your full name. As this user, `/staff` and `/admin` show
   “You don't have access”; the profile page lets you add a phone number.
6. **Reload** the page — you stay signed in (session persisted).
7. **Log out** via the account menu (top right) → back at the public search.
8. **Forgot password** at `/forgot-password` with a registered *and* an
   unregistered email — both show the same “if an account exists…” message;
   only the registered one receives mail.
9. **Reset** — click the link, set a new password (≥ 8 chars), log in with
   it. The old password no longer works.
10. **Roles** — promote a test account to `staff`/`admin` with the SQL in
    §1; the header gains **Dashboard** (staff/admin) and **Admin** (admin).
    Confirm a plain `user` still cannot change their role from `/profile`
    (there is no such control; the API rejects it too).
11. Public pages (`/`, search, call button, alerts) work logged out.
