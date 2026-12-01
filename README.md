# Aalpha PET Bottle Website + Admin Panel

Mobile-first static site for Cloudflare Pages with a Supabase-powered admin panel and multi-company-ready product catalogue.

## Package contents
- `index.html` — public website
- `admin/index.html` — secure admin login and product manager
- `admin/admin.js` — Supabase Auth, company membership and product CRUD
- `admin/config.js` — Supabase URL and public anon/publishable key placeholders
- `supabase/schema.sql` — database, Row Level Security, image bucket and policies
- `assets/aalpha-logo.png` — company logo
- `_headers`, `robots.txt`

## A. Configure Supabase
1. Create a Supabase project.
2. Open SQL Editor and run all of `supabase/schema.sql`.
3. In Supabase Project Settings → API, copy the Project URL and publishable/anon key.
4. Edit `admin/config.js`:
   - `AALPHA_SUPABASE_URL` = your Project URL
   - `AALPHA_SUPABASE_ANON_KEY` = your publishable/anon key
   - Never use the `service_role` key in browser code.
5. In Supabase Authentication → URL Configuration, add your Cloudflare Pages URL to Site URL and Redirect URLs. For local testing, add the local development URL if needed.

## B. Create the first administrator
1. In Supabase Authentication → Users, create the first user with email and password (or invite the user).
2. Copy the user's UUID.
3. In Table Editor, copy the Aalpha row UUID from `companies`.
4. In SQL Editor, run the bootstrap `insert into public.company_admins...` statement at the bottom of `supabase/schema.sql`, replacing the UUID placeholders and assigning `super_admin`.
5. Sign in at `https://YOUR-SITE/admin/`.

## C. Add more administrators
1. Create/invite the person under Supabase Authentication → Users.
2. Copy their Auth user UUID and the relevant company UUID.
3. Add a row to `public.company_admins` with role `admin` and `is_active=true`.
4. They can sign in at `/admin/`. They only see products for companies where they have active membership.

Supabase Auth handles passwords. Do not share admin passwords in chat or store them in GitHub.

## D. Add products
1. Sign in at `/admin/`.
2. Choose the company (only assigned companies are shown).
3. Click **Add product**.
4. Enter product name, category, optional SKU, verified description/specifications and capacity.
5. Select one main image (PNG/JPG/WebP, max 5 MB).
6. Save as Published or Draft.
7. Published products are available to the public catalogue database query; drafts are admin-only.

## E. Cloudflare Pages deployment
- Connect the GitHub repository to Cloudflare Pages.
- Framework preset: None
- Build command: blank
- Build output directory: `/`
- Root directory: `/`
- Deploy branch: `main`
- Every GitHub push triggers a new deployment.

After deploy, test `/` and `/admin/`. The admin panel needs a valid Supabase project and at least one active admin membership.

## Security model
- Supabase Auth authenticates administrators.
- Row Level Security limits product reads/writes by company membership.
- Storage policies limit uploads/updates/deletes to assigned company admins; images are publicly readable for the public product catalogue.
- Only the publishable/anon key belongs in browser configuration. Never commit service-role keys.
- Multiple companies are supported by `companies` and `company_admins`; create additional company rows and assign admins as required.

## Current implementation scope / limitations
- Product manager supports one main image per product.
- Product create/edit/delete, categories, descriptions, capacity, optional SKU/specifications, sort order and publish/draft status are supported.
- Admin accounts are created/invited from Supabase Auth dashboard; role assignment is performed by a trusted project owner in SQL/Table Editor.
- This package does not yet provide a self-service admin-invite screen, public quotation/enquiry database, PDF catalogue builder, or multi-company setup wizard.
- Public site's current sample catalogue remains demo content until the public page is connected to the Supabase products table and sample data is replaced with approved Aalpha product data.


# Multi-company platform upgrade (Main Admin + Business Owner Admin)

This upgrade adds a private Main Admin page, owner account provisioning, per-company public website settings, company logo/cover images, and tenant-specific product catalogues. Existing blue/white glassmorphism styling is retained.

## 1. Apply the database upgrade
1. Open Supabase → SQL Editor.
2. Run `supabase/multi_tenant_upgrade.sql` AFTER the original `supabase/schema.sql`.
3. In Supabase → Authentication → Users, create the main administrator account using `sajeedsanju9562@gmail.com`. Set a new secure password there; do not put passwords in GitHub or website files.
4. Run the bootstrap statement at the bottom of the upgrade SQL (it inserts that existing Auth user into `public.main_admins`). Verify a row exists in `public.main_admins`.

## 2. Deploy the secure company-creation function
The main admin creates Auth users, so this must happen on the server. The service-role key is used only by the Supabase Edge Function and must NEVER be put in `admin/config.js` or any browser file.

From a machine with the Supabase CLI installed and linked to this project, deploy:

```bash
supabase functions deploy create-company-admin
```

The function uses the Supabase-provided `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` environment secrets. Confirm those are available in Edge Function secrets/settings. Never paste the service-role key into the website.

## 3. Main Admin access
- On the public website, click the company logo six times within about 2.2 seconds.
- This opens `/master-admin/`.
- Sign in with the approved main-admin Auth account. The app also checks `public.main_admins`; the hidden click sequence is only a convenience, not the security control.
- Create a company name, URL slug, owner email, and a temporary password (minimum 10 characters).
- The panel creates the company, owner Auth account, company membership, and blank company profile.
- It displays the public link in the form `https://YOUR-SITE/?company=company-slug`.

## 4. Business Owner access
- All owners use the same `/admin/` login page, but their active `company_admins` membership limits them to their company data.
- They can manage products and edit website settings: company name, tagline, phone, WhatsApp, public email, address, homepage headline/description, about text, logo and cover image.
- Product images remain managed in the catalogue panel. Public product lists show only published products.

## 5. Deploy
Commit and push the complete project folder to GitHub. Cloudflare Pages should deploy the static pages. Deploy the Edge Function separately using the Supabase CLI as above.

## Security notes
- Never hardcode the main-admin password or any owner password in source code.
- The main-admin role is checked server-side by the Edge Function and in the Main Admin UI. The logo's six-click behavior does not grant access.
- The Supabase service-role key must remain in Supabase Edge Function secrets only.
- This is an initial company/owner provisioning workflow. For production use, add an owner first-login password-change flow, password reset, audit log, and account suspension controls.


## Shared admin sign-in (latest update)

- All administrators use the same `/admin/` sign-in page.
- After successful sign-in, the app checks `public.main_admins`. An active main-admin account is sent to `/master-admin/`; all other accounts are sent to their assigned company-owner panel at `/admin/`.
- Visiting `/master-admin/` without an active signed-in session redirects to `/admin/`.
- Main Admin can create companies and owner accounts. Company owners can edit their own company name, public contact details, homepage text, logo, cover image, and products. The public site keeps the shared Aalpha template/design across companies.
- The current owner editor exposes content, images, and catalogue fields; it does not provide a free-form visual page builder or arbitrary layout/theme editing.
- A real password cannot safely be provisioned by editing static website files. Set or invite the main-admin Auth account through the identity provider, then change it after the first login. Never place passwords or service-role keys in GitHub.


## Main Admin: edit individual company accounts
1. Run `supabase/company-management.sql` in Supabase SQL Editor.
2. Deploy the new Edge Function: `supabase/functions/manage-company-admin/index.ts` as `manage-company-admin`.
3. Ensure the function has the standard Supabase secrets `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` configured in Edge Function secrets. Never place the service-role key in browser code or GitHub.
4. Upload the updated project to GitHub and let Cloudflare Pages redeploy.
5. Open `/master-admin/`. Each company card now has **Manage** for name, public slug, validity dates, active/suspended status, owner email and password reset. Blank owner email/password fields leave the existing credentials unchanged.

Company expiry is stored in the database and shown in Main Admin. To enforce expiry on public websites and owner logins, the public-site and owner-auth flows must also check `valid_from`, `valid_until`, and `is_active`; this package adds the management controls but does not silently modify existing auth flows.
