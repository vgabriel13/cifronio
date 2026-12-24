import fs from "fs";
import path from "path";
import crypto from "crypto";
import { revalidateTag, unstable_cache } from "next/cache";
import type {
  CatalogFacets,
  ContentBlock,
  PaginatedSongsResult,
  Playlist,
  PlaylistSongItem,
  PlaylistWithSongs,
  Song,
  SongNavMode,
  SongNavQueue,
  SongSummary,
} from "@/lib/types";
import type { SongVsPreset } from "@/lib/vs/types";
import { buildSongSlug } from "@/lib/slug";
import { normalizeGenre } from "@/lib/music/genres";
import {
  getEquivalentHarmonicFieldKeys,
  rankRelatedSongs,
  type SuggestedSong,
} from "@/lib/music/harmonicField";
import {
  getSupabaseAdminClient,
  getSupabaseServerClient,
  isSupabaseConfigured,
} from "@/lib/supabase/server";
import { sanitizeSearchQuery } from "@/lib/security/validation";
import { createInitialSeedData, type LocalStoreData } from "@/lib/data/seed";

const LOCAL_DATA_FILE = path.join(process.cwd(), ".cifronio-local-data.json");

let memoryFallbackStore: LocalStoreData | null = null;

const FACETS_CACHE_TTL_MS = 5 * 60 * 1000;
let cachedFacets: { value: CatalogFacets; expiresAt: number } | null = null;

export function invalidateCatalogFacetsCache(): void {
  cachedFacets = null;
}

const CACHE_REVALIDATE_SECONDS = 300;

function safeRevalidateTag(tag: string): void {
  try {
    revalidateTag(tag);
  } catch {
    // Ignore outside Next.js server request context (e.g. Vitest / CLI scripts)
  }
}

async function cachedSupabaseCall<T>(
  keyParts: string[],
  tags: string[],
  revalidate: number,
  fn: () => Promise<T>
): Promise<T> {
  try {
    const cached = unstable_cache(fn, keyParts, { tags, revalidate });
    return await cached();
  } catch {
    // Fallback when running outside Next.js server cache context (e.g. Vitest / CLI)
    return fn();
  }
}

export function getStorageMode(): "supabase" | "local" {
  return isSupabaseConfigured() ? "supabase" : "local";
}

function readLocalStore(): LocalStoreData {
  try {
    if (fs.existsSync(LOCAL_DATA_FILE)) {
      const raw = fs.readFileSync(LOCAL_DATA_FILE, "utf-8");
      const parsed = JSON.parse(raw) as LocalStoreData;
      memoryFallbackStore = parsed;
      return parsed;
    }
  } catch {
    // Fall back to in-memory store if FS is read-only (e.g. serverless without env)
  }

  if (!memoryFallbackStore) {
    memoryFallbackStore = createInitialSeedData();
    writeLocalStore(memoryFallbackStore);
  }
  return memoryFallbackStore;
}

function writeLocalStore(data: LocalStoreData): void {
  memoryFallbackStore = data;
  try {
    fs.writeFileSync(LOCAL_DATA_FILE, JSON.stringify(data, null, 2), "utf-8");
  } catch {
    // Read-only filesystem fallback — stays in memory
  }
}

const SONG_SUMMARY_COLUMNS =
  "id, slug, title, artist, genre, original_key, capo, created_at";

function toSongSummary(song: Partial<Song> & { id: string; slug: string; title: string; artist: string }): SongSummary {
  return {
    id: song.id,
    slug: song.slug,
    title: song.title,
    artist: song.artist,
    genre: normalizeGenre(song.genre),
    original_key: song.original_key || "C",
    capo: Number(song.capo ?? 0),
    created_at: song.created_at || new Date().toISOString(),
  };
}

export interface SongFilterOptions {
  q?: string;
  genre?: string;
  artist?: string;
  limit?: number;
  offset?: number;
}

export async function listSongsPaginated(
  queryOrFilter?: string | SongFilterOptions
): Promise<PaginatedSongsResult> {
  const supabase = getSupabaseServerClient();
  const filter: SongFilterOptions =
    typeof queryOrFilter === "string"
      ? { q: queryOrFilter }
      : queryOrFilter ?? {};

  const q = filter.q?.trim() ?? "";
  const genre = filter.genre?.trim() ?? "";
  const artist = filter.artist?.trim() ?? "";
  const limit = Math.max(1, Math.min(200, Number(filter.limit) || 60));
  const offset = Math.max(0, Number(filter.offset) || 0);

  if (supabase) {
    let req = supabase
      .from("songs")
      .select(SONG_SUMMARY_COLUMNS, { count: "exact" })
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);

    if (genre && genre !== "Todos") {
      req = req.ilike("genre", genre);
    }

    if (artist && artist !== "Todos") {
      req = req.ilike("artist", artist);
    }

    if (q) {
      const escaped = sanitizeSearchQuery(q);
      if (escaped) {
        req = req.or(
          `title.ilike.%${escaped}%,artist.ilike.%${escaped}%,genre.ilike.%${escaped}%,original_key.ilike.${escaped}%`
        );
      }
    }

    const { data, count, error } = await req;
    if (error) throw new Error(error.message);

    const rows = ((data ?? []) as SongSummary[]).map((s) => toSongSummary(s));
    const total = count ?? rows.length;

    return {
      songs: rows,
      total,
      limit,
      offset,
      hasMore: offset + rows.length < total,
    };
  }

  const store = readLocalStore();
  let songs = [...store.songs]
    .map((s) => toSongSummary(s))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));

  if (genre && genre !== "Todos") {
    const gLower = genre.toLowerCase();
    songs = songs.filter((s) => s.genre.toLowerCase() === gLower);
  }

  if (artist && artist !== "Todos") {
    const aLower = artist.toLowerCase();
    songs = songs.filter((s) => s.artist.toLowerCase() === aLower);
  }

  if (q) {
    const lower = q.toLowerCase();
    songs = songs.filter(
      (s) =>
        s.title.toLowerCase().includes(lower) ||
        s.artist.toLowerCase().includes(lower) ||
        s.genre.toLowerCase().includes(lower) ||
        s.original_key.toLowerCase() === lower ||
        s.original_key.toLowerCase().startsWith(lower)
    );
  }

  const total = songs.length;
  const page = songs.slice(offset, offset + limit);

  return {
    songs: page,
    total,
    limit,
    offset,
    hasMore: offset + page.length < total,
  };
}

export async function listSongs(
  queryOrFilter?: string | SongFilterOptions
): Promise<SongSummary[]> {
  const result = await listSongsPaginated(queryOrFilter);
  return result.songs;
}

/**
 * Fetches aggregated genre/artist facets (via SQL RPC when available, with a
 * 5-minute in-memory cache and paginated fallback) without loading content_blocks.
 */
export async function getCatalogFacets(): Promise<CatalogFacets> {
  const supabase = getSupabaseServerClient();

  if (supabase) {
    if (cachedFacets && Date.now() < cachedFacets.expiresAt) {
      return cachedFacets.value;
    }

    const result = await cachedSupabaseCall(
      ["catalog-facets-v1"],
      ["catalog-facets", "songs"],
      CACHE_REVALIDATE_SECONDS,
      async () => {
        const genreMap = new Map<string, number>();
        const artistGenreMap = new Map<
          string,
          { artist: string; genre: string; count: number }
        >();
        let totalSongs = 0;

        const addEntry = (
          rawGenre?: string | null,
          rawArtist?: string | null,
          count = 1
        ) => {
          const n = Number(count) || 0;
          if (n <= 0) return;
          const genre = normalizeGenre(rawGenre);
          const artist =
            (rawArtist ?? "Artista Desconhecido").trim() ||
            "Artista Desconhecido";
          totalSongs += n;
          genreMap.set(genre, (genreMap.get(genre) ?? 0) + n);
          const key = `${genre.toLowerCase()}::${artist.toLowerCase()}`;
          const existing = artistGenreMap.get(key);
          if (existing) {
            existing.count += n;
          } else {
            artistGenreMap.set(key, { artist, genre, count: n });
          }
        };

        const { data: rpcData, error: rpcError } = await supabase.rpc(
          "get_catalog_facets"
        );

        if (!rpcError && Array.isArray(rpcData)) {
          for (const row of rpcData as Array<{
            genre?: string | null;
            artist?: string | null;
            song_count?: number | string | null;
          }>) {
            addEntry(row.genre, row.artist, Number(row.song_count) || 0);
          }
        } else {
          let offset = 0;
          const pageSize = 1000;
          while (offset < 50000) {
            const { data, error } = await supabase
              .from("songs")
              .select("genre, artist")
              .order("id", { ascending: true })
              .range(offset, offset + pageSize - 1);

            if (error) throw new Error(error.message);
            if (!data || data.length === 0) break;

            for (const row of data as Array<{ genre?: string; artist?: string }>) {
              addEntry(row.genre, row.artist, 1);
            }

            if (data.length < pageSize) break;
            offset += pageSize;
          }
        }

        const genres = Array.from(genreMap.entries())
          .map(([name, count]) => ({ name, count }))
          .sort((a, b) =>
            b.count !== a.count
              ? b.count - a.count
              : a.name.localeCompare(b.name, "pt-BR")
          );

        const artistsByGenre = Array.from(artistGenreMap.values()).sort((a, b) =>
          b.count !== a.count
            ? b.count - a.count
            : a.artist.localeCompare(b.artist, "pt-BR")
        );

        return {
          totalSongs,
          genres,
          artistsByGenre,
        } satisfies CatalogFacets;
      }
    );

    cachedFacets = {
      value: result,
      expiresAt: Date.now() + FACETS_CACHE_TTL_MS,
    };
    return result;
  }

  const store = readLocalStore();
  const pairs = store.songs.map((s) => ({
    genre: normalizeGenre(s.genre),
    artist: s.artist.trim(),
  }));

  const genreMap = new Map<string, number>();
  const artistGenreMap = new Map<string, { artist: string; genre: string; count: number }>();

  for (const p of pairs) {
    genreMap.set(p.genre, (genreMap.get(p.genre) ?? 0) + 1);
    const key = `${p.genre.toLowerCase()}::${p.artist.toLowerCase()}`;
    const existing = artistGenreMap.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      artistGenreMap.set(key, { artist: p.artist, genre: p.genre, count: 1 });
    }
  }

  const genres = Array.from(genreMap.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) =>
      b.count !== a.count ? b.count - a.count : a.name.localeCompare(b.name, "pt-BR")
    );

  const artistsByGenre = Array.from(artistGenreMap.values()).sort((a, b) =>
    b.count !== a.count
      ? b.count - a.count
      : a.artist.localeCompare(b.artist, "pt-BR")
  );

  return {
    totalSongs: pairs.length,
    genres,
    artistsByGenre,
  };
}

function buildNavQueueFromList(
  mode: "artist" | "genre",
  label: string,
  list: SongSummary[],
  currentSongId: string,
  queryParam: string
): SongNavQueue | null {
  if (list.length <= 1) return null;
  const idx = list.findIndex((s) => s.id === currentSongId);
  if (idx === -1) return null;

  const prevSong = idx > 0 ? list[idx - 1] : null;
  const nextSong = idx < list.length - 1 ? list[idx + 1] : null;

  return {
    mode,
    label,
    currentIndex: idx,
    total: list.length,
    prev: prevSong
      ? {
          slug: prevSong.slug,
          title: prevSong.title,
          artist: prevSong.artist,
          original_key: prevSong.original_key,
          href: `/cifra/${prevSong.slug}?${queryParam}`,
        }
      : null,
    next: nextSong
      ? {
          slug: nextSong.slug,
          title: nextSong.title,
          artist: nextSong.artist,
          original_key: nextSong.original_key,
          href: `/cifra/${nextSong.slug}?${queryParam}`,
        }
      : null,
  };
}

export interface SongCompanionData {
  suggestions: SuggestedSong[];
  queues: Partial<Record<SongNavMode, SongNavQueue>>;
  defaultNavMode: SongNavMode | null;
}

/**
 * Fetches lightweight SongSummary slices (never content_blocks) to power:
 * 1. End-of-song smart suggestions (same artist / same genre / same harmonic field)
 * 2. Continuous prev/next passing queues within the same Artist, Genre, or Playlist.
 */
export async function getSongCompanionData(
  song: Song,
  options?: {
    playlist?: PlaylistWithSongs | null;
    preferredMode?: SongNavMode | null;
  }
): Promise<SongCompanionData> {
  const supabase = getSupabaseServerClient();
  const normalizedGenre = normalizeGenre(song.genre);
  const equivalentKeys = getEquivalentHarmonicFieldKeys(song.original_key);

  let sameArtistSongs: SongSummary[] = [];
  let sameGenreSongs: SongSummary[] = [];
  let sameHarmonicSongs: SongSummary[] = [];

  if (supabase) {
    const fetched = await cachedSupabaseCall(
      [
        "song-companion-v1",
        song.id,
        song.artist.toLowerCase(),
        normalizedGenre.toLowerCase(),
        song.original_key,
      ],
      ["songs"],
      CACHE_REVALIDATE_SECONDS,
      async () => {
        const [artistRes, genreRes, keyRes] = await Promise.all([
          supabase
            .from("songs")
            .select(SONG_SUMMARY_COLUMNS)
            .ilike("artist", song.artist)
            .order("title", { ascending: true })
            .limit(80),
          supabase
            .from("songs")
            .select(SONG_SUMMARY_COLUMNS)
            .ilike("genre", normalizedGenre)
            .order("artist", { ascending: true })
            .order("title", { ascending: true })
            .limit(120),
          equivalentKeys.length > 0
            ? supabase
                .from("songs")
                .select(SONG_SUMMARY_COLUMNS)
                .in("original_key", equivalentKeys)
                .order("created_at", { ascending: false })
                .limit(40)
            : Promise.resolve({ data: [] as SongSummary[], error: null }),
        ]);

        return {
          sameArtistSongs: ((artistRes.data ?? []) as SongSummary[]).map(toSongSummary),
          sameGenreSongs: ((genreRes.data ?? []) as SongSummary[]).map(toSongSummary),
          sameHarmonicSongs: ((keyRes.data ?? []) as SongSummary[]).map(toSongSummary),
        };
      }
    );

    sameArtistSongs = fetched.sameArtistSongs;
    sameGenreSongs = fetched.sameGenreSongs;
    sameHarmonicSongs = fetched.sameHarmonicSongs;
  } else {
    const all = readLocalStore().songs.map(toSongSummary);
    const aLower = song.artist.trim().toLowerCase();
    const gLower = normalizedGenre.toLowerCase();
    const keySet = new Set(equivalentKeys.map((k) => k.toLowerCase()));

    sameArtistSongs = all
      .filter((s) => s.artist.trim().toLowerCase() === aLower)
      .sort((a, b) => a.title.localeCompare(b.title, "pt-BR"));

    sameGenreSongs = all
      .filter((s) => s.genre.toLowerCase() === gLower)
      .sort((a, b) => {
        const cmp = a.artist.localeCompare(b.artist, "pt-BR");
        return cmp !== 0 ? cmp : a.title.localeCompare(b.title, "pt-BR");
      });

    sameHarmonicSongs = all.filter((s) =>
      keySet.has(s.original_key.trim().toLowerCase())
    );
  }

  // Merge unique candidates for suggestion ranking
  const candidateMap = new Map<string, SongSummary>();
  for (const list of [sameArtistSongs, sameGenreSongs, sameHarmonicSongs]) {
    for (const item of list) {
      if (item.id !== song.id && !candidateMap.has(item.id)) {
        candidateMap.set(item.id, item);
      }
    }
  }

  const suggestions = rankRelatedSongs(
    toSongSummary(song),
    Array.from(candidateMap.values()),
    8
  );

  // Build available continuous navigation queues
  const queues: Partial<Record<SongNavMode, SongNavQueue>> = {};

  if (options?.playlist && options.playlist.songs.length > 1) {
    const pl = options.playlist;
    const plIdx = pl.songs.findIndex((it) => it.song_id === song.id);
    if (plIdx !== -1) {
      const prevIt = plIdx > 0 ? pl.songs[plIdx - 1] : null;
      const nextIt = plIdx < pl.songs.length - 1 ? pl.songs[plIdx + 1] : null;
      queues.playlist = {
        mode: "playlist",
        label: pl.name,
        currentIndex: plIdx,
        total: pl.songs.length,
        prev: prevIt
          ? {
              slug: prevIt.song.slug,
              title: prevIt.song.title,
              artist: prevIt.song.artist,
              original_key: prevIt.song.original_key,
              href: `/cifra/${prevIt.song.slug}?playlist=${pl.id}`,
            }
          : null,
        next: nextIt
          ? {
              slug: nextIt.song.slug,
              title: nextIt.song.title,
              artist: nextIt.song.artist,
              original_key: nextIt.song.original_key,
              href: `/cifra/${nextIt.song.slug}?playlist=${pl.id}`,
            }
          : null,
      };
    }
  }

  const artistQueue = buildNavQueueFromList(
    "artist",
    song.artist,
    sameArtistSongs,
    song.id,
    `artist=${encodeURIComponent(song.artist)}`
  );
  if (artistQueue) queues.artist = artistQueue;

  const genreQueue = buildNavQueueFromList(
    "genre",
    normalizedGenre,
    sameGenreSongs,
    song.id,
    `genre=${encodeURIComponent(normalizedGenre)}`
  );
  if (genreQueue) queues.genre = genreQueue;

  let defaultNavMode: SongNavMode | null = null;
  if (options?.preferredMode && queues[options.preferredMode]) {
    defaultNavMode = options.preferredMode;
  } else if (queues.playlist) {
    defaultNavMode = "playlist";
  } else if (queues.artist) {
    defaultNavMode = "artist";
  } else if (queues.genre) {
    defaultNavMode = "genre";
  }

  return {
    suggestions,
    queues,
    defaultNavMode,
  };
}

export async function getSongBySlug(slug: string): Promise<Song | null> {
  const supabase = getSupabaseServerClient();

  if (supabase) {
    return cachedSupabaseCall(
      ["song-by-slug-v1", slug],
      ["songs", `song:${slug}`],
      CACHE_REVALIDATE_SECONDS,
      async () => {
        const { data, error } = await supabase
          .from("songs")
          .select("*")
          .eq("slug", slug)
          .maybeSingle();

        if (error) throw new Error(error.message);
        return (data as Song | null) ?? null;
      }
    );
  }

  const store = readLocalStore();
  return store.songs.find((s) => s.slug === slug) ?? null;
}

export async function getSongById(id: string): Promise<Song | null> {
  const supabase = getSupabaseServerClient();

  if (supabase) {
    const { data, error } = await supabase
      .from("songs")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (error) throw new Error(error.message);
    return (data as Song | null) ?? null;
  }

  const store = readLocalStore();
  return store.songs.find((s) => s.id === id) ?? null;
}

export interface CreateSongInput {
  title: string;
  artist: string;
  genre?: string;
  original_key: string;
  capo?: number;
  source_url?: string | null;
  content_blocks: ContentBlock[];
  vs_config?: SongVsPreset | null;
  slug?: string;
}

export async function createSong(input: CreateSongInput): Promise<Song> {
  const baseSlug = input.slug?.trim() || buildSongSlug(input.artist, input.title);
  const normalizedGenre = normalizeGenre(input.genre);
  const supabase = getSupabaseAdminClient();

  if (supabase) {
    let candidateSlug = baseSlug;
    for (let attempt = 0; attempt < 10; attempt++) {
      const { data: existing } = await supabase
        .from("songs")
        .select("id")
        .eq("slug", candidateSlug)
        .maybeSingle();

      if (!existing) break;
      candidateSlug = `${baseSlug}-${attempt + 2}`;
    }

    const insertPayload: Record<string, unknown> = {
      slug: candidateSlug,
      title: input.title.trim(),
      artist: input.artist.trim(),
      genre: normalizedGenre,
      original_key: input.original_key.trim() || "C",
      capo: Math.max(0, Math.min(12, Number(input.capo) || 0)),
      source_url: input.source_url || null,
      content_blocks: input.content_blocks,
    };
    if (input.vs_config !== undefined) {
      insertPayload.vs_config = input.vs_config;
    }

    const { data, error } = await supabase
      .from("songs")
      .insert(insertPayload)
      .select("*")
      .single();

    if (error) throw new Error(error.message);
    invalidateCatalogFacetsCache();
    safeRevalidateTag("songs");
    safeRevalidateTag("catalog-facets");
    return data as Song;
  }

  const store = readLocalStore();
  let candidateSlug = baseSlug;
  let counter = 2;
  while (store.songs.some((s) => s.slug === candidateSlug)) {
    candidateSlug = `${baseSlug}-${counter++}`;
  }

  const song: Song = {
    id: crypto.randomUUID(),
    slug: candidateSlug,
    title: input.title.trim(),
    artist: input.artist.trim(),
    genre: normalizedGenre,
    original_key: input.original_key.trim() || "C",
    capo: Math.max(0, Math.min(12, Number(input.capo) || 0)),
    source_url: input.source_url || null,
    content_blocks: input.content_blocks,
    ...(input.vs_config !== undefined ? { vs_config: input.vs_config } : {}),
    created_at: new Date().toISOString(),
  };

  store.songs.unshift(song);
  writeLocalStore(store);
  return song;
}

export async function updateSong(
  id: string,
  patch: {
    title?: string;
    artist?: string;
    genre?: string;
    original_key?: string;
    capo?: number;
    content_blocks?: ContentBlock[];
    vs_config?: SongVsPreset | null;
  }
): Promise<Song | null> {
  const supabase = getSupabaseAdminClient();

  if (supabase) {
    const payload: Record<string, string | number | ContentBlock[] | SongVsPreset | null> = {};
    if (patch.title !== undefined) payload.title = patch.title.trim();
    if (patch.artist !== undefined) payload.artist = patch.artist.trim();
    if (patch.genre !== undefined) payload.genre = normalizeGenre(patch.genre);
    if (patch.original_key !== undefined)
      payload.original_key = patch.original_key.trim();
    if (patch.capo !== undefined)
      payload.capo = Math.max(0, Math.min(12, Number(patch.capo) || 0));
    if (patch.content_blocks !== undefined)
      payload.content_blocks = patch.content_blocks;
    if (patch.vs_config !== undefined)
      payload.vs_config = patch.vs_config;

    const { data, error } = await supabase
      .from("songs")
      .update(payload)
      .eq("id", id)
      .select("*")
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (data) {
      invalidateCatalogFacetsCache();
      safeRevalidateTag("songs");
      safeRevalidateTag("catalog-facets");
      if ((data as Song).slug) safeRevalidateTag(`song:${(data as Song).slug}`);
    }
    return (data as Song | null) ?? null;
  }

  const store = readLocalStore();
  const song = store.songs.find((s) => s.id === id);
  if (!song) return null;
  if (patch.title !== undefined) song.title = patch.title.trim();
  if (patch.artist !== undefined) song.artist = patch.artist.trim();
  if (patch.genre !== undefined) song.genre = normalizeGenre(patch.genre);
  if (patch.original_key !== undefined)
    song.original_key = patch.original_key.trim();
  if (patch.capo !== undefined)
    song.capo = Math.max(0, Math.min(12, Number(patch.capo) || 0));
  if (patch.content_blocks !== undefined)
    song.content_blocks = patch.content_blocks;
  if (patch.vs_config !== undefined)
    song.vs_config = patch.vs_config;
  writeLocalStore(store);
  return song;
}

export async function deleteSong(id: string): Promise<boolean> {
  const supabase = getSupabaseAdminClient();

  if (supabase) {
    const { error } = await supabase.from("songs").delete().eq("id", id);
    if (error) throw new Error(error.message);
    invalidateCatalogFacetsCache();
    safeRevalidateTag("songs");
    safeRevalidateTag("catalog-facets");
    return true;
  }

  const store = readLocalStore();
  const before = store.songs.length;
  store.songs = store.songs.filter((s) => s.id !== id);
  store.playlist_songs = store.playlist_songs.filter((ps) => ps.song_id !== id);
  writeLocalStore(store);
  return store.songs.length < before;
}

export async function listPlaylists(): Promise<Playlist[]> {
  const supabase = getSupabaseServerClient();

  if (supabase) {
    return cachedSupabaseCall(
      ["playlists-list-v1"],
      ["playlists"],
      CACHE_REVALIDATE_SECONDS,
      async () => {
        const { data: playlists, error } = await supabase
          .from("playlists")
          .select("*, playlist_songs(count)")
          .order("created_at", { ascending: false });

        if (error) throw new Error(error.message);

        return (playlists ?? []).map((p: Record<string, unknown>) => {
          const counts = p.playlist_songs as Array<{ count: number }> | undefined;
          return {
            id: String(p.id),
            name: String(p.name),
            description: String(p.description ?? ""),
            created_at: String(p.created_at),
            song_count: counts?.[0]?.count ?? 0,
          };
        });
      }
    );
  }

  const store = readLocalStore();
  return [...store.playlists]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((p) => ({
      ...p,
      song_count: store.playlist_songs.filter((ps) => ps.playlist_id === p.id)
        .length,
    }));
}

export async function getPlaylistWithSongs(
  id: string
): Promise<PlaylistWithSongs | null> {
  const supabase = getSupabaseServerClient();

  if (supabase) {
    const { data: playlist, error: pErr } = await supabase
      .from("playlists")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (pErr) throw new Error(pErr.message);
    if (!playlist) return null;

    const { data: items, error: iErr } = await supabase
      .from("playlist_songs")
      .select(
        `id, playlist_id, song_id, transpose_semitones, position, song:songs(${SONG_SUMMARY_COLUMNS})`
      )
      .eq("playlist_id", id)
      .order("position", { ascending: true });

    if (iErr) throw new Error(iErr.message);

    const formatted: PlaylistSongItem[] = (items ?? [])
      .filter((row: Record<string, unknown>) => Boolean(row.song))
      .map((row: Record<string, unknown>) => ({
        id: String(row.id),
        playlist_id: String(row.playlist_id),
        song_id: String(row.song_id),
        transpose_semitones: Number(row.transpose_semitones ?? 0),
        position: Number(row.position ?? 0),
        song: toSongSummary(row.song as SongSummary),
      }));

    return {
      ...(playlist as Playlist),
      song_count: formatted.length,
      songs: formatted,
    };
  }

  const store = readLocalStore();
  const playlist = store.playlists.find((p) => p.id === id);
  if (!playlist) return null;

  const songsById = new Map(store.songs.map((s) => [s.id, s]));
  const items: PlaylistSongItem[] = store.playlist_songs
    .filter((ps) => ps.playlist_id === id && songsById.has(ps.song_id))
    .sort((a, b) => a.position - b.position)
    .map((ps) => ({
      id: ps.id,
      playlist_id: ps.playlist_id,
      song_id: ps.song_id,
      transpose_semitones: ps.transpose_semitones,
      position: ps.position,
      song: toSongSummary(songsById.get(ps.song_id)!),
    }));

  return {
    ...playlist,
    song_count: items.length,
    songs: items,
  };
}

export async function createPlaylist(
  name: string,
  description = ""
): Promise<Playlist> {
  const supabase = getSupabaseAdminClient();

  if (supabase) {
    const { data, error } = await supabase
      .from("playlists")
      .insert({ name: name.trim(), description: description.trim() })
      .select("*")
      .single();

    if (error) throw new Error(error.message);
    safeRevalidateTag("playlists");
    return { ...(data as Playlist), song_count: 0 };
  }

  const store = readLocalStore();
  const playlist: Playlist = {
    id: crypto.randomUUID(),
    name: name.trim(),
    description: description.trim(),
    created_at: new Date().toISOString(),
    song_count: 0,
  };
  store.playlists.unshift(playlist);
  writeLocalStore(store);
  return playlist;
}

export async function updatePlaylist(
  id: string,
  patch: { name?: string; description?: string }
): Promise<Playlist | null> {
  const supabase = getSupabaseAdminClient();

  if (supabase) {
    const updatePayload: Record<string, string> = {};
    if (patch.name !== undefined) updatePayload.name = patch.name.trim();
    if (patch.description !== undefined)
      updatePayload.description = patch.description.trim();

    const { data, error } = await supabase
      .from("playlists")
      .update(updatePayload)
      .eq("id", id)
      .select("*")
      .maybeSingle();

    if (error) throw new Error(error.message);
    if (data) safeRevalidateTag("playlists");
    return (data as Playlist | null) ?? null;
  }

  const store = readLocalStore();
  const playlist = store.playlists.find((p) => p.id === id);
  if (!playlist) return null;
  if (patch.name !== undefined) playlist.name = patch.name.trim();
  if (patch.description !== undefined)
    playlist.description = patch.description.trim();
  writeLocalStore(store);
  return playlist;
}

export async function deletePlaylist(id: string): Promise<boolean> {
  const supabase = getSupabaseAdminClient();

  if (supabase) {
    const { error } = await supabase.from("playlists").delete().eq("id", id);
    if (error) throw new Error(error.message);
    safeRevalidateTag("playlists");
    return true;
  }

  const store = readLocalStore();
  const before = store.playlists.length;
  store.playlists = store.playlists.filter((p) => p.id !== id);
  store.playlist_songs = store.playlist_songs.filter(
    (ps) => ps.playlist_id !== id
  );
  writeLocalStore(store);
  return store.playlists.length < before;
}

export async function addSongToPlaylist(
  playlistId: string,
  songId: string,
  transposeSemitones = 0
): Promise<{ alreadyExists: boolean }> {
  const clampedSemitones = Math.max(-11, Math.min(11, transposeSemitones));
  const supabase = getSupabaseAdminClient();

  if (supabase) {
    const { data: existing } = await supabase
      .from("playlist_songs")
      .select("id")
      .eq("playlist_id", playlistId)
      .eq("song_id", songId)
      .maybeSingle();

    if (existing) {
      await supabase
        .from("playlist_songs")
        .update({ transpose_semitones: clampedSemitones })
        .eq("id", existing.id);
      return { alreadyExists: true };
    }

    const { data: lastRow } = await supabase
      .from("playlist_songs")
      .select("position")
      .eq("playlist_id", playlistId)
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle();

    const nextPos = lastRow ? Number(lastRow.position) + 1 : 0;

    const { error } = await supabase.from("playlist_songs").insert({
      playlist_id: playlistId,
      song_id: songId,
      transpose_semitones: clampedSemitones,
      position: nextPos,
    });

    if (error) throw new Error(error.message);
    safeRevalidateTag("playlists");
    return { alreadyExists: false };
  }

  const store = readLocalStore();
  const existing = store.playlist_songs.find(
    (ps) => ps.playlist_id === playlistId && ps.song_id === songId
  );

  if (existing) {
    existing.transpose_semitones = clampedSemitones;
    writeLocalStore(store);
    return { alreadyExists: true };
  }

  const currentItems = store.playlist_songs.filter(
    (ps) => ps.playlist_id === playlistId
  );
  const maxPos = currentItems.reduce(
    (max, item) => Math.max(max, item.position),
    -1
  );

  store.playlist_songs.push({
    id: crypto.randomUUID(),
    playlist_id: playlistId,
    song_id: songId,
    transpose_semitones: clampedSemitones,
    position: maxPos + 1,
    created_at: new Date().toISOString(),
  });
  writeLocalStore(store);
  return { alreadyExists: false };
}

export async function updatePlaylistSongTranspose(
  playlistId: string,
  songId: string,
  transposeSemitones: number
): Promise<boolean> {
  const clamped = Math.max(-11, Math.min(11, transposeSemitones));
  const supabase = getSupabaseAdminClient();

  if (supabase) {
    const { error } = await supabase
      .from("playlist_songs")
      .update({ transpose_semitones: clamped })
      .eq("playlist_id", playlistId)
      .eq("song_id", songId);

    if (error) throw new Error(error.message);
    return true;
  }

  const store = readLocalStore();
  const item = store.playlist_songs.find(
    (ps) => ps.playlist_id === playlistId && ps.song_id === songId
  );
  if (!item) return false;
  item.transpose_semitones = clamped;
  writeLocalStore(store);
  return true;
}

export async function reorderPlaylistSongs(
  playlistId: string,
  orderedSongIds: string[]
): Promise<boolean> {
  const supabase = getSupabaseAdminClient();

  if (supabase) {
    for (let idx = 0; idx < orderedSongIds.length; idx++) {
      const { error } = await supabase
        .from("playlist_songs")
        .update({ position: idx })
        .eq("playlist_id", playlistId)
        .eq("song_id", orderedSongIds[idx]);
      if (error) throw new Error(error.message);
    }
    return true;
  }

  const store = readLocalStore();
  const orderMap = new Map(orderedSongIds.map((id, idx) => [id, idx]));
  for (const ps of store.playlist_songs) {
    if (ps.playlist_id === playlistId && orderMap.has(ps.song_id)) {
      ps.position = orderMap.get(ps.song_id)!;
    }
  }
  writeLocalStore(store);
  return true;
}

export async function removeSongFromPlaylist(
  playlistId: string,
  songId: string
): Promise<boolean> {
  const supabase = getSupabaseAdminClient();

  if (supabase) {
    const { error } = await supabase
      .from("playlist_songs")
      .delete()
      .eq("playlist_id", playlistId)
      .eq("song_id", songId);
    if (error) throw new Error(error.message);
    safeRevalidateTag("playlists");
    return true;
  }

  const store = readLocalStore();
  const before = store.playlist_songs.length;
  store.playlist_songs = store.playlist_songs.filter(
    (ps) => !(ps.playlist_id === playlistId && ps.song_id === songId)
  );
  writeLocalStore(store);
  return store.playlist_songs.length < before;
}
