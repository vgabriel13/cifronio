-- =============================================================================
-- Migration 005: Polimento de Segurança RLS (Defesa em Profundidade)
-- Complementa a Migration 003 revogando também privilégios de escrita da role
-- `authenticated`, garantindo que apenas o backend Next.js com SUPABASE_SECRET_KEY
-- realize mutações nas tabelas públicas.
-- =============================================================================

revoke insert, update, delete on table public.songs from authenticated;
revoke insert, update, delete on table public.playlists from authenticated;
revoke insert, update, delete on table public.playlist_songs from authenticated;

grant select on table public.songs, public.playlists, public.playlist_songs to anon, authenticated;

-- Mover extensão pg_trgm do schema public para extensions (zera warning do Security Advisor)
alter extension pg_trgm set schema extensions;
