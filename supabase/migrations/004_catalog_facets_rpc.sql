-- =============================================================================
-- Migration 004: RPC agregada para facetas do catálogo (gêneros e artistas)
-- Execute no SQL Editor do Supabase para substituir a leitura paginada de todas
-- as linhas por uma única consulta agregada (GROUP BY genre, artist).
-- =============================================================================

create or replace function public.get_catalog_facets()
returns table (
  genre text,
  artist text,
  song_count bigint
)
language sql
stable
security invoker
set search_path = public
as $$
  select
    coalesce(nullif(trim(genre), ''), 'Outros') as genre,
    coalesce(nullif(trim(artist), ''), 'Artista Desconhecido') as artist,
    count(*)::bigint as song_count
  from public.songs
  group by 1, 2;
$$;

grant execute on function public.get_catalog_facets() to anon, authenticated;
