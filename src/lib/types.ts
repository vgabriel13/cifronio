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
  created_at: string;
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
  song: Song;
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
