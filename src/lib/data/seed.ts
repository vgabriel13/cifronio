import type { Playlist, Song } from "@/lib/types";

export interface LocalStoreData {
  songs: Song[];
  playlists: Playlist[];
  playlist_songs: Array<{
    id: string;
    playlist_id: string;
    song_id: string;
    transpose_semitones: number;
    position: number;
    created_at: string;
  }>;
}

export function createInitialSeedData(): LocalStoreData {
  const now = new Date().toISOString();

  const song1: Song = {
    id: "seed-song-1",
    slug: "roda-acustica-manha-de-violao",
    title: "Manhã de Violão (Exemplo)",
    artist: "Acústico Cifrônio",
    genre: "Samba",
    original_key: "G",
    capo: 0,
    source_url: null,
    created_at: now,
    content_blocks: [
      { type: "section", label: "Intro" },
      { type: "chords_only", chords: ["G", "D/F#", "Em7", "C9"] },
      { type: "section", label: "Primeira Parte" },
      {
        type: "lyric_line",
        chords: [
          { chord: "G", charIndex: 0 },
          { chord: "D/F#", charIndex: 18 },
        ],
        lyric: "Quando o sol nasce devagar na varanda",
      },
      {
        type: "lyric_line",
        chords: [
          { chord: "Em7", charIndex: 2 },
          { chord: "C9", charIndex: 20 },
        ],
        lyric: "O violão já chama a roda pra cantar",
      },
      {
        type: "lyric_line",
        chords: [
          { chord: "Am7", charIndex: 0 },
          { chord: "G/B", charIndex: 15 },
          { chord: "C9", charIndex: 28 },
          { chord: "D4", charIndex: 35 },
        ],
        lyric: "Cada acorde traz de volta a calma no olhar",
      },
      { type: "section", label: "Refrão" },
      {
        type: "lyric_line",
        chords: [
          { chord: "G", charIndex: 0 },
          { chord: "D/F#", charIndex: 17 },
        ],
        lyric: "Deixa o som levar o tempo sem ter pressa",
      },
      {
        type: "lyric_line",
        chords: [
          { chord: "Em7", charIndex: 0 },
          { chord: "C9", charIndex: 16 },
          { chord: "D", charIndex: 30 },
        ],
        lyric: "Nossa voz acende a noite inteira",
      },
    ],
  };

  const song2: Song = {
    id: "seed-song-2",
    slug: "mpb-brisa-do-mar",
    title: "Brisa do Mar (Exemplo MPB)",
    artist: "Trio da Praia",
    genre: "MPB",
    original_key: "D",
    capo: 0,
    source_url: null,
    created_at: now,
    content_blocks: [
      { type: "section", label: "Intro" },
      { type: "chords_only", chords: ["D7M", "G7M", "F#m7", "B7(9-)"] },
      { type: "section", label: "Estrofe" },
      {
        type: "lyric_line",
        chords: [
          { chord: "D7M", charIndex: 0 },
          { chord: "G7M", charIndex: 15 },
          { chord: "A7(4/9)", charIndex: 31 },
        ],
        lyric: "O mar reflete a lua cheia no horizonte",
      },
      {
        type: "lyric_line",
        chords: [
          { chord: "A#°", charIndex: 2 },
          { chord: "Bm7", charIndex: 16 },
          { chord: "Em7(5-)", charIndex: 29 },
        ],
        lyric: "E o vento traz o cheiro bom de maresia",
      },
      {
        type: "lyric_line",
        chords: [
          { chord: "A7(13-)", charIndex: 0 },
          { chord: "D7M", charIndex: 20 },
        ],
        lyric: "Fica mais um pouco até o dia",
      },
    ],
  };

  const song3: Song = {
    id: "seed-song-3",
    slug: "folk-estrada-aberta",
    title: "Estrada Aberta (Capo 2ª casa)",
    artist: "Projeto Acampamento",
    genre: "Folk",
    original_key: "Em",
    capo: 2,
    source_url: null,
    created_at: now,
    content_blocks: [
      { type: "section", label: "Intro" },
      { type: "chords_only", chords: ["Em7", "G", "D4", "A7(4)"] },
      { type: "section", label: "Verso" },
      {
        type: "lyric_line",
        chords: [
          { chord: "Em7", charIndex: 0 },
          { chord: "G", charIndex: 18 },
        ],
        lyric: "Pé na estrada e mochila pronta pra seguir",
      },
      {
        type: "lyric_line",
        chords: [
          { chord: "D11/F#", charIndex: 4 },
          { chord: "A7(4)", charIndex: 25 },
        ],
        lyric: "Qualquer destino vira casa se eu sorrir",
      },
      { type: "section", label: "Refrão" },
      {
        type: "lyric_line",
        chords: [
          { chord: "Cadd9", charIndex: 0 },
          { chord: "D", charIndex: 15 },
          { chord: "Em7", charIndex: 28 },
        ],
        lyric: "Canta alto que a fogueira já acendeu",
      },
    ],
  };

  const playlist1: Playlist = {
    id: "seed-playlist-1",
    name: "Roda de Violão — Sexta",
    description: "Repertório inicial de exemplo com tons ajustados.",
    created_at: now,
  };

  return {
    songs: [song1, song2, song3],
    playlists: [playlist1],
    playlist_songs: [
      {
        id: "seed-ps-1",
        playlist_id: playlist1.id,
        song_id: song1.id,
        transpose_semitones: 2,
        position: 0,
        created_at: now,
      },
      {
        id: "seed-ps-2",
        playlist_id: playlist1.id,
        song_id: song2.id,
        transpose_semitones: 0,
        position: 1,
        created_at: now,
      },
      {
        id: "seed-ps-3",
        playlist_id: playlist1.id,
        song_id: song3.id,
        transpose_semitones: -1,
        position: 2,
        created_at: now,
      },
    ],
  };
}
