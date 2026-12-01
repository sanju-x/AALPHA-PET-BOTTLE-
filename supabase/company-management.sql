-- Company-level validity and owner account management. Run once in Supabase SQL Editor.
alter table public.companies add column if not exists valid_from date not null default current_date;
alter table public.companies add column if not exists valid_until date;
create index if not exists companies_validity_idx on public.companies(valid_from, valid_until);
