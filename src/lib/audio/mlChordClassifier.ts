import type { AccidentalPreference } from "@/lib/types";
import { FLAT_NOTES, normalizeSemitones, parseChord, SHARP_NOTES } from "@/lib/music/transpose";
import {
  buildRotatedFeatureVector,
  ML_FEATURE_DIM,
  type ChordFeatureFrame,
} from "@/lib/audio/chordFeatures";
import {
  CHORD_ML_META,
  CHORD_ML_WEIGHTS,
  type ChordMlClass,
} from "@/lib/audio/trainedChordModel";
import type { ChordTemplate } from "@/lib/audio/chordTemplates";
import { cosineSimilarity } from "@/lib/audio/pitch";

const H1 = CHORD_ML_META.hidden1;
const H2 = CHORD_ML_META.hidden2;
const NUM_CLASSES = CHORD_ML_META.numClasses;

const QUALITY_SUFFIX: Record<number, string> = {
  2: "",
  3: "m",
  4: "7",
  5: "7M",
  6: "sus4",
  7: "°",
};

export interface MlChordPrediction {
  chordLabel: string | null;
  rootPc: number | null;
  qualityClass: ChordMlClass;
  confidence: number;
  singleNoteProb: number;
  nonChordProb: number;
  rejectionReason: "single_note" | "noise" | null;
  probsByRoot: Float32Array;
}

const scratchInput = new Float32Array(ML_FEATURE_DIM);
const scratchH1 = new Float32Array(H1);
const scratchH2 = new Float32Array(H2);

function runMlpSingleRoot(
  x: Float32Array,
  outProbs: Float32Array,
  outOffset: number
): void {
  const { w1, b1, w2, b2, w3, b3 } = CHORD_ML_WEIGHTS;

  for (let i = 0; i < H1; i++) {
    let sum = b1[i];
    const row = i * ML_FEATURE_DIM;
    for (let j = 0; j < ML_FEATURE_DIM; j++) sum += w1[row + j] * x[j];
    scratchH1[i] = sum > 0 ? sum : 0;
  }

  for (let i = 0; i < H2; i++) {
    let sum = b2[i];
    const row = i * H1;
    for (let j = 0; j < H1; j++) sum += w2[row + j] * scratchH1[j];
    scratchH2[i] = sum > 0 ? sum : 0;
  }

  let maxLogit = -Infinity;
  for (let c = 0; c < NUM_CLASSES; c++) {
    let sum = b3[c];
    const row = c * H2;
    for (let j = 0; j < H2; j++) sum += w3[row + j] * scratchH2[j];
    outProbs[outOffset + c] = sum;
    if (sum > maxLogit) maxLogit = sum;
  }

  let expSum = 0;
  for (let c = 0; c < NUM_CLASSES; c++) {
    const e = Math.exp(outProbs[outOffset + c] - maxLogit);
    outProbs[outOffset + c] = e;
    expSum += e;
  }
  for (let c = 0; c < NUM_CLASSES; c++) {
    outProbs[outOffset + c] /= expSum;
  }
}

export function predictChordML(
  frame: ChordFeatureFrame,
  preference: AccidentalPreference = "sharp"
): MlChordPrediction {
  const probsByRoot = new Float32Array(12 * NUM_CLASSES);

  if (frame.activePitchCount === 0 || frame.snrNorm < 0.06) {
    return {
      chordLabel: null,
      rootPc: null,
      qualityClass: "non_chord",
      confidence: 0,
      singleNoteProb: 0,
      nonChordProb: 1,
      rejectionReason: "noise",
      probsByRoot,
    };
  }

  let bestRoot = -1;
  let bestClass = 0;
  let bestChordProb = 0;
  let maxSingleNoteProb = 0;
  let minNonChordProb = 1;

  for (let rootPc = 0; rootPc < 12; rootPc++) {
    buildRotatedFeatureVector(frame, rootPc, scratchInput);
    const offset = rootPc * NUM_CLASSES;
    runMlpSingleRoot(scratchInput, probsByRoot, offset);

    const pNon = probsByRoot[offset];
    const pSingle = probsByRoot[offset + 1];
    if (pSingle > maxSingleNoteProb) maxSingleNoteProb = pSingle;
    if (pNon < minNonChordProb) minNonChordProb = pNon;

    for (let c = 2; c < NUM_CLASSES; c++) {
      const p = probsByRoot[offset + c];
      if (p > bestChordProb) {
        bestChordProb = p;
        bestRoot = rootPc;
        bestClass = c;
      }
    }
  }

  const looksMonophonic =
    maxSingleNoteProb >= 0.48 ||
    frame.activePitchCount <= 1 ||
    (frame.secondPeakRatio < 0.32 && frame.thirdPeakRatio < 0.22);

  if (looksMonophonic && bestChordProb < 0.72) {
    return {
      chordLabel: null,
      rootPc: null,
      qualityClass: "single_note",
      confidence: 0,
      singleNoteProb: maxSingleNoteProb,
      nonChordProb: minNonChordProb,
      rejectionReason: "single_note",
      probsByRoot,
    };
  }

  if (bestRoot === -1 || bestChordProb < 0.34 || frame.spectralFlatness > 0.46) {
    return {
      chordLabel: null,
      rootPc: null,
      qualityClass: "non_chord",
      confidence: bestChordProb,
      singleNoteProb: maxSingleNoteProb,
      nonChordProb: minNonChordProb,
      rejectionReason: "noise",
      probsByRoot,
    };
  }

  const scale = preference === "flat" ? FLAT_NOTES : SHARP_NOTES;
  const chordLabel = `${scale[bestRoot]}${QUALITY_SUFFIX[bestClass] ?? ""}`;

  const classNames: ChordMlClass[] = [
    "non_chord",
    "single_note",
    "major",
    "minor",
    "dom7",
    "maj7",
    "sus4",
    "dim",
  ];

  return {
    chordLabel,
    rootPc: bestRoot,
    qualityClass: classNames[bestClass] ?? "non_chord",
    confidence: bestChordProb,
    singleNoteProb: maxSingleNoteProb,
    nonChordProb: minNonChordProb,
    rejectionReason: null,
    probsByRoot,
  };
}

interface QualityCompatibility {
  primary: number;
  compatible: Array<{ idx: number; weight: number }>;
  isPowerChord: boolean;
  isDom7: boolean;
  isMajorSide: boolean;
  isMinorSide: boolean;
}

function getChordQualityCompatibility(chord: string): QualityCompatibility {
  const parsed = parseChord(chord);
  const q = parsed?.quality ?? "";

  if (q === "5") {
    return {
      primary: 2,
      compatible: [
        { idx: 2, weight: 0.9 },
        { idx: 3, weight: 0.75 },
      ],
      isPowerChord: true,
      isDom7: false,
      isMajorSide: false,
      isMinorSide: false,
    };
  }

  const isDim = q.includes("°") || q.includes("º") || q.includes("dim");
  const isHalfDim = /m7\(?5-\)?|m7b5|ø/i.test(q);
  if (isDim || isHalfDim) {
    return {
      primary: 7,
      compatible: [
        { idx: 7, weight: 1.0 },
        { idx: 3, weight: 0.45 },
      ],
      isPowerChord: false,
      isDom7: false,
      isMajorSide: false,
      isMinorSide: true,
    };
  }

  const isMinor =
    (q.startsWith("m") && !q.startsWith("maj")) || q.startsWith("min");
  if (isMinor) {
    return {
      primary: 3,
      compatible: [{ idx: 3, weight: 1.0 }],
      isPowerChord: false,
      isDom7: false,
      isMajorSide: false,
      isMinorSide: true,
    };
  }

  const isSus4 = /sus4|\b4\b|\(4\)|\(4\/9\)/.test(q);
  if (isSus4) {
    return {
      primary: 6,
      compatible: [
        { idx: 6, weight: 1.0 },
        { idx: 2, weight: 0.55 },
        { idx: 4, weight: 0.55 },
      ],
      isPowerChord: false,
      isDom7: false,
      isMajorSide: false,
      isMinorSide: false,
    };
  }

  if (/7M|maj7/i.test(q)) {
    return {
      primary: 5,
      compatible: [
        { idx: 5, weight: 1.0 },
        { idx: 2, weight: 0.72 },
      ],
      isPowerChord: false,
      isDom7: false,
      isMajorSide: true,
      isMinorSide: false,
    };
  }

  if (/7/.test(q)) {
    return {
      primary: 4,
      compatible: [
        { idx: 4, weight: 1.0 },
        { idx: 2, weight: 0.72 },
        // Open E7/A7/D7 with very soft fretted 3rd occasionally leans slightly toward sus4/root+5+b7
        { idx: 6, weight: 0.35 },
      ],
      isPowerChord: false,
      isDom7: true,
      isMajorSide: true,
      isMinorSide: false,
    };
  }

  return {
    primary: 2,
    compatible: [
      { idx: 2, weight: 1.0 },
      { idx: 5, weight: 0.62 },
      { idx: 4, weight: 0.52 },
    ],
    isPowerChord: false,
    isDom7: false,
    isMajorSide: true,
    isMinorSide: false,
  };
}

/**
 * Scores how confidently the current polyphonic audio frame matches an expected chord template.
 * Enhanced v2:
 *  - Handles real acoustic transitions with residual sustain (e.g. Am -> E7) via ML v2 + deltaChroma
 *  - Handles soft fretted 3rds in dominant 7th voicings (e.g. G#3 in open E7) while rejecting Em
 *  - Preserves strict rejection of isolated single notes (root/3rd/5th) and room noise
 */
export function scoreExpectedChordWithML(
  template: ChordTemplate,
  frame: ChordFeatureFrame,
  prediction: MlChordPrediction
): number {
  const compat = getChordQualityCompatibility(template.chord);

  if (!compat.isPowerChord) {
    if (prediction.rejectionReason === "single_note") {
      return Math.min(0.22, prediction.confidence * 0.3);
    }
    if (frame.activePitchCount < 2 || frame.secondPeakRatio < 0.28) {
      return 0.12;
    }
  } else {
    if (frame.activePitchCount < 2 || frame.secondPeakRatio < 0.26) {
      return 0.12;
    }
  }

  if (frame.spectralFlatness > 0.48 || frame.snrNorm < 0.08) {
    return 0.05;
  }

  const maxEnergy = Math.max(...Array.from(frame.chroma));
  if (maxEnergy < 0.15) return 0;

  let presentCoreCount = 0;
  let coreEnergySum = 0;
  for (const pc of template.corePitchClasses) {
    const rel = frame.chroma[pc] / maxEnergy;
    coreEnergySum += Math.min(1, rel);
    if (rel >= 0.21) presentCoreCount++;
  }

  const requiredMinCore = compat.isPowerChord
    ? 2
    : Math.min(3, template.corePitchClasses.length);
  const rootPresent = frame.chroma[template.rootPc] / maxEnergy >= 0.2;
  const coverageRatio =
    presentCoreCount / Math.max(1, Math.min(3, template.corePitchClasses.length));

  if (presentCoreCount < 2 || (!rootPresent && template.bassPc === null)) {
    return Math.min(0.28, coverageRatio * 0.3);
  }

  // ML probability at expected root across compatible qualities
  const offset = template.rootPc * NUM_CLASSES;
  let mlTargetProb = 0;
  for (const { idx, weight } of compat.compatible) {
    mlTargetProb += prediction.probsByRoot[offset + idx] * weight;
  }
  mlTargetProb = Math.min(1, mlTargetProb);

  const targetSingleProb = prediction.probsByRoot[offset + 1];
  if (!compat.isPowerChord && targetSingleProb >= 0.42) {
    return Math.min(0.24, mlTargetProb * 0.35);
  }

  // Clean HPCP cosine similarity + onset delta alignment (helps incoming E7 cut through Am tail!)
  const chromaSim = cosineSimilarity(frame.chroma, template.vector);
  const deltaSim = cosineSimilarity(frame.deltaChroma, template.vector);
  const effectiveSim = Math.max(chromaSim, chromaSim * 0.72 + deltaSim * 0.32);

  // Dominant 7th signature boost (e.g. open E7 where E + B + D are loud and fretted G#3 is quieter,
  // provided minor 3rd G is NOT prominent!)
  let dom7Bonus = 0;
  if (compat.isDom7) {
    const minor3Pc = normalizeSemitones(template.rootPc + 3);
    const fifthPc = normalizeSemitones(template.rootPc + 7);
    const b7Pc = normalizeSemitones(template.rootPc + 10);
    const rRel = frame.chroma[template.rootPc] / maxEnergy;
    const fRel = frame.chroma[fifthPc] / maxEnergy;
    const b7Rel = frame.chroma[b7Pc] / maxEnergy;
    const m3Rel = frame.chroma[minor3Pc] / maxEnergy;

    if (rRel >= 0.35 && fRel >= 0.3 && b7Rel >= 0.25 && m3Rel < 0.22) {
      dom7Bonus = 0.12;
    }
  }

  // Penalize opposing 3rd (major vs minor confusion guard)
  let thirdPenalty = 1.0;
  if (compat.isMajorSide) {
    const minor3Pc = normalizeSemitones(template.rootPc + 3);
    const major3Pc = normalizeSemitones(template.rootPc + 4);
    if (
      frame.chroma[minor3Pc] / maxEnergy > 0.45 &&
      frame.chroma[major3Pc] / maxEnergy < 0.16
    ) {
      thirdPenalty = 0.72;
    }
  } else if (compat.isMinorSide) {
    const minor3Pc = normalizeSemitones(template.rootPc + 3);
    const major3Pc = normalizeSemitones(template.rootPc + 4);
    if (
      frame.chroma[major3Pc] / maxEnergy > 0.45 &&
      frame.chroma[minor3Pc] / maxEnergy < 0.16
    ) {
      thirdPenalty = 0.72;
    }
  }

  // Bass confirmation for slash chords (D/F#, G/B)
  let bassFactor = 1.0;
  if (template.bassPc !== null) {
    const bassMax = Math.max(...Array.from(frame.bassChroma));
    if (bassMax > 0.15) {
      const targetBassRel = frame.bassChroma[template.bassPc] / bassMax;
      bassFactor = targetBassRel >= 0.32 ? 1.06 : 0.88;
    }
  }

  const coverageMultiplier =
    presentCoreCount >= requiredMinCore
      ? 1.0
      : 0.78 + 0.16 * Math.min(1, coreEnergySum / requiredMinCore);

  let combined =
    (0.58 * mlTargetProb + 0.42 * effectiveSim + dom7Bonus) *
    coverageMultiplier *
    bassFactor *
    thirdPenalty;

  // Competitive margin: damp if a DIFFERENT chord strongly dominates ML prediction
  // (slightly gentler when dom7/sus4 overlap on same root)
  if (
    prediction.rootPc !== null &&
    prediction.rootPc !== template.rootPc &&
    prediction.confidence > mlTargetProb + 0.24
  ) {
    combined *= 0.65;
  }

  return Math.max(0, Math.min(1, combined));
}
