import type { SongSummary } from "@/lib/types";
import { normalizeSemitones } from "@/lib/music/transpose";

const NOTE_TO_PC: Record<string, number> = {
  C: 0,
  "B#": 0,
  "C#": 1,
  Db: 1,
  D: 2,
  "D#": 3,
  Eb: 3,
  E: 4,
  Fb: 4,
  F: 5,
  "E#": 5,
  "F#": 6,
  Gb: 6,
  G: 7,
  "G#": 8,
  Ab: 8,
  A: 9,
  "A#": 10,
  Bb: 10,
  B: 11,
  Cb: 11,
};

const MAJOR_LABELS = [
  "C",
  "Db",
  "D",
  "Eb",
  "E",
  "F",
  "F#",
  "G",
  "Ab",
  "A",
  "Bb",
  "B",
] as const;

const RELATIVE_MINOR_LABELS = [
  "Am",
  "Bbm",
  "Bm",
  "Cm",
  "C#m",
  "Dm",
  "D#m",
  "Em",
  "Fm",
  "F#m",
  "Gm",
  "G#m",
] as const;

export interface ParsedSongKey {
  rootPc: number;
  isMinor: boolean;
  /** Pitch class (0..11) of the parent Major key (e.g. Am -> 0 [C], Em -> 7 [G]) */
  harmonicFieldPc: number;
  fieldLabel: string; // e.g. "C / Am" or "G / Em"
}

/**
 * Parses a song key (e.g. "G", "Em", "F#m", "Bb") and maps it to its
 * canonical diatonic harmonic field (Major key + its relative minor).
 */
export function parseSongHarmonicField(rawKey: string): ParsedSongKey | null {
  const cleaned = (rawKey ?? "").trim();
  const match = cleaned.match(/^([A-G](?:#|b)?)(m?)$/);
  if (!match) return null;

  const [, root, minorFlag] = match;
  const rootPc = NOTE_TO_PC[root];
  if (rootPc === undefined) return null;

  const isMinor = minorFlag === "m";
  // Relative major of a minor key is +3 semitones (e.g. A[9] + 3 = C[0], E[4] + 3 = G[7])
  const harmonicFieldPc = isMinor
    ? normalizeSemitones(rootPc + 3)
    : rootPc;

  return {
    rootPc,
    isMinor,
    harmonicFieldPc,
    fieldLabel: `${MAJOR_LABELS[harmonicFieldPc]} / ${RELATIVE_MINOR_LABELS[harmonicFieldPc]}`,
  };
}

/**
 * Returns all enharmonic key strings that belong to the same diatonic harmonic field
 * (both Major and relative minor spellings), useful for indexed DB filtering.
 */
export function getEquivalentHarmonicFieldKeys(rawKey: string): string[] {
  const parsed = parseSongHarmonicField(rawKey);
  if (!parsed) return [rawKey.trim()].filter(Boolean);

  const majorPc = parsed.harmonicFieldPc;
  const minorPc = normalizeSemitones(majorPc + 9); // -3 semitones

  const result = new Set<string>();
  for (const [note, pc] of Object.entries(NOTE_TO_PC)) {
    // Skip rare theoretical spellings like B#, Cb, E#, Fb
    if (note === "B#" || note === "Cb" || note === "E#" || note === "Fb") {
      continue;
    }
    if (pc === majorPc) result.add(note);
    if (pc === minorPc) result.add(`${note}m`);
  }

  return Array.from(result);
}

export type SuggestionReason =
  | "same_artist"
  | "same_genre"
  | "same_harmonic_field"
  | "neighbor_harmonic_field";

export interface SuggestedSong {
  song: SongSummary;
  score: number;
  reasons: SuggestionReason[];
  harmonicFieldLabel: string | null;
}

/**
 * Ranks candidate songs for "Próxima cifra sugerida" combining:
 * - Same harmonic field (exact key or relative major/minor)
 * - Same musical genre
 * - Same artist
 * - Circle-of-fifths adjacent harmonic field (smooth modulation)
 */
export function rankRelatedSongs(
  currentSong: Pick<SongSummary, "id" | "artist" | "genre" | "original_key">,
  candidates: SongSummary[],
  limit = 6
): SuggestedSong[] {
  const currentField = parseSongHarmonicField(currentSong.original_key);
  const currentArtist = currentSong.artist.trim().toLowerCase();
  const currentGenre = (currentSong.genre || "Outros").trim().toLowerCase();

  const scored: SuggestedSong[] = [];

  for (const candidate of candidates) {
    if (candidate.id === currentSong.id) continue;

    let score = 0;
    const reasons: SuggestionReason[] = [];

    const sameArtist =
      candidate.artist.trim().toLowerCase() === currentArtist;
    const sameGenre =
      (candidate.genre || "Outros").trim().toLowerCase() === currentGenre;

    const candField = parseSongHarmonicField(candidate.original_key);
    let sameHarmonicField = false;
    let neighborField = false;

    if (currentField && candField) {
      if (currentField.harmonicFieldPc === candField.harmonicFieldPc) {
        sameHarmonicField = true;
        // Slight preference for exact key over relative minor/major
        score += currentField.isMinor === candField.isMinor ? 42 : 36;
        reasons.push("same_harmonic_field");
      } else {
        // Circle of fifths neighbors (+7 or +5 semitones, e.g. C -> G or F)
        const diff = normalizeSemitones(
          candField.harmonicFieldPc - currentField.harmonicFieldPc
        );
        if (diff === 7 || diff === 5) {
          neighborField = true;
          score += 12;
          reasons.push("neighbor_harmonic_field");
        }
      }
    }

    if (sameGenre) {
      score += 34;
      reasons.push("same_genre");
    }

    if (sameArtist) {
      score += 30;
      reasons.push("same_artist");
    }

    if (score > 0 || sameArtist || sameGenre || sameHarmonicField || neighborField) {
      scored.push({
        song: candidate,
        score,
        reasons,
        harmonicFieldLabel: candField?.fieldLabel ?? null,
      });
    }
  }

  // Sort by highest composite affinity, diversifying slightly so we don't show only 1 artist
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.song.title.localeCompare(b.song.title, "pt-BR");
  });

  // Pick top results while ensuring variety (max 3 from same artist unless catalog is tiny)
  const picked: SuggestedSong[] = [];
  let sameArtistCount = 0;
  const overflow: SuggestedSong[] = [];

  for (const item of scored) {
    if (picked.length >= limit) break;
    const isSameArtist = item.reasons.includes("same_artist");
    if (isSameArtist && sameArtistCount >= 3) {
      overflow.push(item);
      continue;
    }
    if (isSameArtist) sameArtistCount++;
    picked.push(item);
  }

  for (const item of overflow) {
    if (picked.length >= limit) break;
    picked.push(item);
  }

  return picked;
}
