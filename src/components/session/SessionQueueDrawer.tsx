"use client";

import React, { useEffect, useState } from "react";
import {
  X,
  ArrowUp,
  ArrowDown,
  Trash2,
  Play,
  Plus,
  Search,
  ListMusic,
  Loader2,
  FolderInput,
} from "lucide-react";
import type { PlaylistWithSongs, SongSummary } from "@/lib/types";
import { listLocalPlaylistsWithSongs } from "@/lib/storage/localUserStore";
import { formatSessionCode } from "@/lib/session/sessionReducer";
import {
  formatSemitoneDelta,
  inferAccidentalPreference,
  transposeKey,
} from "@/lib/music/transpose";
import { useLiveSession } from "./LiveSessionProvider";

export function SessionQueueDrawer() {
  const {
    session,
    queueDrawerOpen,
    closeQueueDrawer,
    addToQueue,
    removeFromQueue,
    reorderQueue,
    importPlaylistToQueue,
    playQueueIndex,
  } = useLiveSession();

  const [tab, setTab] = useState<"queue" | "add" | "playlists">("queue");
  const [searchQuery, setSearchQuery] = useState("");
  const [results, setResults] = useState<SongSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [localPlaylists, setLocalPlaylists] = useState<PlaylistWithSongs[]>([]);

  useEffect(() => {
    if (!queueDrawerOpen) return;
    setLocalPlaylists(listLocalPlaylistsWithSongs());
  }, [queueDrawerOpen]);

  useEffect(() => {
    if (!queueDrawerOpen || tab !== "add") return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const params = new URLSearchParams();
        if (searchQuery.trim()) params.set("q", searchQuery.trim());
        params.set("limit", "25");
        params.set("offset", "0");
        const res = await fetch(`/api/songs?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = await res.json();
        setResults((data.songs ?? []) as SongSummary[]);
      } catch {
        // Ignore abort
      } finally {
        setSearching(false);
      }
    }, searchQuery.trim() ? 220 : 0);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [queueDrawerOpen, tab, searchQuery]);

  if (!queueDrawerOpen || !session) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={closeQueueDrawer}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Fila da sessão"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950 sm:rounded-3xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <ListMusic className="h-5 w-5 text-orange-500" />
            <div>
              <h2 className="text-sm font-bold leading-tight sm:text-base">
                Fila da Sessão {formatSessionCode(session.code)}
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Todos os músicos podem adicionar e rearranjar a ordem
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeQueueDrawer}
            aria-label="Fechar fila da sessão"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="grid grid-cols-3 gap-1 border-b border-zinc-200 bg-stone-50/80 p-1.5 dark:border-zinc-800 dark:bg-zinc-900/60">
          <button
            type="button"
            onClick={() => setTab("queue")}
            className={`h-9 rounded-lg text-xs font-bold transition ${
              tab === "queue"
                ? "bg-orange-600 text-white shadow-xs"
                : "text-zinc-600 hover:bg-zinc-200/60 dark:text-zinc-400 dark:hover:bg-zinc-800"
            }`}
          >
            Fila ({session.queue.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("add")}
            className={`h-9 rounded-lg text-xs font-bold transition ${
              tab === "add"
                ? "bg-orange-600 text-white shadow-xs"
                : "text-zinc-600 hover:bg-zinc-200/60 dark:text-zinc-400 dark:hover:bg-zinc-800"
            }`}
          >
            + Adicionar
          </button>
          <button
            type="button"
            onClick={() => setTab("playlists")}
            className={`h-9 rounded-lg text-xs font-bold transition ${
              tab === "playlists"
                ? "bg-orange-600 text-white shadow-xs"
                : "text-zinc-600 hover:bg-zinc-200/60 dark:text-zinc-400 dark:hover:bg-zinc-800"
            }`}
          >
            Repertórios
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-3">
          {tab === "queue" && (
            <div className="space-y-2">
              {session.queue.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-zinc-300 p-8 text-center dark:border-zinc-800">
                  <ListMusic className="mx-auto h-8 w-8 text-zinc-400" />
                  <p className="mt-2 text-sm font-semibold">Fila vazia</p>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                    Adicione cifras pela aba &ldquo;+ Adicionar&rdquo;, carregue
                    um repertório ou use o botão + nas músicas.
                  </p>
                </div>
              ) : (
                session.queue.map((item, idx) => {
                  const isCurrent = idx === session.currentQueueIndex;
                  const pref = inferAccidentalPreference(item.song.original_key);
                  const effKey = transposeKey(
                    item.song.original_key,
                    item.transposeSemitones,
                    pref
                  );

                  return (
                    <div
                      key={item.id}
                      className={`flex items-center gap-2 rounded-2xl border p-2.5 transition ${
                        isCurrent
                          ? "border-orange-500 bg-orange-500/10"
                          : "border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900/70"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          playQueueIndex(idx);
                          closeQueueDrawer();
                        }}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl font-mono text-xs font-extrabold ${
                            isCurrent
                              ? "bg-orange-600 text-white"
                              : "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
                          }`}
                        >
                          {isCurrent ? (
                            <Play className="h-3.5 w-3.5 fill-current" />
                          ) : (
                            idx + 1
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-bold leading-tight">
                            {item.song.title}
                          </p>
                          <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                            {item.song.artist} ·{" "}
                            <span className="font-mono font-bold text-orange-600 dark:text-orange-400">
                              {effKey}
                            </span>
                            {item.transposeSemitones !== 0
                              ? ` (${formatSemitoneDelta(item.transposeSemitones)})`
                              : ""}
                          </p>
                        </div>
                      </button>

                      {/* Reorder & Remove (enabled for ALL musicians) */}
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => reorderQueue(idx, idx - 1)}
                          aria-label={`Subir ${item.song.title}`}
                          className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-stone-50 text-zinc-700 disabled:opacity-30 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                        >
                          <ArrowUp className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === session.queue.length - 1}
                          onClick={() => reorderQueue(idx, idx + 1)}
                          aria-label={`Descer ${item.song.title}`}
                          className="flex h-9 w-9 items-center justify-center rounded-lg border border-zinc-200 bg-stone-50 text-zinc-700 disabled:opacity-30 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                        >
                          <ArrowDown className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeFromQueue(item.id)}
                          aria-label={`Remover ${item.song.title}`}
                          className="flex h-9 w-9 items-center justify-center rounded-lg text-zinc-400 hover:bg-red-500/10 hover:text-red-500"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {tab === "add" && (
            <div className="space-y-3">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar música ou artista..."
                  className="h-11 w-full rounded-xl border border-zinc-300 bg-stone-50 pr-3 pl-9 text-sm outline-none focus:border-orange-500 dark:border-zinc-700 dark:bg-zinc-900"
                />
              </div>

              {searching ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-zinc-500">
                  <Loader2 className="h-4 w-4 animate-spin text-orange-500" />
                  Buscando cifras...
                </div>
              ) : results.length === 0 ? (
                <p className="py-8 text-center text-xs text-zinc-500">
                  Nenhuma cifra encontrada.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {results.map((song) => (
                    <div
                      key={song.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-white p-2.5 dark:border-zinc-800 dark:bg-zinc-900/70"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-orange-500/12 font-mono text-xs font-extrabold text-orange-600 dark:text-orange-400">
                          {song.original_key}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold leading-tight">
                            {song.title}
                          </p>
                          <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                            {song.artist}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          addToQueue(song);
                          setTab("queue");
                        }}
                        className="flex h-9 shrink-0 items-center gap-1 rounded-lg bg-orange-600 px-3 text-xs font-bold text-white hover:bg-orange-500 active:scale-95"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Fila
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === "playlists" && (
            <div className="space-y-2">
              {localPlaylists.length === 0 ? (
                <p className="py-8 text-center text-xs text-zinc-500">
                  Nenhum repertório local salvo neste dispositivo ainda.
                </p>
              ) : (
                localPlaylists.map((pl) => (
                  <div
                    key={pl.id}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900/70"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold">{pl.name}</p>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {pl.songs.length}{" "}
                        {pl.songs.length === 1 ? "música" : "músicas"}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={pl.songs.length === 0}
                      onClick={() => {
                        importPlaylistToQueue(pl);
                        setTab("queue");
                      }}
                      className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-orange-600 px-3 text-xs font-bold text-white disabled:opacity-40"
                    >
                      <FolderInput className="h-3.5 w-3.5" />
                      Carregar
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
