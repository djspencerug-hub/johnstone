-- Safe, idempotent migration for African multi-country payment routing and admin configuration logs.
-- Preserves all existing music_packs, payment_orders, store_settings, and payment_events data.

alter table if exists public.payment_orders
  add column if not exists country_code text,
  add column if not exists payment_method text,
  add column if not exists payment_provider text;

create index if not exists idx_payment_orders_country_code
  on public.payment_orders (country_code);

create table if not exists public.payment_config_logs (
  id uuid primary key default gen_random_uuid(),
  actor_email text not null,
  summary text not null,
  config_snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.payment_config_logs enable row level security;

drop policy if exists "Admins can view payment config logs" on public.payment_config_logs;
create policy "Admins can view payment config logs"
  on public.payment_config_logs
  for select
  to authenticated
  using (public.is_admin());

drop policy if exists "Admins can insert payment config logs" on public.payment_config_logs;
create policy "Admins can insert payment config logs"
  on public.payment_config_logs
  for insert
  to authenticated
  with check (public.is_admin());
