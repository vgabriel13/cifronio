"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  Search,
  Plus,
  ListMusic,
  Music2,
  X,
  ChevronRight,
  Download,
} from "lucide-react";
import type { Playlist, Song } from "@/lib/types";
import { AddToPlaylistSheet } from "@/components/AddToPlaylistSheet";

interface CatalogClientProps {
  initialSongs: Song[];
  initialPlaylists: Playlist[];
}

export function CatalogClient({
  initialSongs,
  initialPlaylists,
}: CatalogClientProps) {
  const [query, setQuery] = useState("");
  const [activeTab, setActiveTab] = useState<"songs" | "playlists">("songs");
  const [selectedSongForPlaylist, setSelectedSongForPlaylist] =
    useState<Song | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const normalizedQuery = query.trim().toLowerCase();

  const filteredSongs = useMemo(() => {
    if (!normalizedQuery) return initialSongs;
    return initialSongs.filter((song) => {
      return (
        song.title.toLowerCase().includes(normalizedQuery) ||
        song.artist.toLowerCase().includes(normalizedQuery) ||
        song.original_key.toLowerCase() === normalizedQuery ||
        song.original_key.toLowerCase().startsWith(normalizedQuery)
      );
    });
  }, [initialSongs, normalizedQuery]);

  const filteredPlaylists = useMemo(() => {
    if (!normalizedQuery) return initialPlaylists;
    return initialPlaylists.filter(
      (pl) =>
        pl.name.toLowerCase().includes(normalizedQuery) ||
        pl.description.toLowerCase().includes(normalizedQuery)
    );
  }, [initialPlaylists, normalizedQuery]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  return (
    <div className="mx-auto max-w-3xl pb-24">
      {/* Sticky Search & Tabs Bar */}
      <div className="sticky top-14 z-20 border-b border-zinc-200/80 bg-stone-50/95 px-4 pt-3 pb-3 backdrop-blur-md dark:border-zinc-800/80 dark:bg-zinc-950/95">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-zinc-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por título, artista ou tom (ex: G, Em)..."
            aria-label="Buscar cifras"
            className="h-12 w-full rounded-xl border border-zinc-300 bg-white pr-10 pl-11 text-sm shadow-xs outline-none transition focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 dark:border-zinc-800 dark:bg-zinc-900"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Limpar busca"
              className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-zinc-200/70 p-1 dark:bg-zinc-900">
          <button
            type="button"
            onClick={() => setActiveTab("songs")}
            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg text-sm font-semibold transition ${
              activeTab === "songs"
                ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-white"
                : "text-zinc-600 dark:text-zinc-400"
            }`}
          >
            <Music2 className="h-4 w-4" />
            Todas as Cifras ({filteredSongs.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("playlists")}
            className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg text-sm font-semibold transition ${
              activeTab === "playlists"
                ? "bg-white text-zinc-950 shadow-xs dark:bg-zinc-800 dark:text-white"
                : "text-zinc-600 dark:text-zinc-400"
            }`}
          >
            <ListMusic className="h-4 w-4" />
            Meus Repertórios ({filteredPlaylists.length})
          </button>
        </div>
      </div>

      {/* Content List */}
      <div className="space-y-2.5 px-4 pt-4">
        {activeTab === "songs" ? (
          filteredSongs.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-300 bg-white/60 p-8 text-center dark:border-zinc-800 dark:bg-zinc-900/40">
              <Music2 className="mx-auto h-8 w-8 text-zinc-400" />
              <p className="mt-3 font-semibold">Nenhuma cifra encontrada</p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                {query
                  ? "Tente outro termo de busca ou importe uma nova cifra."
                  : "Importe sua primeira cifra do Cifra Club ou cole em texto bruto."}
              </p>
              <Link
                href="/importar"
                className="mt-4 inline-flex h-12 items-center gap-2 rounded-xl bg-orange-600 px-5 text-sm font-bold text-white shadow-xs transition hover:bg-orange-500"
              >
                <Download className="h-4 w-4" />
                Importar Cifra
              </Link>
            </div>
          ) : (
            filteredSongs.map((song) => (
              <div
                key={song.id}
                className="flex min-h-[72px] items-center justify-between gap-2 rounded-2xl border border-zinc-200/90 bg-white p-2 pl-4 shadow-xs transition hover:border-orange-500/40 dark:border-zinc-800 dark:bg-zinc-900/70"
              >
                <Link
                  href={`/cifra/${song.slug}`}
                  className="flex min-h-[56px] min-w-0 flex-1 items-center gap-3 py-1"
                >
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-orange-500/12 font-mono text-sm font-extrabold text-orange-600 dark:text-orange-400">
                    {song.original_key}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="truncate text-base font-bold leading-tight">
                      {song.title}
                    </h2>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                      <span className="truncate">{song.artist}</span>
                      {song.capo > 0 && (
                        <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                          Capo {song.capo}ª
                        </span>
                      )}
                    </div>
                  </div>
                </Link>

                <button
                  type="button"
                  onClick={() => setSelectedSongForPlaylist(song)}
                  title="Adicionar a um repertório"
                  className="flex min-h-[48px] shrink-0 items-center gap-1 rounded-xl border border-zinc-200 bg-stone-50 px-3 text-xs font-bold text-zinc-700 transition hover:border-orange-500/50 hover:text-orange-600 active:scale-95 dark:border-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-200 dark:hover:text-orange-400"
                >
                  <Plus className="h-4 w-4" />
                  <span className="hidden xs:inline sm:inline">Repertório</span>
                </button>
              </div>
            ))
          )
        ) : (
          <div className="space-y-3">
            <div className="flex justify-end">
              <Link
                href="/repertorios"
                className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-orange-600 px-4 text-xs font-bold text-white shadow-xs transition hover:bg-orange-500"
              >
                <Plus className="h-4 w-4" />
                Gerenciar / Novo Repertório
              </Link>
            </div>

            {filteredPlaylists.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-zinc-300 bg-white/60 p-8 text-center dark:border-zinc-800 dark:bg-zinc-900/40">
                <ListMusic className="mx-auto h-8 w-8 text-zinc-400" />
                <p className="mt-3 font-semibold">Nenhum repertório encontrado</p>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  Organize suas músicas na ordem do ensaio ou da roda de violão.
                </p>
              </div>
            ) : (
              filteredPlaylists.map((playlist) => (
                <Link
                  key={playlist.id}
                  href={`/repertorios/${playlist.id}`}
                  className="flex min-h-[72px] items-center justify-between gap-3 rounded-2xl border border-zinc-200/90 bg-white px-4 py-3 shadow-xs transition hover:border-orange-500/40 active:scale-[0.99] dark:border-zinc-800 dark:bg-zinc-900/70"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-orange-500/12 text-orange-600 dark:text-orange-400">
                      <ListMusic className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <h2 className="truncate text-base font-bold">
                        {playlist.name}
                      </h2>
                      <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                        {playlist.song_count ?? 0}{" "}
                        {(playlist.song_count ?? 0) === 1 ? "música" : "músicas"}
                        {playlist.description ? ` • ${playlist.description}` : ""}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 shrink-0 text-zinc-400" />
                </Link>
              ))
            )}
          </div>
        )}
      </div>

      {/* Add to Playlist Bottom Sheet */}
      <AddToPlaylistSheet
        song={selectedSongForPlaylist}
        onClose={() => setSelectedSongForPlaylist(null)}
        onAdded={(plName) => showToast(`Adicionada em "${plName}"`)}
      />

      {/* Floating Toast */}
      {toast && (
        <div className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-full bg-zinc-900 px-4 py-2 text-xs font-semibold text-white shadow-lg dark:bg-zinc-100 dark:text-zinc-950 sm:bottom-6">
          {toast}
        </div>
      )}
    </div>
  );
}
