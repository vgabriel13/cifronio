import type {
  AccidentalPreference,
  Playlist,
  PlaylistSongItem,
  PlaylistWithSongs,
  SongSummary,
} from "@/lib/types";
import type { SongVsPreset } from "@/lib/vs/types";

const PLAYLISTS_KEY = "cifronio:local:playlists:v1";
const DELETED_PLAYLISTS_KEY = "cifronio:local:deleted_playlists:v1";
const SONG_MEMORY_KEY = "cifronio:local:song_memory:v1";
const VIEWER_PREFS_KEY = "cifronio:local:viewer_prefs:v1";
const AUDIO_CALIBRATION_KEY = "cifronio:local:audio_calibration:v1";
const STORE_EVENT = "cifronio:local-store-changed";

export type AudioExecutionProfile = "strum" | "fingerstyle" | "noisy";

export interface AudioCalibrationProfile {
  /** Measured quiet room RMS floor (e.g. 0.008..0.035) */
  noiseFloorRms: number;
  /** Average quiet room floor in dB across musical band (e.g. -65..-45) */
  noiseFloorDb: number;
  /** 12-bin average ambient pitch-class leakage in quiet room (for spectral subtraction) */
  ambientChromaFloor: number[];
  /** Typical instrument strumming RMS measured during chord calibration */
  instrumentRms: number;
  /** Low-frequency MEMS mic compensation multiplier (1.0 = flat, up to 1.8 = boosts weak bass strings like E2) */
  bassCompensation: number;
  /** Estimated guitar tuning offset in cents (-40..+40) */
  tuningOffsetCents: number;
  /** Preferred execution mode */
  executionProfile: AudioExecutionProfile;
  calibratedAt: string;
}

export type ScrollSpeedSetting =
  | "dynamic"
  | 0.25
  | 0.5
  | 0.75
  | 1
  | 1.25
  | 1.5
  | 1.75
  | 2;

export interface SongMemoryEntry {
  semitones: number;
  accidentalPref?: AccidentalPreference;
  scrollSpeed?: ScrollSpeedSetting;
  vsConfig?: SongVsPreset;
  updatedAt: string;
}

export interface GlobalViewerPrefs {
  fontSizePx?: number;
  userFontOverride?: boolean;
  wrapToFit?: boolean;
  calibrationCardDismissed?: boolean;
  executionProfile?: AudioExecutionProfile;
}

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function generateLocalId(prefix = "local"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function notifyStoreChange(): void {
  if (!isBrowser()) return;
  try {
    window.dispatchEvent(new CustomEvent(STORE_EVENT));
  } catch {
    // Ignore dispatch issues in restricted environments
  }
}

export function subscribeLocalStore(listener: () => void): () => void {
  if (!isBrowser()) return () => {};
  const onStorage = (e: StorageEvent) => {
    if (
      !e.key ||
      e.key === PLAYLISTS_KEY ||
      e.key === SONG_MEMORY_KEY ||
      e.key === VIEWER_PREFS_KEY ||
      e.key === AUDIO_CALIBRATION_KEY
    ) {
      listener();
    }
  };
  window.addEventListener(STORE_EVENT, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(STORE_EVENT, listener);
    window.removeEventListener("storage", onStorage);
  };
}

function readRawPlaylists(): PlaylistWithSongs[] {
  if (!isBrowser()) return [];
  try {
    const raw = window.localStorage.getItem(PLAYLISTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is PlaylistWithSongs => Boolean(item && typeof item.id === "string"))
      .map((pl) => ({
        ...pl,
        description: typeof pl.description === "string" ? pl.description : "",
        songs: Array.isArray(pl.songs) ? pl.songs : [],
        song_count: Array.isArray(pl.songs) ? pl.songs.length : 0,
      }));
  } catch {
    return [];
  }
}

function writeRawPlaylists(playlists: PlaylistWithSongs[]): void {
  if (!isBrowser()) return;
  try {
    const normalized = playlists.map((pl) => ({
      ...pl,
      song_count: pl.songs.length,
    }));
    window.localStorage.setItem(PLAYLISTS_KEY, JSON.stringify(normalized));
    notifyStoreChange();
  } catch (err) {
    console.error("[localUserStore] Failed to persist playlists:", err);
  }
}

export function listLocalPlaylists(): Playlist[] {
  return readRawPlaylists().map((pl) => ({
    id: pl.id,
    name: pl.name,
    description: pl.description,
    created_at: pl.created_at,
    song_count: pl.songs.length,
  }));
}

export function listLocalPlaylistsWithSongs(): PlaylistWithSongs[] {
  return readRawPlaylists();
}

export function getLocalPlaylistById(id: string): PlaylistWithSongs | null {
  const found = readRawPlaylists().find((pl) => pl.id === id);
  if (!found) return null;
  return {
    ...found,
    songs: [...found.songs].sort((a, b) => a.position - b.position),
    song_count: found.songs.length,
  };
}

export function createLocalPlaylist(
  name: string,
  description = ""
): PlaylistWithSongs {
  const cleanName = name.trim();
  if (!cleanName) {
    throw new Error("Nome do repertório é obrigatório.");
  }
  const created: PlaylistWithSongs = {
    id: generateLocalId("local-pl"),
    name: cleanName,
    description: description.trim(),
    created_at: new Date().toISOString(),
    song_count: 0,
    songs: [],
  };
  const existing = readRawPlaylists();
  writeRawPlaylists([created, ...existing]);
  return created;
}

/**
 * Ensures a server/public playlist can be edited locally on the device
 * by importing a local editable copy under the same id if not yet present.
 */
export function ensureLocalEditablePlaylist(
  source: PlaylistWithSongs
): PlaylistWithSongs {
  const existing = readRawPlaylists();
  const found = existing.find((pl) => pl.id === source.id);
  if (found) return found;
  const copy: PlaylistWithSongs = {
    ...source,
    songs: [...source.songs],
    song_count: source.songs.length,
  };
  writeRawPlaylists([copy, ...existing]);
  return copy;
}

export function updateLocalPlaylist(
  id: string,
  patch: { name?: string; description?: string },
  fallback?: Playlist
): PlaylistWithSongs | null {
  const existing = readRawPlaylists();
  const idx = existing.findIndex((pl) => pl.id === id);

  if (idx === -1) {
    if (!fallback) return null;
    const copy: PlaylistWithSongs = {
      id: fallback.id,
      name: patch.name?.trim() || fallback.name,
      description:
        patch.description !== undefined
          ? patch.description.trim()
          : fallback.description,
      created_at: fallback.created_at,
      song_count: 0,
      songs: [],
    };
    writeRawPlaylists([copy, ...existing]);
    return copy;
  }

  const target = existing[idx];
  const updated: PlaylistWithSongs = {
    ...target,
    name: patch.name !== undefined ? patch.name.trim() || target.name : target.name,
    description:
      patch.description !== undefined ? patch.description.trim() : target.description,
  };
  existing[idx] = updated;
  writeRawPlaylists(existing);
  return updated;
}

function readDeletedPlaylistIds(): Set<string> {
  if (!isBrowser()) return new Set();
  try {
    const raw = window.localStorage.getItem(DELETED_PLAYLISTS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((x): x is string => typeof x === "string")) : new Set();
  } catch {
    return new Set();
  }
}

export function deleteLocalPlaylist(id: string): boolean {
  const existing = readRawPlaylists();
  const next = existing.filter((pl) => pl.id !== id);
  const removedLocal = next.length !== existing.length;
  if (removedLocal) {
    writeRawPlaylists(next);
  }
  if (!id.startsWith("local-")) {
    if (isBrowser()) {
      const deleted = readDeletedPlaylistIds();
      deleted.add(id);
      window.localStorage.setItem(DELETED_PLAYLISTS_KEY, JSON.stringify(Array.from(deleted)));
      notifyStoreChange();
    }
    return true;
  }
  return removedLocal;
}

export function addSongToLocalPlaylist(
  playlistId: string,
  song: SongSummary,
  transposeSemitones = 0,
  fallbackPlaylist?: PlaylistWithSongs
): PlaylistWithSongs | null {
  const existing = readRawPlaylists();
  let idx = existing.findIndex((pl) => pl.id === playlistId);

  if (idx === -1 && fallbackPlaylist) {
    existing.unshift({
      ...fallbackPlaylist,
      songs: [...fallbackPlaylist.songs],
      song_count: fallbackPlaylist.songs.length,
    });
    idx = 0;
  }

  if (idx === -1) return null;

  const target = existing[idx];
  const alreadyIdx = target.songs.findIndex((item) => item.song_id === song.id);
  const clampedSemitones = Math.max(-11, Math.min(11, Math.round(transposeSemitones)));

  if (alreadyIdx !== -1) {
    target.songs[alreadyIdx] = {
      ...target.songs[alreadyIdx],
      transpose_semitones: clampedSemitones,
      song,
    };
  } else {
    const newItem: PlaylistSongItem = {
      id: generateLocalId("pls"),
      playlist_id: playlistId,
      song_id: song.id,
      transpose_semitones: clampedSemitones,
      position: target.songs.length,
      song,
    };
    target.songs = [...target.songs, newItem];
  }

  target.song_count = target.songs.length;
  existing[idx] = { ...target };
  writeRawPlaylists(existing);
  return existing[idx];
}

export function removeSongFromLocalPlaylist(
  playlistId: string,
  songId: string,
  fallbackPlaylist?: PlaylistWithSongs
): PlaylistWithSongs | null {
  const existing = readRawPlaylists();
  let idx = existing.findIndex((pl) => pl.id === playlistId);
  if (idx === -1 && fallbackPlaylist) {
    existing.unshift({
      ...fallbackPlaylist,
      songs: [...fallbackPlaylist.songs],
      song_count: fallbackPlaylist.songs.length,
    });
    idx = 0;
  }
  if (idx === -1) return null;

  const target = existing[idx];
  const filtered = target.songs
    .filter((it) => it.song_id !== songId)
    .map((it, position) => ({ ...it, position }));
  const updated: PlaylistWithSongs = {
    ...target,
    songs: filtered,
    song_count: filtered.length,
  };
  existing[idx] = updated;
  writeRawPlaylists(existing);
  return updated;
}

export function reorderLocalPlaylistSongs(
  playlistId: string,
  orderedSongIds: string[],
  fallbackPlaylist?: PlaylistWithSongs
): PlaylistWithSongs | null {
  const existing = readRawPlaylists();
  let idx = existing.findIndex((pl) => pl.id === playlistId);
  if (idx === -1 && fallbackPlaylist) {
    existing.unshift({
      ...fallbackPlaylist,
      songs: [...fallbackPlaylist.songs],
      song_count: fallbackPlaylist.songs.length,
    });
    idx = 0;
  }
  if (idx === -1) return null;

  const target = existing[idx];
  const byId = new Map(target.songs.map((s) => [s.song_id, s]));
  const reordered: PlaylistSongItem[] = [];
  for (const id of orderedSongIds) {
    const item = byId.get(id);
    if (item) {
      reordered.push({ ...item, position: reordered.length });
      byId.delete(id);
    }
  }
  for (const leftover of byId.values()) {
    reordered.push({ ...leftover, position: reordered.length });
  }

  const updated: PlaylistWithSongs = {
    ...target,
    songs: reordered,
    song_count: reordered.length,
  };
  existing[idx] = updated;
  writeRawPlaylists(existing);
  return updated;
}

export function updateLocalPlaylistSongTranspose(
  playlistId: string,
  songId: string,
  transposeSemitones: number,
  fallbackPlaylist?: PlaylistWithSongs
): PlaylistWithSongs | null {
  const existing = readRawPlaylists();
  let idx = existing.findIndex((pl) => pl.id === playlistId);
  if (idx === -1 && fallbackPlaylist) {
    existing.unshift({
      ...fallbackPlaylist,
      songs: [...fallbackPlaylist.songs],
      song_count: fallbackPlaylist.songs.length,
    });
    idx = 0;
  }
  if (idx === -1) return null;

  const clamped = Math.max(-11, Math.min(11, Math.round(transposeSemitones)));
  const target = existing[idx];
  const updatedSongs = target.songs.map((it) =>
    it.song_id === songId ? { ...it, transpose_semitones: clamped } : it
  );
  const updated: PlaylistWithSongs = {
    ...target,
    songs: updatedSongs,
    song_count: updatedSongs.length,
  };
  existing[idx] = updated;
  writeRawPlaylists(existing);
  return updated;
}

/**
 * Merges local device playlists with any server-seeded playlists (local overrides by id).
 */
export function mergePlaylists(
  localPlaylists: Playlist[],
  serverPlaylists: Playlist[]
): Playlist[] {
  const deleted = readDeletedPlaylistIds();
  const map = new Map<string, Playlist>();
  for (const pl of localPlaylists) {
    map.set(pl.id, pl);
  }
  for (const pl of serverPlaylists) {
    if (!deleted.has(pl.id) && !map.has(pl.id)) {
      map.set(pl.id, pl);
    }
  }
  return Array.from(map.values()).sort((a, b) =>
    (b.created_at || "").localeCompare(a.created_at || "")
  );
}

// =============================================================================
// Per-Song Local Memory (key, accidentals, scroll speed) & Global Viewer Prefs
// =============================================================================

function readSongMemoryMap(): Record<string, SongMemoryEntry> {
  if (!isBrowser()) return {};
  try {
    const raw = window.localStorage.getItem(SONG_MEMORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function getSongMemory(songId: string): SongMemoryEntry | null {
  const map = readSongMemoryMap();
  return map[songId] ?? null;
}

export function saveSongMemory(
  songId: string,
  patch: Partial<Omit<SongMemoryEntry, "updatedAt">>
): void {
  if (!isBrowser() || !songId) return;
  try {
    const map = readSongMemoryMap();
    const prev = map[songId] ?? { semitones: 0, updatedAt: "" };
    map[songId] = {
      ...prev,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    // Keep at most 400 most recently updated songs to keep localStorage lightweight
    const entries = Object.entries(map);
    if (entries.length > 400) {
      entries.sort((a, b) =>
        (b[1].updatedAt || "").localeCompare(a[1].updatedAt || "")
      );
      const trimmed = Object.fromEntries(entries.slice(0, 400));
      window.localStorage.setItem(SONG_MEMORY_KEY, JSON.stringify(trimmed));
    } else {
      window.localStorage.setItem(SONG_MEMORY_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore quota errors
  }
}

export function getGlobalViewerPrefs(): GlobalViewerPrefs {
  if (!isBrowser()) return {};
  try {
    const raw = window.localStorage.getItem(VIEWER_PREFS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveGlobalViewerPrefs(patch: GlobalViewerPrefs): void {
  if (!isBrowser()) return;
  try {
    const prev = getGlobalViewerPrefs();
    window.localStorage.setItem(
      VIEWER_PREFS_KEY,
      JSON.stringify({ ...prev, ...patch })
    );
    notifyStoreChange();
  } catch {
    // Ignore quota errors
  }
}

export function getAudioCalibration(): AudioCalibrationProfile | null {
  if (!isBrowser()) return null;
  try {
    const raw = window.localStorage.getItem(AUDIO_CALIBRATION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.noiseFloorRms !== "number") return null;
    return parsed as AudioCalibrationProfile;
  } catch {
    return null;
  }
}

export function saveAudioCalibration(profile: AudioCalibrationProfile): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.setItem(AUDIO_CALIBRATION_KEY, JSON.stringify(profile));
    notifyStoreChange();
  } catch {
    // Ignore quota errors
  }
}

export function clearAudioCalibration(): void {
  if (!isBrowser()) return;
  try {
    window.localStorage.removeItem(AUDIO_CALIBRATION_KEY);
    notifyStoreChange();
  } catch {
    // Ignore errors
  }
}

// =============================================================================
// Portable JSON Backup Export / Import (Playlists + Per-Song Key Memory)
// =============================================================================

export interface PlaylistsBackupPayload {
  version: 1;
  exportedAt: string;
  playlists: PlaylistWithSongs[];
  songMemory: Record<string, SongMemoryEntry>;
}

/**
 * Pure parser and validator for Cifrônio local playlist backup JSON files.
 * Clamps transpose values to -11..11 and rejects invalid structures with a
 * user-friendly Portuguese error message.
 */
export function parsePlaylistsBackupJson(rawJson: string): {
  playlists: PlaylistWithSongs[];
  songMemory: Record<string, SongMemoryEntry>;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("Arquivo inválido: não é um JSON válido.");
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Formato de backup inválido.");
  }

  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.playlists)) {
    throw new Error("Backup inválido: lista de repertórios ausente.");
  }

  const playlists: PlaylistWithSongs[] = [];
  for (const rawPl of obj.playlists) {
    if (!rawPl || typeof rawPl !== "object") continue;
    const pl = rawPl as Record<string, unknown>;
    const id = typeof pl.id === "string" && pl.id.trim() ? pl.id.trim() : "";
    const name =
      typeof pl.name === "string" && pl.name.trim() ? pl.name.trim().slice(0, 100) : "";
    if (!id || !name) continue;

    const rawSongs = Array.isArray(pl.songs) ? pl.songs : [];
    const songs: PlaylistSongItem[] = [];
    for (let i = 0; i < rawSongs.length; i++) {
      const rawItem = rawSongs[i];
      if (!rawItem || typeof rawItem !== "object") continue;
      const item = rawItem as Record<string, unknown>;
      const song = item.song as SongSummary | undefined;
      if (!song || typeof song !== "object" || typeof song.id !== "string" || typeof song.slug !== "string") {
        continue;
      }
      const rawSemi = Number(item.transpose_semitones);
      const clampedSemi = Number.isFinite(rawSemi)
        ? Math.max(-11, Math.min(11, Math.round(rawSemi)))
        : 0;
      const songId = typeof item.song_id === "string" && item.song_id ? item.song_id : song.id;

      songs.push({
        id:
          typeof item.id === "string" && item.id.trim()
            ? item.id.trim()
            : `pls-imp-${songs.length}`,
        playlist_id: id,
        song_id: songId,
        transpose_semitones: clampedSemi,
        position: songs.length,
        song: {
          id: song.id,
          slug: song.slug,
          title: typeof song.title === "string" ? song.title : song.slug,
          artist: typeof song.artist === "string" ? song.artist : "Artista",
          genre: typeof song.genre === "string" ? song.genre : "Outros",
          original_key: typeof song.original_key === "string" ? song.original_key : "C",
          capo: Number.isFinite(Number(song.capo))
            ? Math.max(0, Math.min(12, Math.round(Number(song.capo))))
            : 0,
          created_at:
            typeof song.created_at === "string"
              ? song.created_at
              : new Date().toISOString(),
        },
      });
    }

    playlists.push({
      id,
      name,
      description:
        typeof pl.description === "string" ? pl.description.trim().slice(0, 300) : "",
      created_at:
        typeof pl.created_at === "string" && pl.created_at
          ? pl.created_at
          : new Date().toISOString(),
      song_count: songs.length,
      songs,
    });
  }

  const songMemory: Record<string, SongMemoryEntry> = {};
  if (obj.songMemory && typeof obj.songMemory === "object" && !Array.isArray(obj.songMemory)) {
    for (const [songId, rawEntry] of Object.entries(
      obj.songMemory as Record<string, unknown>
    )) {
      if (!songId || !rawEntry || typeof rawEntry !== "object") continue;
      const e = rawEntry as Record<string, unknown>;
      const rawSemi = Number(e.semitones);
      const semitones = Number.isFinite(rawSemi)
        ? Math.max(-11, Math.min(11, Math.round(rawSemi)))
        : 0;
      const entry: SongMemoryEntry = {
        semitones,
        updatedAt:
          typeof e.updatedAt === "string" && e.updatedAt
            ? e.updatedAt
            : new Date().toISOString(),
      };
      if (e.accidentalPref === "sharp" || e.accidentalPref === "flat") {
        entry.accidentalPref = e.accidentalPref;
      }
      if (e.scrollSpeed === "dynamic" || typeof e.scrollSpeed === "number") {
        entry.scrollSpeed = e.scrollSpeed as ScrollSpeedSetting;
      }
      songMemory[songId] = entry;
    }
  }

  return { playlists, songMemory };
}

export function exportLocalPlaylistsBackup(): string {
  const payload: PlaylistsBackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    playlists: readRawPlaylists(),
    songMemory: readSongMemoryMap(),
  };
  return JSON.stringify(payload, null, 2);
}

export function importLocalPlaylistsBackup(rawJson: string): {
  importedPlaylists: number;
  importedSongMemories: number;
} {
  const parsed = parsePlaylistsBackupJson(rawJson);

  if (isBrowser()) {
    const existingPlaylists = readRawPlaylists();
    const byId = new Map<string, PlaylistWithSongs>();
    for (const pl of existingPlaylists) {
      byId.set(pl.id, pl);
    }
    for (const importedPl of parsed.playlists) {
      byId.set(importedPl.id, importedPl);
    }
    const mergedPlaylists = Array.from(byId.values()).sort((a, b) =>
      (b.created_at || "").localeCompare(a.created_at || "")
    );
    writeRawPlaylists(mergedPlaylists);

    const existingMemory = readSongMemoryMap();
    const mergedMemory: Record<string, SongMemoryEntry> = { ...existingMemory };
    for (const [songId, entry] of Object.entries(parsed.songMemory)) {
      const prev = mergedMemory[songId];
      if (!prev || (entry.updatedAt || "").localeCompare(prev.updatedAt || "") >= 0) {
        mergedMemory[songId] = entry;
      }
    }
    try {
      window.localStorage.setItem(SONG_MEMORY_KEY, JSON.stringify(mergedMemory));
      notifyStoreChange();
    } catch {
      // Ignore quota errors
    }
  }

  return {
    importedPlaylists: parsed.playlists.length,
    importedSongMemories: Object.keys(parsed.songMemory).length,
  };
}
