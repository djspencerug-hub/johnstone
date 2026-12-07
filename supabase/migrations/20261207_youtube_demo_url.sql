-- One Music Store: Add configurable YouTube demo URL column to music_packs
-- Safe, minimal, non-destructive migration preserving all existing packs and orders.

alter table public.music_packs
  add column if not exists youtube_demo_url text not null default '';
