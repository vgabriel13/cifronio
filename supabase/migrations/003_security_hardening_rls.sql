-- =============================================================================
-- Migration 003: Blindagem RLS (Governança de Escrita Segura)
-- ATENÇÃO: Só execute esta migration no Supabase APÓS configurar
-- SUPABASE_SECRET_KEY e CIFRONIO_ADMIN_SECRET nas variáveis de ambiente da Vercel!
--
-- Efeito:
-- 1. Visitantes (role `anon` / publishable key) passam a ter APENAS leitura (SELECT).
-- 2. Ninguém na internet consegue apagar, alterar ou injetar dados direto pela API do Supabase.
-- 3. Toda escrita passa exclusivamente pelo backend Next.js autenticado usando SUPABASE_SECRET_KEY.
-- =============================================================================

-- Revogar privilégios de escrita da role pública anon
revoke insert, update, delete on table public.songs from anon;
revoke insert, update, delete on table public.playlists from anon;
revoke insert, update, delete on table public.playlist_songs from anon;

grant select on table public.songs, public.playlists, public.playlist_songs to anon;

-- Remover políticas abertas de escrita da V1
drop policy if exists "V1 open insert songs" on public.songs;
drop policy if exists "V1 open update songs" on public.songs;
drop policy if exists "V1 open delete songs" on public.songs;

drop policy if exists "V1 open insert playlists" on public.playlists;
drop policy if exists "V1 open update playlists" on public.playlists;
drop policy if exists "V1 open delete playlists" on public.playlists;

drop policy if exists "V1 open insert playlist_songs" on public.playlist_songs;
drop policy if exists "V1 open update playlist_songs" on public.playlist_songs;
drop policy if exists "V1 open delete playlist_songs" on public.playlist_songs;

-- Garantir leitura pública preservada (catálogo e repertórios acessíveis sem login)
drop policy if exists "V1 open read songs" on public.songs;
create policy "Public read songs"
  on public.songs for select using (true);

drop policy if exists "V1 open read playlists" on public.playlists;
create policy "Public read playlists"
  on public.playlists for select using (true);

drop policy if exists "V1 open read playlist_songs" on public.playlist_songs;
create policy "Public read playlist_songs"
  on public.playlist_songs for select using (true);
