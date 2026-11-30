-- Aalpha multi-company catalogue schema for Supabase.
-- Run in Supabase SQL Editor. Uses Supabase Auth + Row Level Security.
create extension if not exists pgcrypto;

create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.company_admins (
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'admin' check (role in ('admin','super_admin')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key(company_id,user_id)
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  sku text,
  category text not null check (category in ('Water Bottles','Beverage Bottles','Caps & Closures')),
  description text,
  specifications text,
  capacity_ml numeric,
  image_path text,
  image_url text,
  sort_order integer not null default 0,
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(company_id,sku)
);

create index if not exists products_company_published_idx on public.products(company_id,is_published,sort_order);
create index if not exists company_admins_user_idx on public.company_admins(user_id,company_id);

create or replace function public.is_company_admin(target_company uuid)
returns boolean language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.company_admins ca
    where ca.company_id = target_company
      and ca.user_id = auth.uid()
      and ca.is_active = true
  );
$$;

alter table public.companies enable row level security;
alter table public.company_admins enable row level security;
alter table public.products enable row level security;

drop policy if exists "Public can view active companies" on public.companies;
create policy "Public can view active companies" on public.companies
for select using (is_active = true);

drop policy if exists "Admins can view their memberships" on public.company_admins;
create policy "Admins can view their memberships" on public.company_admins
for select to authenticated using (user_id = auth.uid());

drop policy if exists "Public can view published products" on public.products;
create policy "Public can view published products" on public.products
for select using (
  is_published = true and exists (
    select 1 from public.companies c where c.id=company_id and c.is_active=true
  )
);

drop policy if exists "Company admins can view all company products" on public.products;
create policy "Company admins can view all company products" on public.products
for select to authenticated using (public.is_company_admin(company_id));

drop policy if exists "Company admins can insert products" on public.products;
create policy "Company admins can insert products" on public.products
for insert to authenticated with check (public.is_company_admin(company_id));

drop policy if exists "Company admins can update products" on public.products;
create policy "Company admins can update products" on public.products
for update to authenticated using (public.is_company_admin(company_id))
with check (public.is_company_admin(company_id));

drop policy if exists "Company admins can delete products" on public.products;
create policy "Company admins can delete products" on public.products
for delete to authenticated using (public.is_company_admin(company_id));

-- Public image delivery; only authenticated admins assigned to the company can upload/delete.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('product-images','product-images',true,5242880,array['image/png','image/jpeg','image/webp'])
on conflict (id) do update set public=true,file_size_limit=5242880,
  allowed_mime_types=array['image/png','image/jpeg','image/webp'];

drop policy if exists "Public can view product images" on storage.objects;
create policy "Public can view product images" on storage.objects
for select using (bucket_id='product-images');

drop policy if exists "Company admins can upload product images" on storage.objects;
create policy "Company admins can upload product images" on storage.objects
for insert to authenticated with check (
  bucket_id='product-images'
  and public.is_company_admin((storage.foldername(name))[1]::uuid)
);

drop policy if exists "Company admins can update product images" on storage.objects;
create policy "Company admins can update product images" on storage.objects
for update to authenticated using (
  bucket_id='product-images'
  and public.is_company_admin((storage.foldername(name))[1]::uuid)
) with check (
  bucket_id='product-images'
  and public.is_company_admin((storage.foldername(name))[1]::uuid)
);

drop policy if exists "Company admins can delete product images" on storage.objects;
create policy "Company admins can delete product images" on storage.objects
for delete to authenticated using (
  bucket_id='product-images'
  and public.is_company_admin((storage.foldername(name))[1]::uuid)
);

-- Seed Aalpha once. Safe to run repeatedly.
insert into public.companies(name,slug,is_active)
values ('Aalpha PET Bottle','aalpha',true)
on conflict (slug) do nothing;

-- FIRST ADMIN BOOTSTRAP:
-- 1) Create the first admin user in Supabase Authentication > Users > Add user.
-- 2) Copy that user's UUID and the Aalpha company UUID.
-- 3) Run this statement after replacing the two values:
-- insert into public.company_admins(company_id,user_id,role,is_active)
-- values ('AALPHA_COMPANY_UUID','AUTH_USER_UUID','super_admin',true)
-- on conflict (company_id,user_id) do update set role='super_admin',is_active=true;

-- ADD MORE ADMINS:
-- Create/invite each user in Supabase Authentication > Users, then add a membership:
-- insert into public.company_admins(company_id,user_id,role,is_active)
-- values ('COMPANY_UUID','NEW_AUTH_USER_UUID','admin',true)
-- on conflict (company_id,user_id) do update set role='admin',is_active=true;

-- Do not expose the Supabase service_role key in website files.
