-- =============================================================================
-- Cifrônio — Adiciona coluna opcional vs_config em public.songs
-- Armazena pré-configurações de VS procedural (BPM, estilo, compasso,
-- subdivisão, swing, mixer e tempos por acorde) para carregamento imediato.
-- =============================================================================

alter table public.songs
  add column if not exists vs_config jsonb;

comment on column public.songs.vs_config is
  'Pré-configuração oficial opcional de VS procedural (SongVsPreset) em JSONB.';
