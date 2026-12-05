"use client";

import React, { useMemo, useState } from "react";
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
} from "lucide-react";
import type { PlaylistSongItem, PlaylistWithSongs, SongSummary } from "@/lib/types";
import {
  formatSemitoneDelta,
  inferAccidentalPreference,
  transposeKey,
} from "@/lib/music/transpose";

interface PlaylistDetailClientProps {
  initialPlaylist: PlaylistWithSongs;
  allSongs: SongSummary[];
}

export function PlaylistDetailClient({
  initialPlaylist,
  allSongs,
}: PlaylistDetailClientProps) {
  const [items, setItems] = useState<PlaylistSongItem[]>(initialPlaylist.songs);
  const [showPicker, setShowPicker] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerResults, setPickerResults] = useState<SongSummary[] | null>(null);
  const [addingSongId, setAddingSongId] = useState<string | null>(null);

  const songIdsInPlaylist = useMemo(
    () => new Set(items.map((it) => it.song_id)),
    [items]
  );

  // If the catalog exceeds the initial 200-song batch, search dynamically via lightweight API
  React.useEffect(() => {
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

  const handleMove = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= items.length) return;

    const next = [...items];
    const [moved] = next.splice(index, 1);
    next.splice(targetIndex, 0, moved);
    const reindexed = next.map((item, idx) => ({ ...item, position: idx }));
    setItems(reindexed);

    await fetch(`/api/playlists/${initialPlaylist.id}/songs`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        orderedSongIds: reindexed.map((it) => it.song_id),
      }),
    });
  };

  const handleAdjustSemitones = async (songId: string, delta: number) => {
    const current = items.find((it) => it.song_id === songId);
    if (!current) return;

    let nextSemi = current.transpose_semitones + delta;
    if (nextSemi > 11) nextSemi = -11;
    if (nextSemi < -11) nextSemi = 11;

    setItems((prev) =>
      prev.map((it) =>
        it.song_id === songId ? { ...it, transpose_semitones: nextSemi } : it
      )
    );

    await fetch(`/api/playlists/${initialPlaylist.id}/songs`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        songId,
        transpose_semitones: nextSemi,
      }),
    });
  };

  const handleRemove = async (songId: string) => {
    setItems((prev) => prev.filter((it) => it.song_id !== songId));
    await fetch(
      `/api/playlists/${initialPlaylist.id}/songs?songId=${encodeURIComponent(songId)}`,
      { method: "DELETE" }
    );
  };

  const handleAddSong = async (song: SongSummary) => {
    if (songIdsInPlaylist.has(song.id)) return;
    setAddingSongId(song.id);
    try {
      const res = await fetch(`/api/playlists/${initialPlaylist.id}/songs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          songId: song.id,
          transpose_semitones: 0,
        }),
      });
      if (res.ok) {
        setItems((prev) => [
          ...prev,
          {
            id: `temp-${song.id}`,
            playlist_id: initialPlaylist.id,
            song_id: song.id,
            transpose_semitones: 0,
            position: prev.length,
            song,
          },
        ]);
      }
    } finally {
      setAddingSongId(null);
    }
  };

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
              {initialPlaylist.name}
            </h1>
            {initialPlaylist.description && (
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {initialPlaylist.description}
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
            href={`/cifra/${items[0].song.slug}?playlist=${initialPlaylist.id}`}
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
                    href={`/cifra/${item.song.slug}?playlist=${initialPlaylist.id}`}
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

                  <button
                    type="button"
                    onClick={() => handleRemove(item.song_id)}
                    aria-label={`Remover ${item.song.title}`}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-zinc-400 hover:bg-red-500/10 hover:text-red-500"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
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
                className="flex h-10 w-10 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="relative mt-3">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
              <input
                type="search"
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                placeholder="Filtrar catálogo..."
                className="h-11 w-full rounded-xl border border-zinc-300 bg-stone-50 pr-3 pl-9 text-sm outline-none focus:border-orange-500 dark:border-zinc-700 dark:bg-zinc-950"
              />
            </div>

            <div className="mt-3 flex-1 space-y-2 overflow-y-auto pb-2">
              {availableSongs.map((song) => {
                const alreadyIn = songIdsInPlaylist.has(song.id);
                return (
                  <button
                    key={song.id}
                    type="button"
                    disabled={alreadyIn || addingSongId === song.id}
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
