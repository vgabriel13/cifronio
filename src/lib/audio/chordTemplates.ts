import { normalizeSemitones, parseChord } from "@/lib/music/transpose";
import { normalizeVector } from "@/lib/audio/pitch";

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

export interface ChordTemplate {
  chord: string;
  rootPc: number;
  bassPc: number | null;
  corePitchClasses: number[]; // core intervals (root, 3rd, 5th, 7th, bass)
  vector: Float32Array; // L2-normalized 12-bin target chroma
}

/**
 * Builds a weighted 12-bin pitch-class template for any Brazilian or international chord symbol
 * (e.g. "C", "Am7", "D/F#", "Em7(5-)", "A#°", "G7M", "C7(4/9)", "Asus4", "B7(9-)").
 * Optionally shifts all target pitch classes by `acousticSemitoneOffset` (e.g., capo frets)
 * so acoustic microphone input matches the written chord shapes accurately.
 */
export function buildChordTemplate(
  chord: string,
  acousticSemitoneOffset = 0
): ChordTemplate | null {
  const parsed = parseChord(chord);
  if (!parsed) return null;

  const baseRoot = NOTE_TO_PC[parsed.root];
  if (baseRoot === undefined) return null;

  const shift = (pc: number) => normalizeSemitones(pc + acousticSemitoneOffset);
  const rootPc = shift(baseRoot);
  const bassPc =
    parsed.bass && NOTE_TO_PC[parsed.bass] !== undefined
      ? shift(NOTE_TO_PC[parsed.bass])
      : null;

  const q = parsed.quality;
  const weights = new Float32Array(12);
  const coreSet = new Set<number>();

  const addInterval = (semitonesFromRoot: number, weight: number, isCore = false) => {
    const pc = normalizeSemitones(rootPc + semitonesFromRoot);
    weights[pc] = Math.max(weights[pc], weight);
    if (isCore) coreSet.add(pc);
  };

  // Root is always strongest
  addInterval(0, 1.0, true);

  // Detect quality traits (Brazilian & international notation)
  const isDiminished = q.includes("°") || q.includes("º") || q.includes("dim");
  const isHalfDim = /m7\(?5-\)?|m7b5|ø/i.test(q);
  const isAugmented = q.includes("+") || q.includes("aug") || q.includes("5+");
  const isPowerChord = q === "5";
  const isMinor =
    !isPowerChord &&
    (isDiminished ||
      isHalfDim ||
      (q.startsWith("m") && !q.startsWith("maj")) ||
      q.startsWith("min"));
  const isSus4 = /sus4|\b4\b|\(4\)|\(4\/9\)/.test(q) && !isMinor;
  const isSus2 = /sus2/.test(q);

  // 3rd (or suspended 4th/2nd)
  if (!isPowerChord) {
    if (isSus4) {
      addInterval(5, 0.82, true);
    } else if (isSus2) {
      addInterval(2, 0.82, true);
    } else if (isMinor) {
      addInterval(3, 0.88, true); // minor 3rd
    } else {
      addInterval(4, 0.88, true); // major 3rd
    }
  }

  // 5th
  if (isDiminished || isHalfDim || /5-|b5/.test(q)) {
    addInterval(6, 0.78, true); // diminished 5th
  } else if (isAugmented) {
    addInterval(8, 0.78, true); // augmented 5th
  } else {
    addInterval(7, 0.78, true); // perfect 5th
  }

  // 7th
  if (isDiminished && !isHalfDim) {
    addInterval(9, 0.55, false); // dim7 (bb7 = 9)
  } else if (/7M|maj7/i.test(q)) {
    addInterval(11, 0.58, true); // major 7th
  } else if (/7/.test(q)) {
    addInterval(10, 0.58, true); // minor/dominant 7th
  }

  // Common extensions (6, 9, 9-, 11, 13, 13-)
  if (/6/.test(q) && !/13/.test(q)) {
    addInterval(9, 0.42, false);
  }
  if (/9-|b9/.test(q)) {
    addInterval(1, 0.35, false);
  } else if (/9\+|#9/.test(q)) {
    addInterval(3, 0.35, false);
  } else if (/9/.test(q)) {
    addInterval(2, 0.38, false);
  }
  if (/11/.test(q)) {
    addInterval(5, 0.35, false);
  }
  if (/13-|b13/.test(q)) {
    addInterval(8, 0.35, false);
  } else if (/13/.test(q)) {
    addInterval(9, 0.35, false);
  }

  // Inverted bass gets strong emphasis
  if (bassPc !== null) {
    weights[bassPc] = Math.max(weights[bassPc], 0.92);
    coreSet.add(bassPc);
  }

  return {
    chord,
    rootPc,
    bassPc,
    corePitchClasses: Array.from(coreSet),
    vector: normalizeVector(weights),
  };
}
