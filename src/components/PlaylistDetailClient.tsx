"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Plus,
  Trash2,
  Play,
  Search,
  X,
  Check,
  Music2,
  ListMusic,
  Radio,
} from "lucide-react";
import type { PlaylistWithSongs, SongSummary } from "@/lib/types";
import { useLiveSession } from "@/components/session/LiveSessionProvider";
import {
  formatSemitoneDelta,
  inferAccidentalPreference,
  transposeKey,
} from "@/lib/music/transpose";
import {
  addSongToLocalPlaylist,
  getLocalPlaylistById,
  removeSongFromLocalPlaylist,
  reorderLocalPlaylistSongs,
  subscribeLocalStore,
  updateLocalPlaylistSongTranspose,
} from "@/lib/storage/localUserStore";

interface PlaylistDetailClientProps {
  playlistId: string;
  initialPlaylist: PlaylistWithSongs | null;
  allSongs: SongSummary[];
}

export function PlaylistDetailClient({
  playlistId,
  initialPlaylist,
  allSongs,
}: PlaylistDetailClientProps) {
  const [playlist, setPlaylist] = useState<PlaylistWithSongs | null>(
    initialPlaylist
  );
  const [hydrated, setHydrated] = useState(Boolean(initialPlaylist));
  const [showPicker, setShowPicker] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerResults, setPickerResults] = useState<SongSummary[] | null>(null);
  const {
    session: liveSession,
    importPlaylistToQueue,
    suggestSong,
    openQueueDrawer,
  } = useLiveSession();

  useEffect(() => {
    const sync = () => {
      const local = getLocalPlaylistById(playlistId);
      if (local) {
        setPlaylist(local);
      } else if (initialPlaylist) {
        setPlaylist(initialPlaylist);
      } else {
        setPlaylist(null);
      }
      setHydrated(true);
    };
    sync();
    return subscribeLocalStore(sync);
  }, [playlistId, initialPlaylist]);

  const items = useMemo(() => playlist?.songs ?? [], [playlist]);

  const songIdsInPlaylist = useMemo(
    () => new Set(items.map((it) => it.song_id)),
    [items]
  );

  // If the catalog exceeds the initial 200-song batch, search dynamically via lightweight API
  useEffect(() => {
    if (!showPicker || allSongs.length < 200) {
      setPickerResults(null);
      return;
    }
    const q = pickerQuery.trim();
    if (!q) {
      setPickerResults(null);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/songs?q=${encodeURIComponent(q)}&limit=60&offset=0`,
          { signal: controller.signal }
        );
        if (!res.ok) return;
        const data = await res.json();
        setPickerResults((data.songs ?? []) as SongSummary[]);
      } catch {
        // Ignore abort
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [showPicker, pickerQuery, allSongs.length]);

  const availableSongs = useMemo(() => {
    if (pickerResults) return pickerResults;
    const q = pickerQuery.trim().toLowerCase();
    return allSongs.filter((s) => {
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.artist.toLowerCase().includes(q) ||
        (s.genre ?? "").toLowerCase().includes(q) ||
        s.original_key.toLowerCase().startsWith(q)
      );
    });
  }, [allSongs, pickerQuery, pickerResults]);

  const handleMove = (index: number, direction: -1 | 1) => {
    if (!playlist) return;
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= items.length) return;

    const next = [...items];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    const orderedIds = next.map((it) => it.song_id);

    const updated = reorderLocalPlaylistSongs(playlist.id, orderedIds, playlist);
    if (updated) setPlaylist(updated);
  };

  const handleAdjustSemitones = (songId: string, delta: number) => {
    if (!playlist) return;
    const current = items.find((it) => it.song_id === songId);
    if (!current) return;

    let nextSemi = current.transpose_semitones + delta;
    if (nextSemi > 11) nextSemi = -11;
    if (nextSemi < -11) nextSemi = 11;

    const updated = updateLocalPlaylistSongTranspose(
      playlist.id,
      songId,
      nextSemi,
      playlist
    );
    if (updated) setPlaylist(updated);
  };

  const handleRemove = (songId: string) => {
    if (!playlist) return;
    const updated = removeSongFromLocalPlaylist(playlist.id, songId, playlist);
    if (updated) setPlaylist(updated);
  };

  const handleAddSong = (song: SongSummary) => {
    if (!playlist || songIdsInPlaylist.has(song.id)) return;
    const updated = addSongToLocalPlaylist(playlist.id, song, 0, playlist);
    if (updated) setPlaylist(updated);
  };

  if (!hydrated) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 text-center text-sm text-zinc-500">
        Carregando repertório...
      </div>
    );
  }

  if (!playlist) {
    return (
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-12 text-center">
        <ListMusic className="mx-auto h-10 w-10 text-zinc-400" />
        <h1 className="text-xl font-bold">Repertório não encontrado</h1>
        <p className="text-sm text-zinc-500 dark:text-zinc-400">
          Os repertórios ficam salvos localmente neste navegador/dispositivo.
        </p>
        <Link
          href="/repertorios"
          className="inline-flex h-11 items-center gap-2 rounded-xl bg-orange-600 px-5 text-sm font-bold text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Voltar para Repertórios
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5 px-4 pt-4 pb-28">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2">
          <Link
            href="/repertorios"
            aria-label="Voltar para repertórios"
            className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
          >
            <ArrowLeft className="h-5 w-5" />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-xl font-bold sm:text-2xl">
              {playlist.name}
            </h1>
            {playlist.description && (
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {playlist.description}
              </p>
            )}
            <p className="mt-1 text-xs font-medium text-zinc-500">
              {items.length} {items.length === 1 ? "música" : "músicas"} na fila
            </p>
          </div>
        </div>
      </div>

      {/* Primary Action Buttons */}
      <div className="grid grid-cols-2 gap-2.5">
        {items.length > 0 ? (
          <Link
            href={`/cifra/${items[0].song.slug}?playlist=${encodeURIComponent(playlist.id)}`}
            className="flex h-12 items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 text-sm font-bold text-white shadow-xs transition hover:bg-orange-500 active:scale-[0.99]"
          >
            <Play className="h-4 w-4 fill-current" />
            Tocar Repertório
          </Link>
        ) : (
          <div className="flex h-12 items-center justify-center rounded-xl bg-zinc-200/70 px-4 text-xs font-semibold text-zinc-500 dark:bg-zinc-900">
            Lista vazia
          </div>
        )}

        <button
          type="button"
          onClick={() => setShowPicker(true)}
          className="flex h-12 items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-white px-4 text-sm font-bold text-zinc-800 transition hover:border-orange-500/50 active:scale-[0.99] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
        >
          <Plus className="h-4 w-4 text-orange-500" />
          Adicionar Cifra
        </button>
      </div>

      {liveSession && items.length > 0 && (
        <button
          type="button"
          onClick={() => {
            if (playlist) {
              importPlaylistToQueue(playlist);
              openQueueDrawer();
            }
          }}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/12 px-4 text-xs font-bold text-emerald-800 transition hover:bg-emerald-500/20 active:scale-[0.99] dark:text-emerald-300"
        >
          <Radio className="h-4 w-4 text-emerald-500" />
          Enviar sequência inteira para a Sessão ao Vivo
        </button>
      )}

      {/* Ordered Queue */}
      <div className="space-y-3">
        {items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-300 bg-white/60 p-8 text-center dark:border-zinc-800 dark:bg-zinc-900/40">
            <Music2 className="mx-auto h-8 w-8 text-zinc-400" />
            <p className="mt-3 font-semibold">Nenhuma música neste repertório</p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Toque em &ldquo;Adicionar Cifra&rdquo; para montar a sequência.
            </p>
          </div>
        ) : (
          items.map((item, idx) => {
            const pref = inferAccidentalPreference(item.song.original_key);
            const effectiveKey = transposeKey(
              item.song.original_key,
              item.transpose_semitones,
              pref
            );

            return (
              <div
                key={item.song_id}
                className="space-y-2.5 rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900/70"
              >
                <div className="flex items-start justify-between gap-2">
                  <Link
                    href={`/cifra/${item.song.slug}?playlist=${encodeURIComponent(playlist.id)}`}
                    className="flex min-w-0 flex-1 items-center gap-3"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-zinc-100 font-mono text-xs font-bold text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                      {idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate text-base font-bold">
                        {item.song.title}
                      </h2>
                      <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                        {item.song.artist}
                        {item.song.capo > 0 ? ` • Capo ${item.song.capo}ª` : ""}
                      </p>
                    </div>
                  </Link>

                  <div className="flex shrink-0 items-center gap-1">
                    {liveSession && (
                      <button
                        type="button"
                        onClick={() => suggestSong(item.song)}
                        title="Sugerir na sessão ao vivo"
                        aria-label={`Sugerir ${item.song.title} na sessão`}
                        className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/12 text-emerald-700 hover:bg-emerald-600 hover:text-white active:scale-95 dark:text-emerald-300"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemove(item.song_id)}
                      aria-label={`Remover ${item.song.title}`}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-zinc-400 hover:bg-red-500/10 hover:text-red-500"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Touch-friendly reorder + per-song transpose controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-2.5 dark:border-zinc-800/80">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleAdjustSemitones(item.song_id, -1)}
                      aria-label="Baixar 1 semitom neste repertório"
                      className="flex h-11 min-w-[44px] items-center justify-center rounded-xl border border-zinc-300 bg-stone-50 font-mono text-xs font-bold active:scale-95 dark:border-zinc-700 dark:bg-zinc-950"
                    >
                      -1
                    </button>
                    <span className="rounded-xl bg-orange-500/12 px-2.5 py-2 font-mono text-xs font-bold text-orange-700 dark:text-orange-400">
                      {item.transpose_semitones === 0
                        ? `Tom: ${effectiveKey}`
                        : `${item.song.original_key} → ${effectiveKey} (${formatSemitoneDelta(item.transpose_semitones)})`}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleAdjustSemitones(item.song_id, 1)}
                      aria-label="Subir 1 semitom neste repertório"
                      className="flex h-11 min-w-[44px] items-center justify-center rounded-xl border border-zinc-300 bg-stone-50 font-mono text-xs font-bold active:scale-95 dark:border-zinc-700 dark:bg-zinc-950"
                    >
                      +1
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMove(idx, -1)}
                      aria-label="Mover música para cima"
                      className="flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-300 bg-stone-50 text-zinc-700 transition active:scale-95 disabled:opacity-30 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === items.length - 1}
                      onClick={() => handleMove(idx, 1)}
                      aria-label="Mover música para baixo"
                      className="flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-300 bg-stone-50 text-zinc-700 transition active:scale-95 disabled:opacity-30 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Add Song Picker Modal */}
      {showPicker && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={() => setShowPicker(false)}
        >
          <div
            className="flex max-h-[82dvh] w-full max-w-lg flex-col rounded-t-3xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold">Adicionar Cifras</h2>
              <button
                type="button"
                onClick={() => setShowPicker(false)}
                aria-label="Fechar"
                className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="relative mt-3">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                inputMode="search"
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                placeholder="Filtrar catálogo..."
                className="h-11 w-full rounded-xl border border-zinc-300 bg-stone-50 pr-10 pl-9 text-sm outline-none focus:border-orange-500 dark:border-zinc-700 dark:bg-zinc-950"
              />
              {pickerQuery && (
                <button
                  type="button"
                  onClick={() => setPickerQuery("")}
                  aria-label="Limpar filtro"
                  className="absolute top-1/2 right-2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="mt-3 flex-1 space-y-2 overflow-y-auto pb-2">
              {availableSongs.map((song) => {
                const alreadyIn = songIdsInPlaylist.has(song.id);
                return (
                  <button
                    key={song.id}
                    type="button"
                    disabled={alreadyIn}
                    onClick={() => handleAddSong(song)}
                    className={`flex min-h-[56px] w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2 text-left transition ${
                      alreadyIn
                        ? "border-emerald-500/30 bg-emerald-500/8 opacity-75"
                        : "border-zinc-200 hover:border-orange-500/50 dark:border-zinc-800"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold">{song.title}</p>
                      <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                        {song.artist} • Tom {song.original_key}
                      </p>
                    </div>
                    {alreadyIn ? (
                      <Check className="h-5 w-5 shrink-0 text-emerald-500" />
                    ) : (
                      <Plus className="h-5 w-5 shrink-0 text-orange-500" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
