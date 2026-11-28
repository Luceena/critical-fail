-- ============================================================================
-- TableTop VTT · D&D 5.5e (2024) — Script Inicial Supabase PostgreSQL
-- ============================================================================
-- Execute este script no SQL Editor do painel do Supabase (Free Tier).
-- Ele cria as tabelas equivalentes a `src/db/schema.ts` e o bucket `vtt-media`
-- para mapas, handouts e tokens comprimidos em WebP no cliente.

create extension if not exists "pgcrypto";

-- 1. Campanhas / Salas
create table if not exists public.campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  invite_code text not null unique,
  default_unit text not null default 'ft' check (default_unit in ('ft', 'm')),
  active_scene_id uuid,
  created_at timestamptz not null default now()
);

-- 2. Membros da Campanha
create table if not exists public.campaign_members (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  display_name text not null,
  role text not null default 'player' check (role in ('gm', 'player')),
  color text not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_campaign_members_campaign_id
  on public.campaign_members(campaign_id);

-- 3. Fichas de Personagens (D&D 5.5e JSONB)
create table if not exists public.characters (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  owner_member_id uuid references public.campaign_members(id) on delete set null,
  name text not null,
  sheet_data jsonb not null,
  updated_at timestamptz not null default now()
);

create index if not exists idx_characters_campaign_id
  on public.characters(campaign_id);

-- 4. Cenas Táticas, Grade, Fog of War e Tokens
create table if not exists public.scenes (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  name text not null,
  map_image_url text,
  grid_size_px integer not null default 52,
  grid_offset_x integer not null default 0,
  grid_offset_y integer not null default 0,
  fog_state jsonb not null default '{"enabled": false, "revealedCells": []}'::jsonb,
  tokens_state jsonb not null default '{"tokens": []}'::jsonb
);

create index if not exists idx_scenes_campaign_id
  on public.scenes(campaign_id);

-- 5. Histórico de Chat & Rolagens
create table if not exists public.roll_logs (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  author_name text not null,
  author_role text not null check (author_role in ('gm', 'player')),
  visibility text not null default 'public' check (visibility in ('public', 'gm_only', 'blind')),
  kind text not null check (kind in ('chat', 'roll')),
  payload jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_roll_logs_campaign_created
  on public.roll_logs(campaign_id, created_at desc);

-- ============================================================================
-- Bucket Público `vtt-media` (Mapas, Tokens e Handouts em WebP)
-- ============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'vtt-media',
  'vtt-media',
  true,
  5242880, -- 5 MB por arquivo WebP
  array['image/webp']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Políticas de leitura pública e upload de mídia WebP para salas de mesa
do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'vtt_media_public_read'
  ) then
    create policy "vtt_media_public_read"
      on storage.objects for select
      using (bucket_id = 'vtt-media');
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and policyname = 'vtt_media_anon_insert'
  ) then
    create policy "vtt_media_anon_insert"
      on storage.objects for insert
      with check (bucket_id = 'vtt-media');
  end if;
end $$;
