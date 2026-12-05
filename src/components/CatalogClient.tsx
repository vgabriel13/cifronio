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
  Tag,
  User,
  LayoutList,
} from "lucide-react";
import type { Playlist, Song } from "@/lib/types";
import { AddToPlaylistSheet } from "@/components/AddToPlaylistSheet";

interface CatalogClientProps {
  initialSongs: Song[];
  initialPlaylists: Playlist[];
  initialGenre?: string;
  initialArtist?: string;
}

type GroupMode = "flat" | "artist" | "genre";

export function CatalogClient({
  initialSongs,
  initialPlaylists,
  initialGenre = "Todos",
  initialArtist = "Todos",
}: CatalogClientProps) {
  const [query, setQuery] = useState("");
  const [activeTab, setActiveTab] = useState<"songs" | "playlists">("songs");
  const [selectedGenre, setSelectedGenre] = useState<string>(initialGenre);
  const [selectedArtist, setSelectedArtist] = useState<string>(initialArtist);
  const [groupMode, setGroupMode] = useState<GroupMode>("flat");
  const [selectedSongForPlaylist, setSelectedSongForPlaylist] =
    useState<Song | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const normalizedQuery = query.trim().toLowerCase();

  // Compute genre counts across all songs
  const genreStats = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of initialSongs) {
      const g = s.genre?.trim() || "Outros";
      map.set(g, (map.get(g) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].localeCompare(b[0], "pt-BR");
    });
  }, [initialSongs]);

  // Compute artist counts dynamically filtered by selectedGenre
  const artistStats = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of initialSongs) {
      const g = s.genre?.trim() || "Outros";
      if (selectedGenre !== "Todos" && g.toLowerCase() !== selectedGenre.toLowerCase()) {
        continue;
      }
      const a = s.artist?.trim() || "Artista Desconhecido";
      map.set(a, (map.get(a) ?? 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return a[0].localeCompare(b[0], "pt-BR");
    });
  }, [initialSongs, selectedGenre]);

  const filteredSongs = useMemo(() => {
    return initialSongs.filter((song) => {
      const songGenre = song.genre?.trim() || "Outros";
      if (
        selectedGenre !== "Todos" &&
        songGenre.toLowerCase() !== selectedGenre.toLowerCase()
      ) {
        return false;
      }
      if (
        selectedArtist !== "Todos" &&
        song.artist.toLowerCase() !== selectedArtist.toLowerCase()
      ) {
        return false;
      }
      if (!normalizedQuery) return true;
      return (
        song.title.toLowerCase().includes(normalizedQuery) ||
        song.artist.toLowerCase().includes(normalizedQuery) ||
        songGenre.toLowerCase().includes(normalizedQuery) ||
        song.original_key.toLowerCase() === normalizedQuery ||
        song.original_key.toLowerCase().startsWith(normalizedQuery)
      );
    });
  }, [initialSongs, selectedGenre, selectedArtist, normalizedQuery]);

  // Grouped views for "Por Artista" and "Por Gênero"
  const groupedByArtist = useMemo(() => {
    const map = new Map<string, Song[]>();
    for (const song of filteredSongs) {
      const key = song.artist?.trim() || "Artista Desconhecido";
      const list = map.get(key) ?? [];
      list.push(song);
      map.set(key, list);
    }
    return Array.from(map.entries()).sort((a, b) =>
      a[0].localeCompare(b[0], "pt-BR")
    );
  }, [filteredSongs]);

  const groupedByGenre = useMemo(() => {
    const map = new Map<string, Song[]>();
    for (const song of filteredSongs) {
      const key = song.genre?.trim() || "Outros";
      const list = map.get(key) ?? [];
      list.push(song);
      map.set(key, list);
    }
    return Array.from(map.entries()).sort((a, b) => {
      if (b[1].length !== a[1].length) return b[1].length - a[1].length;
      return a[0].localeCompare(b[0], "pt-BR");
    });
  }, [filteredSongs]);

  const filteredPlaylists = useMemo(() => {
    if (!normalizedQuery) return initialPlaylists;
    return initialPlaylists.filter(
      (pl) =>
        pl.name.toLowerCase().includes(normalizedQuery) ||
        pl.description.toLowerCase().includes(normalizedQuery)
    );
  }, [initialPlaylists, normalizedQuery]);

  const hasActiveSegment =
    selectedGenre !== "Todos" || selectedArtist !== "Todos";

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  const renderSongCard = (song: Song) => (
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
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            <span className="truncate">{song.artist}</span>
            <span className="shrink-0 rounded bg-zinc-200/70 px-1.5 py-0.5 text-[11px] font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
              {song.genre || "Outros"}
            </span>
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
        <span className="hidden sm:inline">Repertório</span>
      </button>
    </div>
  );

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
            placeholder="Buscar por título, artista, gênero ou tom..."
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
            Cifras ({filteredSongs.length})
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
            Repertórios ({filteredPlaylists.length})
          </button>
        </div>
      </div>

      {/* Content Area */}
      <div className="space-y-3 px-4 pt-3">
        {activeTab === "songs" ? (
          <>
            {/* Genre & Artist Segmentation Controls */}
            {initialSongs.length > 0 && (
              <div className="space-y-2.5">
                {/* Genre Pill Strip */}
                <div className="flex items-center gap-2">
                  <span className="flex shrink-0 items-center gap-1 text-[11px] font-bold tracking-wider uppercase text-zinc-500 dark:text-zinc-400">
                    <Tag className="h-3.5 w-3.5" />
                    Gênero
                  </span>
                  <div className="cifra-scroll flex flex-1 items-center gap-1.5 overflow-x-auto pb-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedGenre("Todos");
                        setSelectedArtist("Todos");
                      }}
                      className={`min-h-[38px] shrink-0 rounded-full px-3.5 text-xs font-semibold transition active:scale-95 ${
                        selectedGenre === "Todos"
                          ? "bg-orange-600 text-white shadow-xs"
                          : "border border-zinc-200 bg-white text-zinc-700 hover:border-orange-500/40 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                      }`}
                    >
                      Todos ({initialSongs.length})
                    </button>
                    {genreStats.map(([genreName, count]) => (
                      <button
                        key={genreName}
                        type="button"
                        onClick={() => {
                          setSelectedGenre(genreName);
                          setSelectedArtist("Todos");
                        }}
                        className={`min-h-[38px] shrink-0 rounded-full px-3.5 text-xs font-semibold transition active:scale-95 ${
                          selectedGenre.toLowerCase() === genreName.toLowerCase()
                            ? "bg-orange-600 text-white shadow-xs"
                            : "border border-zinc-200 bg-white text-zinc-700 hover:border-orange-500/40 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                        }`}
                      >
                        {genreName} ({count})
                      </button>
                    ))}
                  </div>
                </div>

                {/* Artist Pill Strip */}
                {artistStats.length > 0 && (
                  <div className="flex items-center gap-2">
                    <span className="flex shrink-0 items-center gap-1 text-[11px] font-bold tracking-wider uppercase text-zinc-500 dark:text-zinc-400">
                      <User className="h-3.5 w-3.5" />
                      Artista
                    </span>
                    <div className="cifra-scroll flex flex-1 items-center gap-1.5 overflow-x-auto pb-1">
                      <button
                        type="button"
                        onClick={() => setSelectedArtist("Todos")}
                        className={`min-h-[36px] shrink-0 rounded-full px-3 text-xs font-semibold transition active:scale-95 ${
                          selectedArtist === "Todos"
                            ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950"
                            : "border border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                        }`}
                      >
                        Todos
                      </button>
                      {artistStats.map(([artistName, count]) => (
                        <button
                          key={artistName}
                          type="button"
                          onClick={() => setSelectedArtist(artistName)}
                          className={`min-h-[36px] shrink-0 rounded-full px-3 text-xs font-semibold transition active:scale-95 ${
                            selectedArtist.toLowerCase() === artistName.toLowerCase()
                              ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950"
                              : "border border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                          }`}
                        >
                          {artistName} ({count})
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Grouping View Mode + Clear Filters */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="inline-flex rounded-xl border border-zinc-200 bg-white p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
                    <button
                      type="button"
                      onClick={() => setGroupMode("flat")}
                      className={`flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition ${
                        groupMode === "flat"
                          ? "bg-orange-500/15 text-orange-600 dark:text-orange-400"
                          : "text-zinc-500 dark:text-zinc-400"
                      }`}
                    >
                      <LayoutList className="h-3.5 w-3.5" />
                      Lista
                    </button>
                    <button
                      type="button"
                      onClick={() => setGroupMode("artist")}
                      className={`flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition ${
                        groupMode === "artist"
                          ? "bg-orange-500/15 text-orange-600 dark:text-orange-400"
                          : "text-zinc-500 dark:text-zinc-400"
                      }`}
                    >
                      <User className="h-3.5 w-3.5" />
                      Por Artista
                    </button>
                    <button
                      type="button"
                      onClick={() => setGroupMode("genre")}
                      className={`flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold transition ${
                        groupMode === "genre"
                          ? "bg-orange-500/15 text-orange-600 dark:text-orange-400"
                          : "text-zinc-500 dark:text-zinc-400"
                      }`}
                    >
                      <Tag className="h-3.5 w-3.5" />
                      Por Gênero
                    </button>
                  </div>

                  {hasActiveSegment && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedGenre("Todos");
                        setSelectedArtist("Todos");
                      }}
                      className="inline-flex h-9 items-center gap-1 rounded-xl border border-zinc-300 px-2.5 text-xs font-semibold text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    >
                      <X className="h-3.5 w-3.5" />
                      Limpar filtros
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Song Results */}
            {filteredSongs.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-zinc-300 bg-white/60 p-8 text-center dark:border-zinc-800 dark:bg-zinc-900/40">
                <Music2 className="mx-auto h-8 w-8 text-zinc-400" />
                <p className="mt-3 font-semibold">Nenhuma cifra encontrada</p>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  {query || hasActiveSegment
                    ? "Tente limpar os filtros ou importe uma nova cifra."
                    : "Importe sua primeira cifra do Cifra Club ou cole em texto bruto."}
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {hasActiveSegment && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedGenre("Todos");
                        setSelectedArtist("Todos");
                        setQuery("");
                      }}
                      className="inline-flex h-12 items-center gap-2 rounded-xl border border-zinc-300 px-4 text-sm font-bold dark:border-zinc-700"
                    >
                      Ver todas
                    </button>
                  )}
                  <Link
                    href="/importar"
                    className="inline-flex h-12 items-center gap-2 rounded-xl bg-orange-600 px-5 text-sm font-bold text-white shadow-xs transition hover:bg-orange-500"
                  >
                    <Download className="h-4 w-4" />
                    Importar Cifra
                  </Link>
                </div>
              </div>
            ) : groupMode === "flat" ? (
              <div className="space-y-2.5">
                {filteredSongs.map(renderSongCard)}
              </div>
            ) : groupMode === "artist" ? (
              <div className="space-y-5">
                {groupedByArtist.map(([artistName, songs]) => (
                  <section key={artistName} className="space-y-2">
                    <div className="flex items-center justify-between px-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedArtist(artistName);
                          setGroupMode("flat");
                        }}
                        className="flex items-center gap-2 text-left text-sm font-bold text-zinc-800 hover:text-orange-600 dark:text-zinc-200 dark:hover:text-orange-400"
                      >
                        <User className="h-4 w-4 text-orange-500" />
                        <span>{artistName}</span>
                        <span className="rounded-full bg-zinc-200/80 px-2 py-0.5 text-[11px] font-semibold text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                          {songs.length}
                        </span>
                      </button>
                    </div>
                    <div className="space-y-2">
                      {songs.map(renderSongCard)}
                    </div>
                  </section>
                ))}
              </div>
            ) : (
              <div className="space-y-5">
                {groupedByGenre.map(([genreName, songs]) => (
                  <section key={genreName} className="space-y-2">
                    <div className="flex items-center justify-between px-1">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedGenre(genreName);
                          setGroupMode("flat");
                        }}
                        className="flex items-center gap-2 text-left text-sm font-bold text-zinc-800 hover:text-orange-600 dark:text-zinc-200 dark:hover:text-orange-400"
                      >
                        <Tag className="h-4 w-4 text-orange-500" />
                        <span>{genreName}</span>
                        <span className="rounded-full bg-orange-500/15 px-2 py-0.5 text-[11px] font-semibold text-orange-600 dark:text-orange-400">
                          {songs.length}
                        </span>
                      </button>
                    </div>
                    <div className="space-y-2">
                      {songs.map(renderSongCard)}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </>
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
