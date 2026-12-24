import type { SongVsPreset } from "@/lib/vs/types";

export type AccidentalPreference = "sharp" | "flat";

export interface ChordPosition {
  chord: string;
  charIndex: number;
}

export interface SectionBlock {
  type: "section";
  label: string;
}

export interface ChordsOnlyBlock {
  type: "chords_only";
  chords: string[];
}

export interface LyricLineBlock {
  type: "lyric_line";
  chords: ChordPosition[];
  lyric: string;
}

export type ContentBlock = SectionBlock | ChordsOnlyBlock | LyricLineBlock;

export interface Song {
  id: string;
  slug: string;
  title: string;
  artist: string;
  genre: string;
  original_key: string;
  capo: number;
  source_url: string | null;
  content_blocks: ContentBlock[];
  vs_config?: SongVsPreset | null;
  created_at: string;
}

export type SongSummary = Pick<
  Song,
  | "id"
  | "slug"
  | "title"
  | "artist"
  | "genre"
  | "original_key"
  | "capo"
  | "created_at"
>;

export interface CatalogFacets {
  totalSongs: number;
  genres: Array<{ name: string; count: number }>;
  artistsByGenre: Array<{ artist: string; genre: string; count: number }>;
}

export interface PaginatedSongsResult {
  songs: SongSummary[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

export type SongNavMode = "session" | "playlist" | "artist" | "genre";

export interface SongNavNeighborItem {
  slug: string;
  title: string;
  artist: string;
  original_key: string;
  href: string;
}

export interface SongNavQueue {
  mode: SongNavMode;
  label: string;
  currentIndex: number;
  total: number;
  prev: SongNavNeighborItem | null;
  next: SongNavNeighborItem | null;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  created_at: string;
  song_count?: number;
}

export interface PlaylistSongItem {
  id: string;
  playlist_id: string;
  song_id: string;
  transpose_semitones: number;
  position: number;
  song: SongSummary;
}

export interface PlaylistWithSongs extends Playlist {
  songs: PlaylistSongItem[];
}

export interface ExtractedCifra {
  title: string;
  artist: string;
  genre: string;
  original_key: string;
  capo: number;
  source_url: string | null;
  content_blocks: ContentBlock[];
  warnings?: string[];
}
