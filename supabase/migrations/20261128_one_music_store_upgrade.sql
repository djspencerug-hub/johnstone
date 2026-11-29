-- One Music Store Security & Schema Upgrade Migration
-- Safe to run on existing project uohlrkrrykqzzudsejmd without losing existing products or orders.

create extension if not exists pgcrypto;

-- 1. Authorized Administrator RBAC Table (server-managed only)
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null,
  role text not null default 'admin' check (role in ('admin')),
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;

-- Authenticated users may only check their OWN row; nobody can self-promote via client APIs.
drop policy if exists "Users can read own admin record" on public.admin_users;
create policy "Users can read own admin record" on public.admin_users
  for select to authenticated
  using (auth.uid() = user_id);

-- Security-definer helper for strict RBAC checks in RLS policies
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_users
    where user_id = auth.uid()
      and role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- 2. Extend music_packs cleanly
alter table public.music_packs add column if not exists slug text;
alter table public.music_packs add column if not exists track_count integer;
alter table public.music_packs add column if not exists ordering_enabled boolean not null default true;
alter table public.music_packs add column if not exists download_path text;
alter table public.music_packs add column if not exists delivery_instructions text;
alter table public.music_packs add column if not exists order_link text not null default '';
alter table public.music_packs add column if not exists audio_url text not null default '';

create index if not exists idx_music_packs_published_category
  on public.music_packs (published, category, sort_order);

-- Replace permissive "authenticated = true" pack policies with strict is_admin() RBAC
alter table public.music_packs enable row level security;

grant usage on schema public to anon, authenticated;
grant select on public.music_packs to anon, authenticated;
grant select on public.store_settings to anon, authenticated;

drop policy if exists "Public can read published music packs" on public.music_packs;
create policy "Public can read published music packs" on public.music_packs
  for select to anon, authenticated
  using (published = true);

drop policy if exists "Authenticated admins can read all packs" on public.music_packs;
create policy "Authenticated admins can read all packs" on public.music_packs
  for select to authenticated
  using (public.is_admin());

drop policy if exists "Authenticated admins can insert packs" on public.music_packs;
create policy "Authenticated admins can insert packs" on public.music_packs
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists "Authenticated admins can update packs" on public.music_packs;
create policy "Authenticated admins can update packs" on public.music_packs
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Authenticated admins can delete packs" on public.music_packs;
create policy "Authenticated admins can delete packs" on public.music_packs
  for delete to authenticated
  using (public.is_admin());

-- Tighten store_settings policies to strict is_admin() RBAC
alter table public.store_settings enable row level security;

drop policy if exists "Public can read public store settings" on public.store_settings;
create policy "Public can read public store settings" on public.store_settings
  for select to anon, authenticated
  using (key in ('whatsapp','accent','preview_link','preview_enabled'));

drop policy if exists "Authenticated admins can read all settings" on public.store_settings;
create policy "Authenticated admins can read all settings" on public.store_settings
  for select to authenticated
  using (public.is_admin());

drop policy if exists "Authenticated admins can insert settings" on public.store_settings;
create policy "Authenticated admins can insert settings" on public.store_settings
  for insert to authenticated
  with check (public.is_admin());

drop policy if exists "Authenticated admins can update settings" on public.store_settings;
create policy "Authenticated admins can update settings" on public.store_settings
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Authenticated admins can delete settings" on public.store_settings;
create policy "Authenticated admins can delete settings" on public.store_settings
  for delete to authenticated
  using (public.is_admin());

-- 3. Extend payment_orders safely
create table if not exists public.payment_orders (
  id uuid primary key default gen_random_uuid(),
  order_reference text unique,
  pack_id uuid references public.music_packs(id) on delete set null,
  product_name text,
  customer_name text,
  customer_email text,
  customer_phone text,
  amount numeric not null default 0,
  currency text not null default 'UGX',
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'cancelled')),
  jjuma_transaction_id text,
  delivery_status text not null default 'pending',
  delivery_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.payment_orders add column if not exists order_reference text;
alter table public.payment_orders add column if not exists delivery_status text not null default 'pending';
alter table public.payment_orders add column if not exists delivery_error text;
alter table public.payment_orders add column if not exists updated_at timestamptz not null default now();

create unique index if not exists idx_payment_orders_jjuma_tx
  on public.payment_orders (jjuma_transaction_id)
  where jjuma_transaction_id is not null and jjuma_transaction_id <> '';

-- 4. Idempotent payment_events audit table
create table if not exists public.payment_events (
  id uuid primary key default gen_random_uuid(),
  delivery_id text,
  order_id uuid references public.payment_orders(id) on delete set null,
  jjuma_transaction_id text,
  event_type text not null,
  processing_status text not null,
  diagnostic_info text,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_payment_events_idempotent_delivery
  on public.payment_events (delivery_id)
  where delivery_id is not null;

-- 5. Harden RLS on payment_orders and payment_events (only admins can read; only service_role mutates)
alter table public.payment_orders enable row level security;
alter table public.payment_events enable row level security;

drop policy if exists "Public can read orders" on public.payment_orders;
drop policy if exists "Authenticated admins can read payment orders" on public.payment_orders;
create policy "Authenticated admins can read payment orders" on public.payment_orders
  for select to authenticated
  using (public.is_admin());

drop policy if exists "Authenticated admins can read payment events" on public.payment_events;
create policy "Authenticated admins can read payment events" on public.payment_events
  for select to authenticated
  using (public.is_admin());

-- 6. Storage buckets & strict admin-only upload/delete policies
insert into storage.buckets (id, name, public, file_size_limit)
values ('private-downloads', 'private-downloads', false, 524288000)
on conflict (id) do update set public = false, file_size_limit = 524288000;

drop policy if exists "Authenticated admins manage private downloads" on storage.objects;
create policy "Authenticated admins manage private downloads" on storage.objects
  for all to authenticated
  using (bucket_id = 'private-downloads' and public.is_admin())
  with check (bucket_id = 'private-downloads' and public.is_admin());

drop policy if exists "Authenticated admins upload store assets" on storage.objects;
create policy "Authenticated admins upload store assets" on storage.objects
  for insert to authenticated
  with check (bucket_id in ('store-assets', 'oms-assets') and public.is_admin());

drop policy if exists "Authenticated admins update store assets" on storage.objects;
create policy "Authenticated admins update store assets" on storage.objects
  for update to authenticated
  using (bucket_id in ('store-assets', 'oms-assets') and public.is_admin())
  with check (bucket_id in ('store-assets', 'oms-assets') and public.is_admin());

drop policy if exists "Authenticated admins delete store assets" on storage.objects;
create policy "Authenticated admins delete store assets" on storage.objects
  for delete to authenticated
  using (bucket_id in ('store-assets', 'oms-assets') and public.is_admin());

-- Seed your authorized admin user automatically if present in auth.users
insert into public.admin_users (user_id, email, role)
select id, email, 'admin'
from auth.users
where lower(email) = 'djspencerug@gmail.com'
on conflict (user_id) do nothing;
