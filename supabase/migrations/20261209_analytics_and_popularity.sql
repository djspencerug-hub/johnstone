-- First-Party Website Analytics, Download-Click Tracking & Automatic Popularity Ranking
-- Safe, idempotent migration for project uohlrkrrykqzzudsejmd (handles pre-existing partial tables)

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

-- 1. Anonymous visitor sessions table (privacy-safe: no raw IP addresses, emails, or tokens)
create table if not exists public.analytics_sessions (
  session_id text primary key,
  visitor_id text not null default '',
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  landing_path text not null default '/',
  referrer text not null default '',
  utm_source text not null default '',
  device_type text not null default 'desktop' check (device_type in ('desktop', 'mobile', 'tablet', 'unknown')),
  country_code text not null default '',
  is_returning boolean not null default false,
  page_views integer not null default 0,
  event_count integer not null default 0
);

alter table public.analytics_sessions add column if not exists visitor_id text not null default '';
alter table public.analytics_sessions add column if not exists first_seen_at timestamptz not null default now();
alter table public.analytics_sessions add column if not exists last_seen_at timestamptz not null default now();
alter table public.analytics_sessions add column if not exists landing_path text not null default '/';
alter table public.analytics_sessions add column if not exists referrer text not null default '';
alter table public.analytics_sessions add column if not exists utm_source text not null default '';
alter table public.analytics_sessions add column if not exists device_type text not null default 'desktop';
alter table public.analytics_sessions add column if not exists country_code text not null default '';
alter table public.analytics_sessions add column if not exists is_returning boolean not null default false;
alter table public.analytics_sessions add column if not exists page_views integer not null default 0;
alter table public.analytics_sessions add column if not exists event_count integer not null default 0;

create index if not exists idx_analytics_sessions_last_seen
  on public.analytics_sessions (last_seen_at desc);

create index if not exists idx_analytics_sessions_visitor
  on public.analytics_sessions (visitor_id);

create index if not exists idx_analytics_sessions_country_device
  on public.analytics_sessions (country_code, device_type);

-- 2. First-party website activity & conversion events table
create table if not exists public.analytics_events (
  id uuid primary key default gen_random_uuid(),
  event_id text unique,
  session_id text not null default '',
  visitor_id text not null default '',
  event_type text not null default 'page_view' check (
    event_type in (
      'page_view',
      'product_impression',
      'product_view',
      'product_click',
      'search',
      'audio_preview',
      'buy_now_click',
      'checkout_start',
      'payment_confirmed',
      'download_click',
      'copy_link_click',
      'bundle_folder_click'
    )
  ),
  item_type text check (item_type in ('product', 'mega_bundle')),
  item_id text,
  item_name text,
  link_id text,
  link_name text,
  category text,
  page_path text not null default '/',
  search_query text,
  results_count integer,
  referrer text not null default '',
  device_type text not null default 'desktop' check (device_type in ('desktop', 'mobile', 'tablet', 'unknown')),
  country_code text not null default '',
  amount numeric,
  currency text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.analytics_events add column if not exists event_id text;
alter table public.analytics_events add column if not exists session_id text not null default '';
alter table public.analytics_events add column if not exists visitor_id text not null default '';
alter table public.analytics_events add column if not exists event_type text not null default 'page_view';
alter table public.analytics_events add column if not exists item_type text;
alter table public.analytics_events add column if not exists item_id text;
alter table public.analytics_events add column if not exists item_name text;
alter table public.analytics_events add column if not exists link_id text;
alter table public.analytics_events add column if not exists link_name text;
alter table public.analytics_events add column if not exists category text;
alter table public.analytics_events add column if not exists page_path text not null default '/';
alter table public.analytics_events add column if not exists search_query text;
alter table public.analytics_events add column if not exists results_count integer;
alter table public.analytics_events add column if not exists referrer text not null default '';
alter table public.analytics_events add column if not exists device_type text not null default 'desktop';
alter table public.analytics_events add column if not exists country_code text not null default '';
alter table public.analytics_events add column if not exists amount numeric;
alter table public.analytics_events add column if not exists currency text;
alter table public.analytics_events add column if not exists metadata jsonb not null default '{}'::jsonb;
alter table public.analytics_events add column if not exists created_at timestamptz not null default now();

create index if not exists idx_analytics_events_created_at
  on public.analytics_events (created_at desc);

create index if not exists idx_analytics_events_type_created
  on public.analytics_events (event_type, created_at desc);

create index if not exists idx_analytics_events_item_created
  on public.analytics_events (item_type, item_id, created_at desc);

create index if not exists idx_analytics_events_session_created
  on public.analytics_events (session_id, created_at asc);

-- 3. Historical + New Download-Click Popularity Counters on music_packs
alter table public.music_packs add column if not exists historical_download_clicks integer not null default 0;
alter table public.music_packs add column if not exists new_download_clicks integer not null default 0;
alter table public.music_packs add column if not exists download_clicks_total integer not null default 0;
alter table public.music_packs add column if not exists copy_link_clicks_total integer not null default 0;

update public.music_packs
set download_clicks_total = greatest(
  coalesce(download_clicks_total, 0),
  coalesce(historical_download_clicks, 0) + coalesce(new_download_clicks, 0)
);

create index if not exists idx_music_packs_popularity
  on public.music_packs (published, download_clicks_total desc, sort_order asc, created_at desc);

-- 4. Guarded popularity & per-folder counters on mega_bundles / mega_bundle_links (when present)
do $$
begin
  if to_regclass('public.mega_bundles') is not null then
    alter table public.mega_bundles add column if not exists historical_download_clicks integer not null default 0;
    alter table public.mega_bundles add column if not exists new_download_clicks integer not null default 0;
    alter table public.mega_bundles add column if not exists download_clicks_total integer not null default 0;
    alter table public.mega_bundles add column if not exists copy_link_clicks_total integer not null default 0;

    update public.mega_bundles
    set download_clicks_total = greatest(
      coalesce(download_clicks_total, 0),
      coalesce(historical_download_clicks, 0) + coalesce(new_download_clicks, 0)
    );

    create index if not exists idx_mega_bundles_popularity
      on public.mega_bundles (is_active, show_on_storefront, download_clicks_total desc, sort_order asc, created_at desc);
  end if;

  if to_regclass('public.mega_bundle_links') is not null then
    alter table public.mega_bundle_links add column if not exists download_clicks integer not null default 0;
    alter table public.mega_bundle_links add column if not exists copy_link_clicks integer not null default 0;
  end if;
end $$;

-- 5. Strict Admin-Only RLS on Analytics Tables (service_role ingests server-side)
alter table public.analytics_sessions enable row level security;
alter table public.analytics_events enable row level security;

revoke all on public.analytics_sessions from anon;
revoke all on public.analytics_events from anon;
grant select on public.analytics_sessions to authenticated;
grant select on public.analytics_events to authenticated;

drop policy if exists "Authenticated admins can read analytics sessions" on public.analytics_sessions;
create policy "Authenticated admins can read analytics sessions" on public.analytics_sessions
  for select to authenticated
  using (public.is_admin());

drop policy if exists "Authenticated admins can read analytics events" on public.analytics_events;
create policy "Authenticated admins can read analytics events" on public.analytics_events
  for select to authenticated
  using (public.is_admin());

-- 6. Allow public storefront to read default_sort_mode from store_settings
drop policy if exists "Public can read public store settings" on public.store_settings;
create policy "Public can read public store settings" on public.store_settings
  for select to anon, authenticated
  using (key in ('whatsapp', 'accent', 'preview_link', 'preview_enabled', 'default_sort_mode'));

insert into public.store_settings (key, value)
values ('default_sort_mode', 'most_popular')
on conflict (key) do nothing;

notify pgrst, 'reload schema';
