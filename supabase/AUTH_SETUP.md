# SoteriaER — email-only Supabase Auth setup

Email + password **and** 6-digit email codes. No phone/SMS, social login, or
magic-link-only sign-in: password login stays available, and codes work for
sign-in, sign-up confirmation and password recovery. Public emergency search,
the **Call 112** button and hospital alerts work without an account;
`/profile`, `/staff` and `/admin` require sign-in (staff/admin pages also
require the matching role).

Pages added by the app:

| Route | Page |
| --- | --- |
| `/signup` | Full name, email, password, confirm password (≥ 8 chars) |
| `/login` | Two tabs: **Password** (default) and **Email code** |
| `/check-email` | “Check your email” — enter the 6-digit code or click the link, resend + 60 s cooldown |
| `/forgot-password` | Send a code (or link), verify it, then set a new password (never reveals if the email exists) |
| `/reset-password` | “Set new password” (arrive via verified code or emailed link) |
| `/auth/callback` | Landing page for confirmation/reset email links |
| `/profile` | Your name, optional phone (add later), read-only role |

Code entry is a single numeric input (`inputMode="numeric"`, paste and
`autoComplete="one-time-code"`), with the email shown, **Change email** and
**Resend code** on a 60-second countdown. The expected code length is one
frontend constant, `EMAIL_OTP_LENGTH = 6` in `src/lib/auth.js`, matching the
dashboard setting below.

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

## 2. Enable email auth, confirmation and email codes

**Dashboard → Authentication → Providers → Email**

- **Enable Email provider: ON.** Leave every other provider (Google, Apple,
  phone, …) **OFF** — email only, no SMS.
- **Confirm email: ON.** New users must confirm with a code or link before
  their first login.
- **Allow magic link / email OTP sign-in: ON**
  (`external_email_magic_link_disabled = false`). This is required for
  `signInWithOtp` and `verifyOtp` to work. The app never exposes a
  passwordless-only login: the code tab calls `signInWithOtp` with
  `shouldCreateUser: false`, so unknown emails receive no code. Supabase can
  return `422 otp_disabled` ("Signups not allowed for otp") for an unknown
  address; the app deliberately ignores every error here and always shows the
  same generic message, so the UI never reveals whether an email is
  registered. Links in the emails still work too.
- **Secure email change: ON** (recommended; requires confirming the new
  address too).
- Password requirements (Authentication → Providers → Email → Password, or
  Authentication → Settings): **minimum length 8**. The app also validates
  ≥ 8 characters client-side.

**Dashboard → Authentication → Settings → OTP settings (or Email OTP)**

- **Email OTP length: 6** (`mailer_otp_length = 6`) — must match
  `EMAIL_OTP_LENGTH` in `src/lib/auth.js`.
- **Email OTP expiry: 600 seconds / 10 minutes** (`mailer_otp_exp = 600`).

> The default Supabase mailer is rate-limited (a few emails/hour) and is
> meant for development. For production, configure custom SMTP
> (Authentication → Emails → SMTP Settings — e.g. Brevo) so confirmation,
> sign-in and reset emails actually arrive.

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
- code login (`signInWithOtp`) → `<origin>/auth/callback` (for the link in the email)
- password reset → `<origin>/auth/callback?next=/reset-password`

`/auth/callback` exchanges the tokens in a link for a session, then sends the
user back to where they were (stored before sign-up, kept in sessionStorage
across the trip to the inbox) or to `/profile` / `/staff` depending on role.
Reset links land on `/reset-password` via the same page.

## 4. Email templates — add `{{ .Token }}`

**Dashboard → Authentication → Emails → Email Templates.** Add the
`{{ .Token }}` placeholder to all three templates so each email includes the
6-digit code, and **keep `{{ .ConfirmationURL }}` exactly as-is** so the
existing link flows keep working. Suggested minimal templates:

**Confirm signup** — Subject: `Confirm your email address`

```html
<h2>Confirm your email address</h2>
<p>Your SoteriaER confirmation code is <strong>{{ .Token }}</strong>. It expires in 10 minutes.</p>
<p>Enter the code on the confirmation screen, or follow the link below:</p>
<p><a href="{{ .ConfirmationURL }}">Confirm email address</a></p>
<p>If you didn't create this account, ignore this email.</p>
```

**Magic link** (used for code sign-in) — Subject: `Your SoteriaER sign-in code`

```html
<h2>Your SoteriaER sign-in code</h2>
<p>Your sign-in code is <strong>{{ .Token }}</strong>. It expires in 10 minutes.</p>
<p>Enter it on the “Email code” tab, or follow the link below:</p>
<p><a href="{{ .ConfirmationURL }}">Sign in</a></p>
<p>If you didn't request this, ignore this email.</p>
```

**Reset password** — Subject: `Reset your SoteriaER password`

```html
<h2>Reset your SoteriaER password</h2>
<p>Your password reset code is <strong>{{ .Token }}</strong>. It expires in 10 minutes.</p>
<p>Enter it on the reset screen, or follow the link below:</p>
<p><a href="{{ .ConfirmationURL }}">Reset password</a></p>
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
2. **Confirmation code** — enter the 6-digit code from the email (or click the
   link) → signed in and returned to where you started. A wrong code shows
   “That code is incorrect or has expired. Request a new one.”
3. **Resend** — request a new code; the button shows a 60 s cooldown; the old
   code stops working and the new one confirms the account.
4. **Login before confirming** — rejected with “Confirm your email first”.
5. Check in the Dashboard that a `profiles` row exists with `role = 'user'`
   and your full name. As this user, `/staff` and `/admin` show
   “You don't have access”; the profile page lets you add a phone number.
6. **Code login** — on `/login`, open the **Email code** tab, send a code and
   verify it. Try an unregistered email too: the message is identical and no
   email is sent.
7. **Password login** — switch back to **Password** and sign in normally.
   Reload the page: you stay signed in. Log out via the account menu.
8. **Forgot password** at `/forgot-password` with a registered *and* an
   unregistered email — both show the same “if an account exists…” message;
   only the registered one receives a code.
9. **Reset** — enter the 6-digit code → “Set new password”, choose a new
   password (≥ 8 chars), log in with it. The old password no longer works.
   The emailed reset link still works as before.
10. **Expired code** — wait past 10 minutes (or temporarily set OTP expiry to
    2 s in the dashboard), then verify: plain expiry error, no session.
11. **Roles** — promote a test account to `staff`/`admin` with the SQL in
    §1; the header gains **Dashboard** (staff/admin) and **Admin** (admin).
    Confirm a plain `user` still cannot change their role from `/profile`
    (there is no such control; the API rejects it too).
12. Public pages (`/`, search, call button, alerts) work logged out.
