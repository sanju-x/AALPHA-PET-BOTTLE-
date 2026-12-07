# Aalpha Multi-Company Website Platform

One Main Admin creates companies; each company owner gets their own login, dashboard and public website.

- Public site: `https://YOUR-SITE/?company=aalpha`
- Common login: `/login/` → sends you to `/master-admin/` (Main Admin) or `/admin/` (company owner)
- One-time setup page: `/setup/` (locks itself after use)

## Setup (one time, about 20 minutes)

### 1. Put the code on GitHub
Delete the old files in your repository and upload everything from this folder (keep the folder structure). Commit.

### 2. Add your public key
Supabase → **Project Settings → API Keys**. Copy the **Publishable key** (starts with `sb_publishable_`; the legacy `anon` key also works).
Edit `assets/js/config.js`, replace `PASTE_YOUR_PUBLISHABLE_KEY_HERE`, commit.
Never paste the `service_role` / secret key anywhere in this project.

### 3. Create the database
Supabase → **SQL Editor** → New query → paste all of `supabase/migrations/20261205000001_platform.sql` → **Run**.
It is safe to run again, and it keeps any existing companies, owners and products.

### 4. Deploy the backend functions (pick ONE)
**A. One command on your computer** — install the [Supabase CLI](https://supabase.com/docs/guides/cli), run `supabase login`, then:
```
bash scripts/deploy.sh
```
It applies the migration, deploys the 3 functions and prints a **SETUP TOKEN**. Write it down.

**B. Automatic from GitHub** — in your repo: Settings → Secrets and variables → Actions, add
`SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_REF` (`kadcbdpezozhcmumyjor`) and `SETUP_TOKEN` (invent a random 32+ character string).
Then Actions → *Deploy Supabase backend* → Run workflow. After this, every push that changes `supabase/` redeploys itself.

### 5. Tell Supabase your website address
Supabase → **Authentication → URL Configuration**: set **Site URL** to your Pages address and add `https://YOUR-SITE/login/` under **Redirect URLs**. (Needed for password-reset and invitation links.)

### 6. Host on Cloudflare Pages
Create a Pages project from the GitHub repo. Build command: *(empty)*. Output directory: `/`. Deploy.

### 7. Create the Main Admin
Open `https://YOUR-SITE/setup/`, enter the SETUP TOKEN, your email and a password. Then sign in at `/login/`.
(If your Supabase project already had a Main Admin, setup is already locked — just sign in with that account.)

### 8. Create companies — no more Supabase visits
Main Admin → **Create company** → business name, owner name, owner email, temporary password (or invitation link), start and expiry date → **Create**.
You get the login email, password/link and public website link to copy or share on WhatsApp.

## What the Main Admin can do from the dashboard
Create / edit / delete companies · change link ID · change owner email · reset password (or create a one-time reset link) · disable owner login · activate / suspend · set or extend validity (+30 days, +3 months, +1 year, no expiry) · copy website and login links · edit the admin contact shown on expired sites (Settings).

## Expiry and suspension
Enforced in the database, not just hidden in the page. When a plan expires (end of the expiry day, India time) or a company is suspended:
- the public site shows **"Plan expired — please contact the admin"** with your contact details (Settings),
- the owner cannot sign in to the dashboard, and cannot read or write products, images or content (the database refuses it),
- extending the date in Main Admin restores everything instantly. No data is deleted.

## Security notes
- Only the publishable key is in the browser. The service-role key exists only inside Supabase's Edge Functions.
- Every privileged action re-checks in the database that the caller is an active Main Admin.
- Owners can only touch their own company; they cannot change their own validity, status or slug.
- Passwords are never stored by this app; a temporary password is shown once, and owners must change it at first sign-in.
- Image uploads are limited to PNG/JPG/WebP, 5 MB (products) / 8 MB (logo, cover), inside the owner's own folder.

## Email note
"Forgot password" emails use Supabase's built-in mailer, which is heavily limited unless you add your own SMTP (Authentication → SMTP). The Main Admin buttons **Create reset link** and **Invitation link** need no email at all: copy the link and send it by WhatsApp.

## Troubleshooting
| Message | Meaning / fix |
|---|---|
| "Could not reach the server function…" | Step 4 not done (functions not deployed), or you are offline. |
| "Setup needed: paste your Supabase publishable key" | Step 2. |
| "Database not ready / run the SQL migration" | Step 3. |
| "Setup is disabled: SETUP_TOKEN secret is missing" | Step 4 (token secret not set). |
| "Invalid setup token" | Wrong token typed; use the one printed by deploy.sh / your GitHub secret. |
| Reset/invite link opens the wrong page | Step 5. |

## Folder map
```
index.html                public company website (?company=slug)
login/  setup/  admin/  master-admin/   pages
assets/                   shared CSS and JavaScript (config.js = your key)
supabase/migrations/      database: tables, security rules, storage
supabase/functions/       bootstrap-main-admin, create-company-admin, manage-company-admin
scripts/deploy.sh   .github/workflows/deploy-supabase.yml   deployment
_headers  robots.txt      Cloudflare security headers
```
