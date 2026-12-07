-- =====================================================================
-- Aalpha multi-tenant platform: complete, re-runnable migration.
-- Safe on a NEW project and on your EXISTING project: it only creates
-- what is missing and never drops tables or data.
-- It DOES replace Row Level Security policies on the platform tables so
-- that suspension / expiry are enforced by the database itself.
-- =====================================================================
create extension if not exists pgcrypto;

-- ---------- helper: "today" in India time (expiry is by calendar day) ----------
create or replace function public.today_ist() returns date
language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;

-- ---------- companies ----------
create table if not exists public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.companies
  add column if not exists owner_name text,
  add column if not exists owner_email text,
  add column if not exists website_enabled boolean not null default true,
  add column if not exists valid_from date not null default public.today_ist(),
  add column if not exists valid_until date,
  add column if not exists updated_at timestamptz not null default now();

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'companies_slug_format') then
    alter table public.companies add constraint companies_slug_format
      check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 2 and 40);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'companies_validity_order') then
    alter table public.companies add constraint companies_validity_order
      check (valid_until is null or valid_until >= valid_from);
  end if;
end $$;
create index if not exists companies_validity_idx on public.companies(valid_from, valid_until);
drop trigger if exists companies_touch on public.companies;
create trigger companies_touch before update on public.companies for each row execute function public.touch_updated_at();

-- ---------- owners / memberships ----------
create table if not exists public.company_admins (
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (company_id, user_id)
);
alter table public.company_admins drop constraint if exists company_admins_role_check;
alter table public.company_admins add constraint company_admins_role_check check (role in ('owner','admin','super_admin'));
-- one login belongs to exactly one company; one owner per company
create unique index if not exists company_admins_one_company_per_user on public.company_admins(user_id);
create unique index if not exists company_admins_one_owner_per_company on public.company_admins(company_id) where role = 'owner';

-- ---------- main admins (written ONLY by the bootstrap Edge Function) ----------
create table if not exists public.main_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- ---------- platform settings (single row) ----------
create table if not exists public.platform_settings (
  id int primary key default 1 check (id = 1),
  platform_name text not null default 'Aalpha Platform',
  contact_name text,
  contact_phone text,
  contact_whatsapp text,
  contact_email text,
  setup_complete boolean not null default false,
  updated_at timestamptz not null default now()
);
-- Default admin contact = Aalpha's number from your brief. Edit it in Main Admin > Settings.
insert into public.platform_settings (id, contact_name, contact_phone, contact_whatsapp, setup_complete)
values (1, 'Aalpha PET Bottle', '+91 95670 64993', '+919567064993',
        exists (select 1 from public.main_admins where is_active))
on conflict (id) do nothing;

-- ---------- live website content ----------
create table if not exists public.company_profiles (
  company_id uuid primary key references public.companies(id) on delete cascade,
  tagline text, description text, phone text, whatsapp text, email text, address text,
  logo_url text, cover_url text, hero_title text, hero_description text,
  updated_at timestamptz not null default now()
);
alter table public.company_profiles
  add column if not exists cta_text text,
  add column if not exists map_url text,
  add column if not exists footer_text text,
  add column if not exists why_choose_points text,
  add column if not exists quality_info text,
  add column if not exists social_links jsonb not null default '{}'::jsonb;

-- ---------- unpublished edits (private to the owner) ----------
create table if not exists public.company_profile_drafts (
  company_id uuid primary key references public.companies(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  published_at timestamptz
);

-- ---------- products ----------
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  sku text,
  category text not null,
  description text,
  specifications text,
  capacity_ml numeric,
  image_path text,
  image_url text,
  sort_order integer not null default 0,
  is_published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, sku)
);
alter table public.products
  add column if not exists capacity_label text,
  add column if not exists is_featured boolean not null default false;
alter table public.products drop constraint if exists products_category_check;  -- categories are free text now
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'products_text_limits') then
    alter table public.products add constraint products_text_limits check (
      length(name) between 1 and 120 and length(category) between 1 and 60
      and coalesce(length(sku),0) <= 60 and coalesce(length(description),0) <= 2000
      and coalesce(length(specifications),0) <= 4000 and coalesce(length(capacity_label),0) <= 40);
  end if;
end $$;
create index if not exists products_company_idx on public.products(company_id, is_published, sort_order);
drop trigger if exists products_touch on public.products;
create trigger products_touch before update on public.products for each row execute function public.touch_updated_at();

-- =====================================================================
-- Access-state functions (the single source of truth for expiry/suspension)
-- =====================================================================
create or replace function public.is_main_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.main_admins m where m.user_id = auth.uid() and m.is_active)
$$;

-- 'active' | 'suspended' | 'disabled' | 'not_started' | 'expired' | 'not_found'
create or replace function public.company_state(p_company uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when c.id is null then 'not_found'
    when not c.is_active then 'suspended'
    when not c.website_enabled then 'disabled'
    when c.valid_from > public.today_ist() then 'not_started'
    when c.valid_until is not null and c.valid_until < public.today_ist() then 'expired'
    else 'active' end
  from (select 1) x left join public.companies c on c.id = p_company
$$;

create or replace function public.is_company_member(p_company uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.company_admins ca
                 where ca.company_id = p_company and ca.user_id = auth.uid() and ca.is_active)
$$;

-- an owner may act only while the company is ACTIVE and inside its validity dates
create or replace function public.is_company_admin(p_company uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_company_member(p_company) and public.company_state(p_company) = 'active'
$$;

-- =====================================================================
-- Row Level Security: wipe old policies on platform tables, then recreate
-- =====================================================================
do $$ declare r record; begin
  for r in select schemaname, tablename, policyname from pg_policies
           where schemaname = 'public' and tablename in
             ('companies','company_admins','company_profiles','company_profile_drafts','main_admins','products','platform_settings')
  loop execute format('drop policy %I on %I.%I', r.policyname, r.schemaname, r.tablename); end loop;
end $$;

alter table public.companies enable row level security;
alter table public.company_admins enable row level security;
alter table public.company_profiles enable row level security;
alter table public.company_profile_drafts enable row level security;
alter table public.main_admins enable row level security;
alter table public.products enable row level security;
alter table public.platform_settings enable row level security;

-- table privileges: start from nothing, grant only what is needed
revoke all on public.companies, public.company_admins, public.company_profiles,
  public.company_profile_drafts, public.main_admins, public.products, public.platform_settings
  from anon, authenticated;

-- companies: browsers may read only id/name/slug of LIVE companies, and an owner may rename their own.
grant select (id, name, slug) on public.companies to anon, authenticated;
grant update (name) on public.companies to authenticated;
create policy companies_read_live on public.companies for select to anon, authenticated
  using (public.company_state(id) = 'active');
create policy companies_owner_rename on public.companies for update to authenticated
  using (public.is_company_admin(id)) with check (public.is_company_admin(id));

-- company_admins / main_admins: a user may read only their own row. No browser writes.
grant select on public.company_admins, public.main_admins to authenticated;
create policy admins_read_own on public.company_admins for select to authenticated using (user_id = auth.uid());
create policy main_admins_read_own on public.main_admins for select to authenticated using (user_id = auth.uid() and is_active);

-- live profile: public read for live companies; written ONLY through publish_company_profile()
grant select on public.company_profiles to anon, authenticated;
create policy profiles_read_live on public.company_profiles for select to anon, authenticated
  using (public.company_state(company_id) = 'active');

-- drafts: private to the owner while the plan is active
grant select, insert, update on public.company_profile_drafts to authenticated;
create policy drafts_select on public.company_profile_drafts for select to authenticated using (public.is_company_admin(company_id));
create policy drafts_insert on public.company_profile_drafts for insert to authenticated with check (public.is_company_admin(company_id));
create policy drafts_update on public.company_profile_drafts for update to authenticated
  using (public.is_company_admin(company_id)) with check (public.is_company_admin(company_id));

-- products
grant select on public.products to anon;
grant select, insert, update, delete on public.products to authenticated;
create policy products_public_read on public.products for select to anon, authenticated
  using (is_published and public.company_state(company_id) = 'active');
create policy products_owner_read on public.products for select to authenticated using (public.is_company_admin(company_id));
create policy products_owner_insert on public.products for insert to authenticated with check (public.is_company_admin(company_id));
create policy products_owner_update on public.products for update to authenticated
  using (public.is_company_admin(company_id)) with check (public.is_company_admin(company_id));
create policy products_owner_delete on public.products for delete to authenticated using (public.is_company_admin(company_id));

-- platform settings: only the Main Admin, and only the contact fields (never setup_complete)
grant select on public.platform_settings to authenticated;
grant update (platform_name, contact_name, contact_phone, contact_whatsapp, contact_email) on public.platform_settings to authenticated;
create policy settings_main_read on public.platform_settings for select to authenticated using (public.is_main_admin());
create policy settings_main_update on public.platform_settings for update to authenticated
  using (public.is_main_admin()) with check (public.is_main_admin());

-- =====================================================================
-- RPCs used by the browser
-- =====================================================================
create or replace function public.platform_info() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('setup_complete', s.setup_complete, 'platform_name', s.platform_name,
    'contact', jsonb_build_object('name', s.contact_name, 'phone', s.contact_phone,
                                   'whatsapp', s.contact_whatsapp, 'email', s.contact_email))
  from public.platform_settings s where s.id = 1
$$;

-- public website status + admin contact (so an expired site can show "contact the admin")
create or replace function public.public_site_status(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c public.companies; info jsonb := public.platform_info();
begin
  select * into c from public.companies where slug = lower(coalesce(p_slug, ''));
  return jsonb_build_object('found', c.id is not null, 'company_id', c.id, 'name', c.name,
    'state', case when c.id is null then 'not_found' else public.company_state(c.id) end,
    'contact', info->'contact');
end $$;

-- who am I, and may I work? (drives login redirect)
create or replace function public.my_access() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare ca public.company_admins; c public.companies; st text; info jsonb := public.platform_info();
begin
  if auth.uid() is null then return jsonb_build_object('role', 'none'); end if;
  if public.is_main_admin() then return jsonb_build_object('role', 'main_admin'); end if;
  select * into ca from public.company_admins where user_id = auth.uid() limit 1;
  if ca.user_id is null then return jsonb_build_object('role', 'none', 'contact', info->'contact'); end if;
  select * into c from public.companies where id = ca.company_id;
  st := public.company_state(ca.company_id);
  if not ca.is_active then st := 'owner_disabled'; end if;
  return jsonb_build_object('role', 'owner', 'company_id', c.id, 'company_name', c.name, 'slug', c.slug,
    'state', st, 'valid_from', c.valid_from, 'valid_until', c.valid_until, 'contact', info->'contact');
end $$;

-- publish the owner's draft to the live website (validated server-side)
create or replace function public.publish_company_profile(p_company uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d jsonb; k text; v text; nm text;
begin
  if not public.is_company_admin(p_company) then
    raise exception 'Not allowed: this plan is inactive or the company is not yours.' using errcode = '42501';
  end if;
  select data into d from public.company_profile_drafts where company_id = p_company;
  if d is null then raise exception 'Nothing to publish yet. Save your changes first.'; end if;

  if coalesce(d->>'whatsapp','') <> '' and (d->>'whatsapp') !~ '^\+?[0-9 ()-]{8,20}$' then
    raise exception 'WhatsApp number looks invalid. Use digits with country code, e.g. +91 95670 64993.'; end if;
  if coalesce(d->>'phone','') <> '' and (d->>'phone') !~ '^\+?[0-9 ()-]{6,20}$' then
    raise exception 'Phone number looks invalid.'; end if;
  if coalesce(d->>'email','') <> '' and (d->>'email') !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Public email looks invalid.'; end if;
  foreach k in array array['logo_url','cover_url','map_url'] loop
    if coalesce(d->>k,'') <> '' and (d->>k) !~ '^https://' then raise exception '% must start with https://', k; end if;
  end loop;
  if jsonb_typeof(d->'social_links') = 'object' then
    for k, v in select * from jsonb_each_text(d->'social_links') loop
      if k not in ('facebook','instagram','youtube','linkedin','website','x') then raise exception 'Unknown social link: %', k; end if;
      if coalesce(v,'') <> '' and v !~ '^https://' then raise exception 'Social link "%" must start with https://', k; end if;
    end loop;
  end if;

  insert into public.company_profiles(company_id) values (p_company) on conflict (company_id) do nothing;
  update public.company_profiles p set
    tagline          = case when d ? 'tagline'          then left(nullif(btrim(d->>'tagline'),''),120)           else p.tagline end,
    description      = case when d ? 'description'      then left(nullif(btrim(d->>'description'),''),3000)      else p.description end,
    phone            = case when d ? 'phone'            then nullif(btrim(d->>'phone'),'')                       else p.phone end,
    whatsapp         = case when d ? 'whatsapp'         then nullif(btrim(d->>'whatsapp'),'')                    else p.whatsapp end,
    email            = case when d ? 'email'            then left(nullif(btrim(d->>'email'),''),160)             else p.email end,
    address          = case when d ? 'address'          then left(nullif(btrim(d->>'address'),''),300)           else p.address end,
    logo_url         = case when d ? 'logo_url'         then nullif(btrim(d->>'logo_url'),'')                    else p.logo_url end,
    cover_url        = case when d ? 'cover_url'        then nullif(btrim(d->>'cover_url'),'')                   else p.cover_url end,
    hero_title       = case when d ? 'hero_title'       then left(nullif(btrim(d->>'hero_title'),''),180)        else p.hero_title end,
    hero_description = case when d ? 'hero_description' then left(nullif(btrim(d->>'hero_description'),''),1000) else p.hero_description end,
    cta_text         = case when d ? 'cta_text'         then left(nullif(btrim(d->>'cta_text'),''),40)           else p.cta_text end,
    map_url          = case when d ? 'map_url'          then nullif(btrim(d->>'map_url'),'')                     else p.map_url end,
    footer_text      = case when d ? 'footer_text'      then left(nullif(btrim(d->>'footer_text'),''),300)       else p.footer_text end,
    why_choose_points= case when d ? 'why_choose_points'then left(nullif(btrim(d->>'why_choose_points'),''),1500) else p.why_choose_points end,
    quality_info     = case when d ? 'quality_info'     then left(nullif(btrim(d->>'quality_info'),''),2000)     else p.quality_info end,
    social_links     = case when jsonb_typeof(d->'social_links') = 'object' then d->'social_links' else p.social_links end,
    updated_at       = now()
  where p.company_id = p_company;

  nm := left(btrim(coalesce(d->>'business_name','')), 120);
  if length(nm) >= 2 then update public.companies set name = nm where id = p_company; end if;
  update public.company_profile_drafts set published_at = now() where company_id = p_company;
end $$;
grant execute on function public.publish_company_profile(uuid) to authenticated;

-- atomic company creation (service role only; called by the Edge Function)
create or replace function public.create_company_tx(
  p_name text, p_slug text, p_owner_id uuid, p_owner_name text, p_owner_email text,
  p_valid_from date, p_valid_until date) returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  insert into public.companies(name, slug, is_active, owner_name, owner_email, valid_from, valid_until)
  values (p_name, p_slug, true, p_owner_name, lower(p_owner_email), p_valid_from, p_valid_until) returning id into cid;
  insert into public.company_profiles(company_id, hero_title) values (cid, p_name);
  insert into public.company_profile_drafts(company_id, data) values (cid, '{}'::jsonb);
  insert into public.company_admins(company_id, user_id, role, is_active) values (cid, p_owner_id, 'owner', true);
  return cid;
end $$;
revoke execute on function public.create_company_tx(text,text,uuid,text,text,date,date) from public, anon, authenticated;
grant execute on function public.create_company_tx(text,text,uuid,text,text,date,date) to service_role;

-- =====================================================================
-- Storage: public read, owner-only write inside their own company folder
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('product-images','product-images',true,5242880,array['image/png','image/jpeg','image/webp']),
  ('company-media','company-media',true,8388608,array['image/png','image/jpeg','image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

do $$ declare r record; begin
  for r in select policyname from pg_policies where schemaname='storage' and tablename='objects'
    and policyname in ('Public can view product images','Company admins can upload product images','Company admins can update product images','Company admins can delete product images',
      'Public can view company media','Company admins can upload company media','Company admins can update company media','Company admins can delete company media',
      'platform_media_read','platform_media_insert','platform_media_update','platform_media_delete')
  loop execute format('drop policy %I on storage.objects', r.policyname); end loop;
end $$;

create policy platform_media_read on storage.objects for select
  using (bucket_id in ('product-images','company-media'));
create policy platform_media_insert on storage.objects for insert to authenticated
  with check (bucket_id in ('product-images','company-media')
    and public.is_company_admin(((storage.foldername(name))[1])::uuid));
create policy platform_media_update on storage.objects for update to authenticated
  using (bucket_id in ('product-images','company-media') and public.is_company_admin(((storage.foldername(name))[1])::uuid))
  with check (bucket_id in ('product-images','company-media') and public.is_company_admin(((storage.foldername(name))[1])::uuid));
create policy platform_media_delete on storage.objects for delete to authenticated
  using (bucket_id in ('product-images','company-media') and public.is_company_admin(((storage.foldername(name))[1])::uuid));
