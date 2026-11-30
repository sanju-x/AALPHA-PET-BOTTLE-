-- Run AFTER the existing supabase/schema.sql.
-- Multi-company owner portal + hidden main-admin authorization.
create table if not exists public.main_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.company_profiles (
  company_id uuid primary key references public.companies(id) on delete cascade,
  tagline text,
  description text,
  phone text,
  whatsapp text,
  email text,
  address text,
  logo_url text,
  cover_url text,
  hero_title text,
  hero_description text,
  updated_at timestamptz not null default now()
);

alter table public.main_admins enable row level security;
alter table public.company_profiles enable row level security;

-- Only a logged-in main admin can read the main-admin list. No browser writes to this table.
drop policy if exists "Main admins can read own main admin record" on public.main_admins;
create policy "Main admins can read own main admin record" on public.main_admins
for select to authenticated using (user_id = auth.uid() and is_active = true);

-- Public profile read is safe: this table contains only public-facing company details.
drop policy if exists "Public can read active company profiles" on public.company_profiles;
create policy "Public can read active company profiles" on public.company_profiles
for select using (exists(select 1 from public.companies c where c.id=company_id and c.is_active=true));

drop policy if exists "Company admins can read own profile" on public.company_profiles;
create policy "Company admins can read own profile" on public.company_profiles
for select to authenticated using (public.is_company_admin(company_id));

drop policy if exists "Company admins can insert own profile" on public.company_profiles;
create policy "Company admins can insert own profile" on public.company_profiles
for insert to authenticated with check (public.is_company_admin(company_id));

drop policy if exists "Company admins can update own profile" on public.company_profiles;
create policy "Company admins can update own profile" on public.company_profiles
for update to authenticated using (public.is_company_admin(company_id)) with check (public.is_company_admin(company_id));

-- Separate public bucket for company logo and cover images.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('company-media','company-media',true,8388608,array['image/png','image/jpeg','image/webp'])
on conflict(id) do update set public=true,file_size_limit=8388608,allowed_mime_types=array['image/png','image/jpeg','image/webp'];

drop policy if exists "Public can view company media" on storage.objects;
create policy "Public can view company media" on storage.objects
for select using(bucket_id='company-media');

drop policy if exists "Company admins can upload company media" on storage.objects;
create policy "Company admins can upload company media" on storage.objects
for insert to authenticated with check(
  bucket_id='company-media' and public.is_company_admin((storage.foldername(name))[1]::uuid)
);
drop policy if exists "Company admins can update company media" on storage.objects;
create policy "Company admins can update company media" on storage.objects
for update to authenticated using(
  bucket_id='company-media' and public.is_company_admin((storage.foldername(name))[1]::uuid)
) with check(
  bucket_id='company-media' and public.is_company_admin((storage.foldername(name))[1]::uuid)
);
drop policy if exists "Company admins can delete company media" on storage.objects;
create policy "Company admins can delete company media" on storage.objects
for delete to authenticated using(
  bucket_id='company-media' and public.is_company_admin((storage.foldername(name))[1]::uuid)
);

-- MAIN ADMIN BOOTSTRAP:
-- First create/invite this email in Supabase Authentication > Users.
-- Then run this statement. It does not set or expose a password.
insert into public.main_admins(user_id,is_active)
select id,true from auth.users where lower(email)=lower('sajeedsanju9562@gmail.com')
on conflict(user_id) do update set is_active=true;

-- Optional: seed a public profile row for the existing Aalpha company.
insert into public.company_profiles(company_id,tagline,phone,whatsapp,address,hero_title,hero_description)
select id,'Packaging solutions','+919567064993','+919567064993','VK Kadavu, Thrithala, Pattambi, Kerala','Packaging that makes your brand stand out.','Explore bottle and closure options designed around your product.'
from public.companies where slug='aalpha'
on conflict(company_id) do nothing;

-- Let an assigned company admin edit only their own public company name.
drop policy if exists "Company admins can update own company" on public.companies;
create policy "Company admins can update own company" on public.companies
for update to authenticated using (public.is_company_admin(id)) with check (public.is_company_admin(id));
