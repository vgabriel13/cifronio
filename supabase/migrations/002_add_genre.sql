-- Migration 002: Add musical genre column and indexes for genre/artist segmentation
alter table public.songs
  add column if not exists genre text not null default 'Outros';

create index if not exists idx_songs_genre_trgm
  on public.songs using gin (genre gin_trgm_ops);

create index if not exists idx_songs_genre_artist
  on public.songs (genre, artist);
