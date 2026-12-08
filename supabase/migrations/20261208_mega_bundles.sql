-- Custom Mega Bundle System & Named Multi-Link Delivery Migration
-- Safe & idempotent migration for project uohlrkrrykqzzudsejmd (handles pre-existing partial tables)

create extension if not exists pgcrypto;

-- 0. Ensure Admin RBAC table & helper function exist safely
create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null,
  role text not null default 'admin' check (role in ('admin')),
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;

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

-- 1. Custom Mega Bundles catalog table
create table if not exists public.mega_bundles (
  id uuid primary key default gen_random_uuid(),
  name text not null default '',
  description text not null default '',
  price_ugx integer not null default 0,
  cover_url text not null default '',
  link_count integer not null default 0,
  is_active boolean not null default true,
  show_on_storefront boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Ensure every column exists even if public.mega_bundles existed before this migration
alter table public.mega_bundles add column if not exists name text not null default '';
alter table public.mega_bundles add column if not exists description text not null default '';
alter table public.mega_bundles add column if not exists price_ugx integer not null default 0;
alter table public.mega_bundles add column if not exists cover_url text not null default '';
alter table public.mega_bundles add column if not exists link_count integer not null default 0;
alter table public.mega_bundles add column if not exists is_active boolean not null default true;
alter table public.mega_bundles add column if not exists show_on_storefront boolean not null default true;
alter table public.mega_bundles add column if not exists sort_order integer not null default 0;
alter table public.mega_bundles add column if not exists created_at timestamptz not null default now();
alter table public.mega_bundles add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_mega_bundles_storefront
  on public.mega_bundles (is_active, show_on_storefront, sort_order, created_at desc);

-- 2. Private Google Drive folder/file links belonging to each Mega Bundle
create table if not exists public.mega_bundle_links (
  id uuid primary key default gen_random_uuid(),
  bundle_id uuid not null references public.mega_bundles(id) on delete cascade,
  link_name text not null default '',
  drive_url text not null default '',
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.mega_bundle_links add column if not exists bundle_id uuid references public.mega_bundles(id) on delete cascade;
alter table public.mega_bundle_links add column if not exists link_name text not null default '';
alter table public.mega_bundle_links add column if not exists drive_url text not null default '';
alter table public.mega_bundle_links add column if not exists sort_order integer not null default 0;
alter table public.mega_bundle_links add column if not exists created_at timestamptz not null default now();
alter table public.mega_bundle_links add column if not exists updated_at timestamptz not null default now();

create index if not exists idx_mega_bundle_links_bundle_sort
  on public.mega_bundle_links (bundle_id, sort_order asc, created_at asc);

-- Keep mega_bundles.link_count synchronized automatically
create or replace function public.sync_mega_bundle_link_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  target_bundle_id uuid;
begin
  target_bundle_id := coalesce(new.bundle_id, old.bundle_id);
  if target_bundle_id is not null then
    update public.mega_bundles
    set link_count = (
      select count(*)::integer
      from public.mega_bundle_links
      where bundle_id = target_bundle_id
    ),
    updated_at = now()
    where id = target_bundle_id;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_sync_mega_bundle_link_count on public.mega_bundle_links;
create trigger trg_sync_mega_bundle_link_count
  after insert or update or delete on public.mega_bundle_links
  for each row execute function public.sync_mega_bundle_link_count();

-- 3. Verified Post-Payment Purchase Entitlements (idempotent per paid order)
create table if not exists public.purchase_entitlements (
  id uuid primary key default gen_random_uuid(),
  order_id uuid unique not null references public.payment_orders(id) on delete cascade,
  item_type text not null default 'product' check (item_type in ('product', 'mega_bundle')),
  pack_id uuid references public.music_packs(id) on delete set null,
  bundle_id uuid references public.mega_bundles(id) on delete set null,
  customer_email text not null default '',
  granted_at timestamptz not null default now()
);

alter table public.purchase_entitlements add column if not exists order_id uuid references public.payment_orders(id) on delete cascade;
alter table public.purchase_entitlements add column if not exists item_type text not null default 'product';
alter table public.purchase_entitlements add column if not exists pack_id uuid references public.music_packs(id) on delete set null;
alter table public.purchase_entitlements add column if not exists bundle_id uuid references public.mega_bundles(id) on delete set null;
alter table public.purchase_entitlements add column if not exists customer_email text not null default '';
alter table public.purchase_entitlements add column if not exists granted_at timestamptz not null default now();

create index if not exists idx_purchase_entitlements_bundle
  on public.purchase_entitlements (bundle_id);

-- 4. Extend payment_orders safely for bundle & named product orders
alter table public.payment_orders add column if not exists product_name text;
alter table public.payment_orders add column if not exists pack_name text;
alter table public.payment_orders add column if not exists bundle_id uuid references public.mega_bundles(id) on delete set null;
alter table public.payment_orders add column if not exists item_type text not null default 'product';

do $$
begin
  alter table public.payment_orders alter column pack_id drop not null;
exception
  when others then null;
end $$;

create index if not exists idx_payment_orders_bundle_id
  on public.payment_orders (bundle_id);

-- 5. Support optional multi-link named Google Drive delivery on individual music_packs
alter table public.music_packs add column if not exists delivery_links jsonb not null default '[]'::jsonb;

-- 6. Strict RLS & Privileges
alter table public.mega_bundles enable row level security;
alter table public.mega_bundle_links enable row level security;
alter table public.purchase_entitlements enable row level security;

grant usage on schema public to anon, authenticated;
grant select on public.mega_bundles to anon, authenticated;
grant insert, update, delete on public.mega_bundles to authenticated;

revoke all on public.mega_bundle_links from anon;
grant select, insert, update, delete on public.mega_bundle_links to authenticated;

revoke all on public.purchase_entitlements from anon;
grant select on public.purchase_entitlements to authenticated;

-- Storefront can only read active, storefront-visible bundles (no Google Drive links live in this table)
drop policy if exists "Public can read visible active mega bundles" on public.mega_bundles;
create policy "Public can read visible active mega bundles" on public.mega_bundles
  for select to anon, authenticated
  using (is_active = true and show_on_storefront = true);

drop policy if exists "Authenticated admins manage mega bundles" on public.mega_bundles;
create policy "Authenticated admins manage mega bundles" on public.mega_bundles
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Only admins (and service_role backend after verified payment) can access mega_bundle_links
drop policy if exists "Authenticated admins manage mega bundle links" on public.mega_bundle_links;
create policy "Authenticated admins manage mega bundle links" on public.mega_bundle_links
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "Authenticated admins read purchase entitlements" on public.purchase_entitlements;
create policy "Authenticated admins read purchase entitlements" on public.purchase_entitlements
  for select to authenticated
  using (public.is_admin());

notify pgrst, 'reload schema';
