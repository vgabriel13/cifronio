"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  Loader2,
  ChevronDown,
  Sliders,
  CheckCircle2,
} from "lucide-react";
import type {
  CatalogFacets,
  PaginatedSongsResult,
  Playlist,
  SongSummary,
} from "@/lib/types";
import { AddToPlaylistSheet } from "@/components/AddToPlaylistSheet";
import { AudioCalibrationModal } from "@/components/AudioCalibrationModal";
import { useLiveSession } from "@/components/session/LiveSessionProvider";
import {
  getAudioCalibration,
  getGlobalViewerPrefs,
  listLocalPlaylists,
  mergePlaylists,
  saveGlobalViewerPrefs,
  subscribeLocalStore,
  type AudioCalibrationProfile,
} from "@/lib/storage/localUserStore";

interface CatalogClientProps {
  initialPage: PaginatedSongsResult;
  facets: CatalogFacets;
  initialPlaylists: Playlist[];
  initialGenre?: string;
  initialArtist?: string;
}

type ViewMode = "flat" | "artist" | "genre";

interface BucketCacheEntry {
  songs: SongSummary[];
  total: number;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
}

const PAGE_SIZE = 60;
const BUCKET_PAGE_SIZE = 60;

export function CatalogClient({
  initialPage,
  facets,
  initialPlaylists,
  initialGenre = "Todos",
  initialArtist = "Todos",
}: CatalogClientProps) {
  const initialMode: ViewMode =
    initialArtist !== "Todos"
      ? "artist"
      : initialGenre !== "Todos"
        ? "genre"
        : "flat";

  const [query, setQuery] = useState("");
  const { session: liveSession, suggestSong } = useLiveSession();
  const [activeTab, setActiveTab] = useState<"songs" | "playlists">("songs");
  const [viewMode, setViewMode] = useState<ViewMode>(initialMode);

  // Synced local + server playlists + optional audio calibration state
  const [playlists, setPlaylists] = useState<Playlist[]>(initialPlaylists);
  const [audioCalibration, setAudioCalibration] =
    useState<AudioCalibrationProfile | null>(null);
  const [calibrationCardDismissed, setCalibrationCardDismissed] =
    useState<boolean>(false);
  const [showCalibrationModal, setShowCalibrationModal] = useState(false);

  useEffect(() => {
    const sync = () => {
      setPlaylists(mergePlaylists(listLocalPlaylists(), initialPlaylists));
      setAudioCalibration(getAudioCalibration());
      const prefs = getGlobalViewerPrefs();
      setCalibrationCardDismissed(Boolean(prefs.calibrationCardDismissed));
    };
    sync();
    return subscribeLocalStore(sync);
  }, [initialPlaylists]);

  // Flat list paginated state
  const [songs, setSongs] = useState<SongSummary[]>(initialPage.songs);
  const [totalMatches, setTotalMatches] = useState<number>(initialPage.total);
  const [hasMore, setHasMore] = useState<boolean>(initialPage.hasMore);
  const [loadingSongs, setLoadingSongs] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);

  // Accordion/dropdown expanded items + lazy-loaded caches for Artist & Genre views
  const [expandedArtists, setExpandedArtists] = useState<Set<string>>(() =>
    initialArtist !== "Todos" ? new Set([initialArtist]) : new Set()
  );
  const [expandedGenres, setExpandedGenres] = useState<Set<string>>(() =>
    initialGenre !== "Todos" ? new Set([initialGenre]) : new Set()
  );
  const [artistCache, setArtistCache] = useState<
    Record<string, BucketCacheEntry>
  >(() =>
    initialArtist !== "Todos"
      ? {
          [initialArtist]: {
            songs: initialPage.songs,
            total: initialPage.total,
            hasMore: initialPage.hasMore,
            loading: false,
            loadingMore: false,
          },
        }
      : {}
  );
  const [genreCache, setGenreCache] = useState<Record<string, BucketCacheEntry>>(
    () =>
      initialGenre !== "Todos"
        ? {
            [initialGenre]: {
              songs: initialPage.songs,
              total: initialPage.total,
              hasMore: initialPage.hasMore,
              loading: false,
              loadingMore: false,
            },
          }
        : {}
  );

  const [selectedSongForPlaylist, setSelectedSongForPlaylist] =
    useState<SongSummary | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const allLoadedLocally =
    facets.totalSongs <= PAGE_SIZE &&
    initialGenre === "Todos" &&
    initialArtist === "Todos" &&
    !initialPage.hasMore;

  // Flat list search fetch
  const isFirstFlatEffectRef = useRef(true);
  useEffect(() => {
    if (viewMode !== "flat") return;
    if (isFirstFlatEffectRef.current) {
      isFirstFlatEffectRef.current = false;
      // If we started from an artist/genre deep link and switched back to flat, fetch full catalog
      if (initialArtist === "Todos" && initialGenre === "Todos") {
        return;
      }
    }
    if (allLoadedLocally) return;

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoadingSongs(true);
      try {
        const params = new URLSearchParams();
        if (query.trim()) params.set("q", query.trim());
        params.set("limit", String(PAGE_SIZE));
        params.set("offset", "0");

        const res = await fetch(`/api/songs?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = (await res.json()) as PaginatedSongsResult;
        setSongs(data.songs ?? []);
        setTotalMatches(data.total ?? 0);
        setHasMore(Boolean(data.hasMore));
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          console.error("[CatalogClient] Failed to query songs:", err);
        }
      } finally {
        setLoadingSongs(false);
      }
    }, query.trim() ? 200 : 0);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, viewMode, allLoadedLocally, initialArtist, initialGenre]);

  const handleLoadMoreFlat = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set("q", query.trim());
      params.set("limit", String(PAGE_SIZE));
      params.set("offset", String(songs.length));

      const res = await fetch(`/api/songs?${params.toString()}`);
      if (!res.ok) return;
      const data = (await res.json()) as PaginatedSongsResult;
      setSongs((prev) => {
        const seen = new Set(prev.map((s) => s.id));
        const next = (data.songs ?? []).filter((s) => !seen.has(s.id));
        return [...prev, ...next];
      });
      setTotalMatches(data.total ?? totalMatches);
      setHasMore(Boolean(data.hasMore));
    } finally {
      setLoadingMore(false);
    }
  };

  // Fetch songs for an expanded Artist or Genre bucket on demand
  const loadBucketSongs = useCallback(
    async (
      kind: "artist" | "genre",
      key: string,
      offset = 0
    ) => {
      const setCache = kind === "artist" ? setArtistCache : setGenreCache;

      if (allLoadedLocally) {
        const matched = initialPage.songs.filter((s) =>
          kind === "artist"
            ? s.artist.toLowerCase() === key.toLowerCase()
            : (s.genre || "Outros").toLowerCase() === key.toLowerCase()
        );
        setCache((prev) => ({
          ...prev,
          [key]: {
            songs: matched,
            total: matched.length,
            hasMore: false,
            loading: false,
            loadingMore: false,
          },
        }));
        return;
      }

      setCache((prev) => {
        const existing = prev[key];
        return {
          ...prev,
          [key]: {
            songs: existing?.songs ?? [],
            total: existing?.total ?? 0,
            hasMore: existing?.hasMore ?? false,
            loading: offset === 0,
            loadingMore: offset > 0,
          },
        };
      });

      try {
        const params = new URLSearchParams();
        params.set(kind, key);
        params.set("limit", String(BUCKET_PAGE_SIZE));
        params.set("offset", String(offset));

        const res = await fetch(`/api/songs?${params.toString()}`);
        if (!res.ok) return;
        const data = (await res.json()) as PaginatedSongsResult;

        setCache((prev) => {
          const existing = prev[key];
          const baseSongs = offset > 0 ? existing?.songs ?? [] : [];
          const seen = new Set(baseSongs.map((s) => s.id));
          const merged = [
            ...baseSongs,
            ...(data.songs ?? []).filter((s) => !seen.has(s.id)),
          ];
          return {
            ...prev,
            [key]: {
              songs: merged,
              total: data.total ?? merged.length,
              hasMore: Boolean(data.hasMore),
              loading: false,
              loadingMore: false,
            },
          };
        });
      } catch (err) {
        console.error(`[CatalogClient] Failed to load ${kind} "${key}":`, err);
        setCache((prev) => {
          const existing = prev[key];
          return {
            ...prev,
            [key]: {
              songs: existing?.songs ?? [],
              total: existing?.total ?? 0,
              hasMore: false,
              loading: false,
              loadingMore: false,
            },
          };
        });
      }
    },
    [allLoadedLocally, initialPage.songs]
  );

  const toggleArtistDropdown = (artistName: string) => {
    setExpandedArtists((prev) => {
      const next = new Set(prev);
      if (next.has(artistName)) {
        next.delete(artistName);
      } else {
        next.add(artistName);
        if (!artistCache[artistName]) {
          void loadBucketSongs("artist", artistName, 0);
        }
      }
      return next;
    });
  };

  const toggleGenreDropdown = (genreName: string) => {
    setExpandedGenres((prev) => {
      const next = new Set(prev);
      if (next.has(genreName)) {
        next.delete(genreName);
      } else {
        next.add(genreName);
        if (!genreCache[genreName]) {
          void loadBucketSongs("genre", genreName, 0);
        }
      }
      return next;
    });
  };

  const normalizedQuery = query.trim().toLowerCase();

  // Full list of all artists from lightweight facets (sorted alphabetically A-Z)
  const allArtists = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of facets.artistsByGenre) {
      map.set(item.artist, (map.get(item.artist) ?? 0) + item.count);
    }
    const list = Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    if (!normalizedQuery) return list;
    return list.filter((a) => a.name.toLowerCase().includes(normalizedQuery));
  }, [facets.artistsByGenre, normalizedQuery]);

  // Full list of all genres from lightweight facets
  const allGenres = useMemo(() => {
    const list = [...facets.genres];
    if (!normalizedQuery) return list;
    return list.filter((g) => g.name.toLowerCase().includes(normalizedQuery));
  }, [facets.genres, normalizedQuery]);

  // Flat displayed songs
  const displayedFlatSongs = useMemo(() => {
    if (!allLoadedLocally) return songs;
    if (!normalizedQuery) return initialPage.songs;
    return initialPage.songs.filter((song) => {
      const songGenre = song.genre?.trim() || "Outros";
      return (
        song.title.toLowerCase().includes(normalizedQuery) ||
        song.artist.toLowerCase().includes(normalizedQuery) ||
        songGenre.toLowerCase().includes(normalizedQuery) ||
        song.original_key.toLowerCase() === normalizedQuery ||
        song.original_key.toLowerCase().startsWith(normalizedQuery)
      );
    });
  }, [allLoadedLocally, songs, initialPage.songs, normalizedQuery]);

  const effectiveTotal =
    viewMode === "flat"
      ? allLoadedLocally
        ? displayedFlatSongs.length
        : totalMatches
      : facets.totalSongs;

  const filteredPlaylists = useMemo(() => {
    if (!normalizedQuery) return playlists;
    return playlists.filter(
      (pl) =>
        pl.name.toLowerCase().includes(normalizedQuery) ||
        pl.description.toLowerCase().includes(normalizedQuery)
    );
  }, [playlists, normalizedQuery]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  const renderSongCard = (
    song: SongSummary,
    navContext?: { artist?: string; genre?: string }
  ) => {
    const href = navContext?.artist
      ? `/cifra/${song.slug}?artist=${encodeURIComponent(navContext.artist)}`
      : navContext?.genre
        ? `/cifra/${song.slug}?genre=${encodeURIComponent(navContext.genre)}`
        : `/cifra/${song.slug}`;

    return (
      <div
        key={song.id}
        className="flex min-h-[68px] items-center justify-between gap-2 rounded-2xl border border-zinc-200/90 bg-white p-2 pl-3.5 shadow-xs transition hover:border-orange-500/40 dark:border-zinc-800 dark:bg-zinc-900/70"
      >
        <Link
          href={href}
          className="flex min-h-[52px] min-w-0 flex-1 items-center gap-3 py-1"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-500/12 font-mono text-xs font-extrabold text-orange-600 dark:text-orange-400">
            {song.original_key}
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-sm font-bold leading-tight sm:text-base">
              {song.title}
            </h3>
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

        <div className="flex shrink-0 items-center gap-1.5">
          {liveSession && (
            <button
              type="button"
              onClick={() => {
                suggestSong(song);
                showToast(`"${song.title}" sugerida na sessão!`);
              }}
              title="Sugerir na sessão ao vivo"
              aria-label={`Sugerir ${song.title} na sessão`}
              className="flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/12 text-emerald-700 transition hover:bg-emerald-600 hover:text-white active:scale-95 dark:text-emerald-300"
            >
              <Plus className="h-5 w-5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setSelectedSongForPlaylist(song)}
            title="Adicionar a um repertório"
            aria-label={`Adicionar ${song.title} a um repertório`}
            className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-zinc-200 bg-stone-50 px-3 text-xs font-bold text-zinc-700 transition hover:border-orange-500/50 hover:text-orange-600 active:scale-95 dark:border-zinc-700 dark:bg-zinc-800/80 dark:text-zinc-200 dark:hover:text-orange-400"
          >
            <Plus className="h-4 w-4" />
            <span className="hidden sm:inline">Repertório</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-3xl pb-24">
      {/* Sticky Search & Tabs Bar */}
      <div className="sticky top-14 z-20 border-b border-zinc-200/80 bg-stone-50/95 px-4 pt-3 pb-3 backdrop-blur-md dark:border-zinc-800/80 dark:bg-zinc-950/95">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-5 w-5 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            inputMode="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              viewMode === "artist"
                ? "Filtrar artistas pelo nome..."
                : viewMode === "genre"
                  ? "Filtrar gêneros..."
                  : "Buscar por título, artista, gênero ou tom..."
            }
            aria-label="Buscar cifras"
            className="h-12 w-full rounded-xl border border-zinc-300 bg-white pr-11 pl-11 text-sm shadow-xs outline-none transition focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 dark:border-zinc-800 dark:bg-zinc-900"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Limpar busca"
              className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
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
            Cifras ({effectiveTotal})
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
        {/* Optional Audio Calibration Feature on Home */}
        {!audioCalibration && !calibrationCardDismissed ? (
          <div className="flex items-start justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/8 p-3.5 dark:bg-emerald-950/30">
            <div className="flex min-w-0 items-start gap-2.5">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600/15 text-emerald-700 dark:text-emerald-300">
                <Sliders className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                  Calibrar microfone e instrumento{" "}
                  <span className="font-normal text-zinc-500 dark:text-zinc-400">
                    (Opcional)
                  </span>
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-400">
                  Ajusta o ruído da sala e a captação do seu aparelho em 15s para
                  mais precisão no BPM dinâmico e no modo Ouvir.
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCalibrationModal(true)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-500 active:scale-95"
                  >
                    Calibrar agora
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCalibrationCardDismissed(true);
                      saveGlobalViewerPrefs({ calibrationCardDismissed: true });
                    }}
                    className="inline-flex h-8 items-center rounded-lg px-2 text-xs font-semibold text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                  >
                    Agora não
                  </button>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setCalibrationCardDismissed(true);
                saveGlobalViewerPrefs({ calibrationCardDismissed: true });
              }}
              aria-label="Dispensar aviso de calibração"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-200/60 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowCalibrationModal(true)}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[11px] font-semibold transition active:scale-95 ${
                audioCalibration
                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-zinc-200 bg-white text-zinc-600 hover:border-emerald-500/40 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
              }`}
            >
              {audioCalibration ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Áudio calibrado ({audioCalibration.noiseFloorDb} dB)
                </>
              ) : (
                <>
                  <Sliders className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  Calibrar áudio (opcional)
                </>
              )}
            </button>
          </div>
        )}

        {activeTab === "songs" ? (
          <>
            {/* Simplified 3-way filter switcher */}
            {facets.totalSongs > 0 && (
              <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-zinc-200 bg-white p-1 dark:border-zinc-800 dark:bg-zinc-900">
                <button
                  type="button"
                  onClick={() => setViewMode("flat")}
                  className={`flex h-10 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition ${
                    viewMode === "flat"
                      ? "bg-orange-600 text-white shadow-xs"
                      : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
                  }`}
                >
                  <LayoutList className="h-3.5 w-3.5" />
                  Todas
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("artist")}
                  className={`flex h-10 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition ${
                    viewMode === "artist"
                      ? "bg-orange-600 text-white shadow-xs"
                      : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
                  }`}
                >
                  <User className="h-3.5 w-3.5" />
                  Por Artista
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("genre")}
                  className={`flex h-10 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-semibold transition ${
                    viewMode === "genre"
                      ? "bg-orange-600 text-white shadow-xs"
                      : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
                  }`}
                >
                  <Tag className="h-3.5 w-3.5" />
                  Por Gênero
                </button>
              </div>
            )}

            {/* MODE 1: FLAT LIST */}
            {viewMode === "flat" && (
              <>
                {loadingSongs ? (
                  <div className="flex items-center justify-center gap-2 py-12 text-sm text-zinc-500">
                    <Loader2 className="h-5 w-5 animate-spin text-orange-500" />
                    Buscando cifras...
                  </div>
                ) : displayedFlatSongs.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-zinc-300 bg-white/60 p-8 text-center dark:border-zinc-800 dark:bg-zinc-900/40">
                    <Music2 className="mx-auto h-8 w-8 text-zinc-400" />
                    <p className="mt-3 font-semibold">Nenhuma cifra encontrada</p>
                    <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                      {query
                        ? "Tente outro termo ou importe uma nova cifra."
                        : "Importe sua primeira cifra do Cifra Club ou cole em texto bruto."}
                    </p>
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                      {query && (
                        <button
                          type="button"
                          onClick={() => setQuery("")}
                          className="inline-flex h-11 items-center gap-2 rounded-xl border border-zinc-300 px-4 text-sm font-bold dark:border-zinc-700"
                        >
                          Limpar busca
                        </button>
                      )}
                      <Link
                        href="/importar"
                        className="inline-flex h-11 items-center gap-2 rounded-xl bg-orange-600 px-5 text-sm font-bold text-white shadow-xs transition hover:bg-orange-500"
                      >
                        <Download className="h-4 w-4" />
                        Importar Cifra
                      </Link>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="space-y-2.5">
                      {displayedFlatSongs.map((s) => renderSongCard(s))}
                    </div>

                    {!allLoadedLocally && hasMore && (
                      <div className="pt-2">
                        <button
                          type="button"
                          disabled={loadingMore}
                          onClick={handleLoadMoreFlat}
                          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-white text-sm font-bold text-zinc-800 shadow-xs transition hover:border-orange-500/50 hover:text-orange-600 active:scale-[0.99] disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                        >
                          {loadingMore ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin text-orange-500" />
                              Carregando mais...
                            </>
                          ) : (
                            <>
                              <ChevronDown className="h-4 w-4 text-orange-500" />
                              Carregar mais cifras ({displayedFlatSongs.length} de{" "}
                              {effectiveTotal})
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </>
            )}

            {/* MODE 2: ARTIST DROPDOWN / ACCORDION LIST */}
            {viewMode === "artist" && (
              <div className="space-y-2">
                <p className="px-1 text-xs text-zinc-500 dark:text-zinc-400">
                  {allArtists.length}{" "}
                  {allArtists.length === 1 ? "artista" : "artistas"} · toque para
                  abrir ou recolher as cifras
                </p>

                {allArtists.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-zinc-300 bg-white/60 p-6 text-center dark:border-zinc-800 dark:bg-zinc-900/40">
                    <p className="text-sm font-semibold">
                      Nenhum artista encontrado para &ldquo;{query}&rdquo;
                    </p>
                    <button
                      type="button"
                      onClick={() => setViewMode("flat")}
                      className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-xl bg-orange-600 px-4 text-xs font-bold text-white"
                    >
                      <Search className="h-3.5 w-3.5" />
                      Buscar &ldquo;{query}&rdquo; em todas as cifras
                    </button>
                  </div>
                ) : (
                  allArtists.map(({ name: artistName, count }) => {
                    const isOpen = expandedArtists.has(artistName);
                    const entry = artistCache[artistName];

                    return (
                      <section
                        key={artistName}
                        className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xs dark:border-zinc-800 dark:bg-zinc-900/60"
                      >
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() => toggleArtistDropdown(artistName)}
                          className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-zinc-50 active:bg-zinc-100 dark:hover:bg-zinc-800/60"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition ${
                                isOpen
                                  ? "bg-orange-600 text-white"
                                  : "bg-orange-500/12 text-orange-600 dark:text-orange-400"
                              }`}
                            >
                              <User className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <h2 className="truncate text-sm font-bold sm:text-base">
                                {artistName}
                              </h2>
                              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                                {count} {count === 1 ? "cifra" : "cifras"}
                              </p>
                            </div>
                          </div>
                          <ChevronDown
                            className={`h-5 w-5 shrink-0 text-zinc-400 transition-transform duration-200 ${
                              isOpen ? "rotate-180 text-orange-500" : ""
                            }`}
                          />
                        </button>

                        {isOpen && (
                          <div className="space-y-2 border-t border-zinc-200/80 bg-stone-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-950/60">
                            {!entry || entry.loading ? (
                              <div className="flex items-center justify-center gap-2 py-5 text-xs text-zinc-500">
                                <Loader2 className="h-4 w-4 animate-spin text-orange-500" />
                                Carregando cifras de {artistName}...
                              </div>
                            ) : entry.songs.length === 0 ? (
                              <p className="py-4 text-center text-xs text-zinc-500">
                                Nenhuma cifra carregada.
                              </p>
                            ) : (
                              <>
                                {entry.songs.map((song) =>
                                  renderSongCard(song, { artist: artistName })
                                )}
                                {entry.hasMore && (
                                  <button
                                    type="button"
                                    disabled={entry.loadingMore}
                                    onClick={() =>
                                      loadBucketSongs(
                                        "artist",
                                        artistName,
                                        entry.songs.length
                                      )
                                    }
                                    className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-300 bg-white text-xs font-bold text-zinc-700 hover:border-orange-500/50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                                  >
                                    {entry.loadingMore ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-500" />
                                    ) : (
                                      <ChevronDown className="h-3.5 w-3.5 text-orange-500" />
                                    )}
                                    Carregar mais de {artistName} (
                                    {entry.songs.length}/{entry.total})
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        )}
                      </section>
                    );
                  })
                )}
              </div>
            )}

            {/* MODE 3: GENRE DROPDOWN / ACCORDION LIST */}
            {viewMode === "genre" && (
              <div className="space-y-2">
                <p className="px-1 text-xs text-zinc-500 dark:text-zinc-400">
                  {allGenres.length}{" "}
                  {allGenres.length === 1 ? "gênero" : "gêneros"} · toque para
                  abrir ou recolher as cifras
                </p>

                {allGenres.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-zinc-300 bg-white/60 p-6 text-center dark:border-zinc-800 dark:bg-zinc-900/40">
                    <p className="text-sm font-semibold">
                      Nenhum gênero encontrado para &ldquo;{query}&rdquo;
                    </p>
                    <button
                      type="button"
                      onClick={() => setViewMode("flat")}
                      className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-xl bg-orange-600 px-4 text-xs font-bold text-white"
                    >
                      <Search className="h-3.5 w-3.5" />
                      Buscar &ldquo;{query}&rdquo; em todas as cifras
                    </button>
                  </div>
                ) : (
                  allGenres.map(({ name: genreName, count }) => {
                    const isOpen = expandedGenres.has(genreName);
                    const entry = genreCache[genreName];

                    return (
                      <section
                        key={genreName}
                        className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xs dark:border-zinc-800 dark:bg-zinc-900/60"
                      >
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() => toggleGenreDropdown(genreName)}
                          className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-zinc-50 active:bg-zinc-100 dark:hover:bg-zinc-800/60"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition ${
                                isOpen
                                  ? "bg-orange-600 text-white"
                                  : "bg-orange-500/12 text-orange-600 dark:text-orange-400"
                              }`}
                            >
                              <Tag className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <h2 className="truncate text-sm font-bold sm:text-base">
                                {genreName}
                              </h2>
                              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                                {count} {count === 1 ? "cifra" : "cifras"}
                              </p>
                            </div>
                          </div>
                          <ChevronDown
                            className={`h-5 w-5 shrink-0 text-zinc-400 transition-transform duration-200 ${
                              isOpen ? "rotate-180 text-orange-500" : ""
                            }`}
                          />
                        </button>

                        {isOpen && (
                          <div className="space-y-2 border-t border-zinc-200/80 bg-stone-50/70 p-2.5 dark:border-zinc-800 dark:bg-zinc-950/60">
                            {!entry || entry.loading ? (
                              <div className="flex items-center justify-center gap-2 py-5 text-xs text-zinc-500">
                                <Loader2 className="h-4 w-4 animate-spin text-orange-500" />
                                Carregando cifras de {genreName}...
                              </div>
                            ) : entry.songs.length === 0 ? (
                              <p className="py-4 text-center text-xs text-zinc-500">
                                Nenhuma cifra carregada.
                              </p>
                            ) : (
                              <>
                                {entry.songs.map((song) =>
                                  renderSongCard(song, { genre: genreName })
                                )}
                                {entry.hasMore && (
                                  <button
                                    type="button"
                                    disabled={entry.loadingMore}
                                    onClick={() =>
                                      loadBucketSongs(
                                        "genre",
                                        genreName,
                                        entry.songs.length
                                      )
                                    }
                                    className="flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-300 bg-white text-xs font-bold text-zinc-700 hover:border-orange-500/50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                                  >
                                    {entry.loadingMore ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin text-orange-500" />
                                    ) : (
                                      <ChevronDown className="h-3.5 w-3.5 text-orange-500" />
                                    )}
                                    Carregar mais de {genreName} (
                                    {entry.songs.length}/{entry.total})
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        )}
                      </section>
                    );
                  })
                )}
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
                  Organize suas músicas na ordem do ensaio ou da roda de violão —
                  salvo localmente neste dispositivo.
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

      {/* Optional Guided Audio Calibration Modal */}
      <AudioCalibrationModal
        open={showCalibrationModal}
        onClose={() => setShowCalibrationModal(false)}
        onSaved={(profile) => {
          setAudioCalibration(profile);
          showToast(
            profile
              ? "Calibração de áudio salva neste dispositivo!"
              : "Calibração restaurada para o padrão."
          );
        }}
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
