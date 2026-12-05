import type { AccidentalPreference, ContentBlock } from "@/lib/types";

export const SHARP_NOTES = [
  "C",
  "C#",
  "D",
  "D#",
  "E",
  "F",
  "F#",
  "G",
  "G#",
  "A",
  "A#",
  "B",
] as const;

export const FLAT_NOTES = [
  "C",
  "Db",
  "D",
  "Eb",
  "E",
  "F",
  "Gb",
  "G",
  "Ab",
  "A",
  "Bb",
  "B",
] as const;

const NOTE_TO_SEMITONE: Record<string, number> = {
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

const FLAT_PREFERRED_KEYS = new Set([
  "F",
  "Bb",
  "Eb",
  "Ab",
  "Db",
  "Gb",
  "Dm",
  "Gm",
  "Cm",
  "Fm",
  "Bbm",
  "Ebm",
]);

export interface ParsedChord {
  root: string;
  quality: string;
  bass: string | null;
}

/**
 * Splits a chord suffix into quality + optional slash bass note,
 * ignoring slashes inside parentheses (e.g. "7(4/9)" is NOT a bass inversion,
 * while "11/F#" or "7(4/9)/G" has bass "F#" or "G").
 */
function splitBassOutsideParens(rest: string): {
  quality: string;
  bass: string | null;
} {
  let depth = 0;
  let lastSlashIdx = -1;

  for (let i = 0; i < rest.length; i++) {
    const ch = rest[i];
    if (ch === "(") depth++;
    else if (ch === ")" && depth > 0) depth--;
    else if (ch === "/" && depth === 0) lastSlashIdx = i;
  }

  if (lastSlashIdx === -1) {
    return { quality: rest, bass: null };
  }

  const candidateBass = rest.slice(lastSlashIdx + 1);
  if (/^[A-G][#b]?$/.test(candidateBass)) {
    return {
      quality: rest.slice(0, lastSlashIdx),
      bass: candidateBass,
    };
  }

  return { quality: rest, bass: null };
}

/**
 * Validates that the quality/extension portion of a chord contains only
 * recognized musical chord symbols (both Brazilian Cifra Club & international notation).
 */
const VALID_QUALITY_REGEX =
  /^(?:m|min|maj|M|dim|aug|sus|add|°|º|\+|-|\d+|7M|9M|[#b]\d+|\([0-9#b+\-/,Mmajdimaug\s]+\)|\/(?:9|11|13|6|7|5|4))*$/;

export function parseChord(rawChord: string): ParsedChord | null {
  const trimmed = rawChord.trim();
  if (!trimmed) return null;

  const rootMatch = trimmed.match(/^([A-G](?:#|b)?)(.*)$/);
  if (!rootMatch) return null;

  const [, root, rest] = rootMatch;
  if (!(root in NOTE_TO_SEMITONE)) return null;

  const { quality, bass } = splitBassOutsideParens(rest);

  // Reject random words that happen to start with A-G (e.g. "Amor", "Bela", "Casa", "De")
  if (quality.length > 0 && !VALID_QUALITY_REGEX.test(quality)) {
    return null;
  }

  // Guard balanced parentheses if present
  let depth = 0;
  for (const ch of quality) {
    if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth < 0) return null;
    }
  }
  if (depth !== 0) return null;

  return { root, quality, bass };
}

export function isValidChordToken(token: string): boolean {
  return parseChord(token) !== null;
}

export function normalizeSemitones(semitones: number): number {
  const mod = ((semitones % 12) + 12) % 12;
  return mod;
}

export function inferAccidentalPreference(key: string): AccidentalPreference {
  const cleaned = key.trim();
  if (cleaned.includes("b")) return "flat";
  if (cleaned.includes("#")) return "sharp";
  return FLAT_PREFERRED_KEYS.has(cleaned) ? "flat" : "sharp";
}

export function transposeNote(
  note: string,
  semitones: number,
  preference: AccidentalPreference = "sharp"
): string {
  const baseIndex = NOTE_TO_SEMITONE[note];
  if (baseIndex === undefined) return note;

  const targetIndex = normalizeSemitones(baseIndex + semitones);
  return preference === "flat"
    ? FLAT_NOTES[targetIndex]
    : SHARP_NOTES[targetIndex];
}

export function transposeChord(
  chord: string,
  semitones: number,
  preference: AccidentalPreference = "sharp"
): string {
  const parsed = parseChord(chord);
  if (!parsed) return chord;

  const newRoot = transposeNote(parsed.root, semitones, preference);
  const newBass = parsed.bass
    ? transposeNote(parsed.bass, semitones, preference)
    : null;

  return `${newRoot}${parsed.quality}${newBass ? `/${newBass}` : ""}`;
}

export function transposeKey(
  originalKey: string,
  semitones: number,
  preference: AccidentalPreference = "sharp"
): string {
  const trimmed = originalKey.trim();
  const match = trimmed.match(/^([A-G](?:#|b)?)(m?)$/);
  if (!match) return originalKey;

  const [, root, minor] = match;
  return `${transposeNote(root, semitones, preference)}${minor}`;
}

export function transposeBlocks(
  blocks: ContentBlock[],
  semitones: number,
  preference: AccidentalPreference = "sharp"
): ContentBlock[] {
  return blocks.map((block) => {
    if (block.type === "section") {
      return block;
    }
    if (block.type === "chords_only") {
      return {
        type: "chords_only",
        chords: block.chords.map((c) =>
          transposeChord(c, semitones, preference)
        ),
      };
    }
    return {
      type: "lyric_line",
      lyric: block.lyric,
      chords: block.chords.map((pos) => ({
        chord: transposeChord(pos.chord, semitones, preference),
        charIndex: pos.charIndex,
      })),
    };
  });
}

export function formatSemitoneDelta(semitones: number): string {
  if (semitones === 0) return "0";
  return semitones > 0 ? `+${semitones}` : `${semitones}`;
}
