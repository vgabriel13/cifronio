import { Chord, Note } from "@tonaljs/tonal";
import { normalizeSemitones, parseChord } from "@/lib/music/transpose";
import { buildChordTemplate } from "@/lib/audio/chordTemplates";
import type { BassDegree } from "@/lib/vs/types";

export interface NormalizedChordForTonal {
  symbol: string;
  root: string;
  bass: string | null;
}

export interface ResolvedChordNotes {
  symbol: string;
  rootPc: number;
  bassPc: number;
  pitchClasses: number[];
  bassMidi: number;
  rootMidi: number;
  thirdMidi: number;
  fifthMidi: number;
  fifthLowMidi: number;
  seventhMidi: number;
}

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

/**
 * Converts Brazilian chord notation (Cifra Club) into a Tonal.js-friendly symbol.
 * Examples:
 * - "C7M" -> "Cmaj7"
 * - "Bm7(5-)" / "Bm7(b5)" -> "Bm7b5"
 * - "F#º" / "F#°" -> "F#dim7"
 * - "A7(4/9)" -> "A9sus4"
 * - "G/B" -> symbol "G", bass "B"
 */
export function normalizeChordForTonal(
  rawChord: string
): NormalizedChordForTonal | null {
  const parsed = parseChord(rawChord);
  if (!parsed) return null;

  let q = parsed.quality.trim();

  // Order matters: replace compound Brazilian idioms first, and never double-suffix `sus4`.
  q = q
    .replace(/m7\(?5-\)?/gi, "m7b5")
    .replace(/m7\(?b5\)?/gi, "m7b5")
    .replace(/ø/g, "m7b5")
    .replace(/7M\(?9\)?/g, "maj9")
    .replace(/7M\(?#11\)?/g, "maj7#11")
    .replace(/7M/g, "maj7")
    .replace(/9M/g, "maj9")
    .replace(/7\(4\/9\)/g, "9sus4")
    .replace(/\(4\/9\)/g, "9sus4")
    .replace(/7\(4\)/g, "7sus4")
    .replace(/\(4\)/g, "sus4")
    .replace(/(?<!sus)4$/g, "sus4")
    .replace(/\(9-\)|\(b9\)/gi, "b9")
    .replace(/\(9\+\)|\(#9\)/gi, "#9")
    .replace(/\(13-\)|\(b13\)/gi, "b13")
    .replace(/\(13\)/g, "13")
    .replace(/\(11\+\)|\(#11\)/gi, "#11")
    .replace(/\(11\)/g, "11")
    .replace(/\(5-\)|\(b5\)/gi, "b5")
    .replace(/\(5\+\)|\(#5\)/gi, "#5")
    .replace(/5\+/g, "#5")
    .replace(/5-/g, "b5")
    .replace(/\(9\)/g, "add9")
    .replace(/\(6\)/g, "6")
    .replace(/\(7\)/g, "7")
    .replace(/[º°]/g, "dim7")
    .replace(/\+/g, "aug")
    .replace(/\(/g, "")
    .replace(/\)/g, "")
    .replace(/\s+/g, "");

  // Avoid invalid combinations like "79sus4" or "maj7add9"
  q = q
    .replace(/^79sus4$/, "9sus4")
    .replace(/^maj7add9$/, "maj9")
    .replace(/^m7add9$/, "m9")
    .replace(/^7add9$/, "9")
    .replace(/^madd9$/, "madd9");

  return {
    symbol: `${parsed.root}${q}`,
    root: parsed.root,
    bass: parsed.bass,
  };
}

function pcToMidiInRange(pc: number, minMidi: number, maxMidi: number): number {
  const normalized = normalizeSemitones(pc);
  for (let m = minMidi; m <= maxMidi; m++) {
    if (m % 12 === normalized) return m;
  }
  return minMidi + normalized;
}

/**
 * Resolves a Brazilian or international chord symbol into concrete pitch classes
 * and bass register MIDI notes, shifted by `semitonesOffset` in real time.
 * Uses @tonaljs/tonal first and falls back to Cifrônio's `buildChordTemplate`.
 */
export function resolveChordNotes(
  rawChord: string,
  semitonesOffset = 0
): ResolvedChordNotes | null {
  const normalized = normalizeChordForTonal(rawChord);
  if (!normalized) return null;

  const shiftPc = (pc: number) => normalizeSemitones(pc + semitonesOffset);

  const rawRootPc = NOTE_TO_PC[normalized.root];
  if (rawRootPc === undefined) return null;

  let pitchClasses: number[] = [];

  // Primary: Tonal.js chord dictionary
  const tonalChord = Chord.get(normalized.symbol);
  if (!tonalChord.empty && tonalChord.notes.length > 0) {
    const seen = new Set<number>();
    for (const noteName of tonalChord.notes) {
      const chroma = Note.chroma(noteName);
      if (typeof chroma === "number" && chroma >= 0) {
        const shifted = shiftPc(chroma);
        if (!seen.has(shifted)) {
          seen.add(shifted);
          pitchClasses.push(shifted);
        }
      }
    }
  }

  // Secondary: Fallback with base root+quality from Cifrônio's chordTemplates
  if (pitchClasses.length === 0) {
    const tpl = buildChordTemplate(rawChord, semitonesOffset);
    if (!tpl) return null;
    pitchClasses = Array.from(new Set(tpl.corePitchClasses));
  }

  const rootPc = shiftPc(rawRootPc);
  const bassPc =
    normalized.bass && NOTE_TO_PC[normalized.bass] !== undefined
      ? shiftPc(NOTE_TO_PC[normalized.bass])
      : rootPc;

  // Ensure rootPc is first in pitchClasses
  if (!pitchClasses.includes(rootPc)) {
    pitchClasses.unshift(rootPc);
  }

  // Identify 3rd, 5th, 7th pitch classes relative to root
  const findByIntervals = (candidates: number[], fallbackInterval: number) => {
    for (const iv of candidates) {
      const target = normalizeSemitones(rootPc + iv);
      if (pitchClasses.includes(target)) return target;
    }
    return normalizeSemitones(rootPc + fallbackInterval);
  };

  const thirdPc = findByIntervals([3, 4, 5, 2], 4);
  const fifthPc = findByIntervals([7, 6, 8], 7);
  const seventhPc = findByIntervals([10, 11, 9], 0);

  // Bass register: C2 (36) .. B2 (47) so bass lines remain audible on phone/laptop speakers
  const rootMidi = pcToMidiInRange(rootPc, 36, 47);
  const bassMidi = pcToMidiInRange(bassPc, 36, 47);
  const fifthMidi = pcToMidiInRange(fifthPc, rootMidi, rootMidi + 11);
  const fifthLowMidi = fifthMidi - 12 >= 34 ? fifthMidi - 12 : fifthMidi;
  const thirdMidi = pcToMidiInRange(thirdPc, rootMidi, rootMidi + 11);
  const seventhMidi = pcToMidiInRange(seventhPc, rootMidi, rootMidi + 12);

  return {
    symbol: normalized.symbol,
    rootPc,
    bassPc,
    pitchClasses,
    bassMidi,
    rootMidi,
    thirdMidi,
    fifthMidi,
    fifthLowMidi,
    seventhMidi,
  };
}

/**
 * Resolves a bass degree pattern event into a concrete MIDI note.
 * Supports smooth chromatic approach tones toward the next chord's bass note.
 */
export function resolveBassDegreeMidi(
  resolved: ResolvedChordNotes,
  degree: BassDegree,
  nextResolved?: ResolvedChordNotes | null
): number {
  switch (degree) {
    case "BASS":
      return resolved.bassMidi;
    case "ROOT":
      return resolved.bassPc !== resolved.rootPc
        ? resolved.bassMidi
        : resolved.rootMidi;
    case "FIFTH_LOW":
      return resolved.fifthLowMidi;
    case "FIFTH":
      return resolved.fifthMidi;
    case "THIRD":
      return resolved.thirdMidi;
    case "OCTAVE":
      return resolved.rootMidi + 12 <= 52 ? resolved.rootMidi + 12 : resolved.rootMidi;
    case "APPROACH": {
      if (!nextResolved) return resolved.fifthLowMidi;
      const target = nextResolved.bassMidi;
      if (target === resolved.bassMidi) return resolved.fifthLowMidi;
      const approach = target > resolved.bassMidi ? target - 1 : target + 1;
      return Math.max(28, Math.min(48, approach));
    }
    default:
      return resolved.bassMidi;
  }
}
