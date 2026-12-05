-- =============================================================================
-- Cifrônio V1 — Schema PostgreSQL (Supabase Free Tier)
-- Execute este script completo no SQL Editor do seu projeto Supabase.
-- =============================================================================

-- 1. Extensões para busca acelerada por trigramas e geração de UUID
create extension if not exists pg_trgm;
create extension if not exists pgcrypto;

-- 2. Tabela principal de cifras (armazenadas sempre no tom original)
create table if not exists public.songs (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  title text not null,
  artist text not null,
  genre text not null default 'Outros',
  original_key text not null default 'C',
  capo integer not null default 0 check (capo >= 0 and capo <= 12),
  source_url text,
  content_blocks jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

-- 3. Tabela de repertórios (playlists)
create table if not exists public.playlists (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  created_at timestamptz not null default now()
);

-- 4. Tabela associativa de músicas no repertório (tom individual + ordem)
create table if not exists public.playlist_songs (
  id uuid primary key default gen_random_uuid(),
  playlist_id uuid not null references public.playlists(id) on delete cascade,
  song_id uuid not null references public.songs(id) on delete cascade,
  transpose_semitones integer not null default 0 check (transpose_semitones >= -11 and transpose_semitones <= 11),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (playlist_id, song_id)
);

-- 5. Índices otimizados para busca e segmentação por título, artista, gênero ou tom
create index if not exists idx_songs_title_trgm
  on public.songs using gin (title gin_trgm_ops);

create index if not exists idx_songs_artist_trgm
  on public.songs using gin (artist gin_trgm_ops);

create index if not exists idx_songs_genre_trgm
  on public.songs using gin (genre gin_trgm_ops);

create index if not exists idx_songs_genre_artist
  on public.songs (genre, artist);

create index if not exists idx_songs_original_key
  on public.songs (original_key);

create index if not exists idx_songs_created_at
  on public.songs (created_at desc);

create index if not exists idx_playlist_songs_playlist_position
  on public.playlist_songs (playlist_id, position asc);

-- 6. Grants explícitos para a Data API do Supabase
grant usage on schema public to anon, authenticated;
grant all on table public.songs, public.playlists, public.playlist_songs to anon, authenticated;

-- 7. Row Level Security (RLS) — Políticas abertas para uso pessoal/aberto na V1
alter table public.songs enable row level security;
alter table public.playlists enable row level security;
alter table public.playlist_songs enable row level security;

-- Songs
drop policy if exists "V1 open read songs" on public.songs;
create policy "V1 open read songs"
  on public.songs for select using (true);

drop policy if exists "V1 open insert songs" on public.songs;
create policy "V1 open insert songs"
  on public.songs for insert with check (true);

drop policy if exists "V1 open update songs" on public.songs;
create policy "V1 open update songs"
  on public.songs for update using (true) with check (true);

drop policy if exists "V1 open delete songs" on public.songs;
create policy "V1 open delete songs"
  on public.songs for delete using (true);

-- Playlists
drop policy if exists "V1 open read playlists" on public.playlists;
create policy "V1 open read playlists"
  on public.playlists for select using (true);

drop policy if exists "V1 open insert playlists" on public.playlists;
create policy "V1 open insert playlists"
  on public.playlists for insert with check (true);

drop policy if exists "V1 open update playlists" on public.playlists;
create policy "V1 open update playlists"
  on public.playlists for update using (true) with check (true);

drop policy if exists "V1 open delete playlists" on public.playlists;
create policy "V1 open delete playlists"
  on public.playlists for delete using (true);

-- Playlist Songs
drop policy if exists "V1 open read playlist_songs" on public.playlist_songs;
create policy "V1 open read playlist_songs"
  on public.playlist_songs for select using (true);

drop policy if exists "V1 open insert playlist_songs" on public.playlist_songs;
create policy "V1 open insert playlist_songs"
  on public.playlist_songs for insert with check (true);

drop policy if exists "V1 open update playlist_songs" on public.playlist_songs;
create policy "V1 open update playlist_songs"
  on public.playlist_songs for update using (true) with check (true);

drop policy if exists "V1 open delete playlist_songs" on public.playlist_songs;
create policy "V1 open delete playlist_songs"
  on public.playlist_songs for delete using (true);
