import { normalizeVector } from "@/lib/audio/pitch";

const A4_FREQ = 440;
const A4_MIDI = 69;

export interface ChordFeatureFrame {
  /** 12-bin peak-picked, noise-floor-subtracted, log-compressed HPCP (L2 normalized) */
  chroma: Float32Array;
  /** 12-bin high-resolution bass CQT/Goertzel HPCP (73 Hz – 330 Hz, L2 normalized) */
  bassChroma: Float32Array;
  /** 12-bin positive delta chroma highlighting newly entered notes on chord changes */
  deltaChroma: Float32Array;
  /** Normalized peak-above-noise-floor SNR (0..1) */
  snrNorm: number;
  /** Spectral flatness / Wiener entropy in musical band (0 = tonal, 1 = noise/percussive) */
  spectralFlatness: number;
  /** Normalized Shannon entropy of chroma (0 = pure single pitch, 1 = flat noise) */
  chromaEntropy: number;
  /** Ratio of 2nd strongest pitch class energy to strongest (low for single notes!) */
  secondPeakRatio: number;
  /** Ratio of 3rd strongest pitch class energy to strongest (high for triads/chords!) */
  thirdPeakRatio: number;
  /** Ratio of 4th strongest pitch class energy to strongest */
  fourthPeakRatio: number;
  /** Number of distinct pitch classes >= 28% of top peak, divided by 6 */
  activePitchCountNorm: number;
  /** Raw count of distinct pitch classes >= 28% of top peak */
  activePitchCount: number;
}

export interface FeatureExtractionOptions {
  /** Optional time-domain PCM buffer (2048–8192 samples) for high-resolution Goertzel bass CQT */
  timeBuffer?: Float32Array | null;
  /** Previous frame's normalized chroma for computing positive deltaChroma */
  prevChroma?: Float32Array | null;
  /** MEMS mic low-frequency compensation multiplier (default 1.15, calibrated up to 1.8) */
  bassCompensation?: number;
  /** Instrument tuning offset in cents (-40..+40, default 0) */
  tuningOffsetCents?: number;
  /** Optional calibrated ambient room floor in dB */
  ambientNoiseFloorDb?: number | null;
  /** Optional 12-bin ambient room chroma leakage for spectral subtraction */
  ambientChromaFloor?: Float32Array | null;
}

export const ML_FEATURE_DIM = 43; // 12 chroma + 12 bassChroma + 12 deltaChroma + 7 scalars

/**
 * Exact Goertzel DFT evaluation at a single target frequency `freqHz` over a Hann-windowed
 * time-domain buffer. Resolves low guitar bass strings (E2=82.41Hz vs F2=87.31Hz) cleanly
 * where standard 8192-bin FFT has < 1 bin separation.
 */
function goertzelMagnitude(
  buffer: Float32Array,
  sampleRate: number,
  freqHz: number
): number {
  const n = buffer.length;
  if (n < 128) return 0;
  const omega = (2 * Math.PI * freqHz) / sampleRate;
  const coeff = 2 * Math.cos(omega);
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  const invNm1 = (2 * Math.PI) / (n - 1);

  for (let i = 0; i < n; i++) {
    const win = 0.5 * (1 - Math.cos(invNm1 * i));
    s0 = buffer[i] * win + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }

  const power = s1 * s1 + s2 * s2 - coeff * s1 * s2;
  return Math.sqrt(Math.max(0, power)) / (n * 0.25);
}

/**
 * Computes a high-resolution 12-bin bass chromagram from D2 (MIDI 38, 73.4 Hz)
 * to E4 (MIDI 64, 329.6 Hz) using an exact semitone-spaced Goertzel filter bank.
 */
export function extractBassCqtFromTimeBuffer(
  timeBuffer: Float32Array,
  sampleRate: number,
  tuningOffsetCents = 0
): Float32Array {
  const raw = new Float32Array(12);
  // Use up to 4096 samples for crisp ~10Hz bass separation while staying <0.35ms
  const len = Math.min(timeBuffer.length, 4096);
  const view =
    len === timeBuffer.length
      ? timeBuffer
      : timeBuffer.subarray(timeBuffer.length - len);

  for (let midi = 38; midi <= 64; midi++) {
    const freq =
      A4_FREQ * Math.pow(2, (midi - A4_MIDI + tuningOffsetCents / 100) / 12);
    const mag = goertzelMagnitude(view, sampleRate, freq);
    if (mag < 0.0025) continue;
    const pc = ((midi % 12) + 12) % 12;
    // Emphasize core bass strings E2..D3 (MIDI 40..50)
    const weight = midi <= 52 ? 1.28 : 0.92;
    raw[pc] += Math.log1p(mag * 42) * weight;
  }

  return raw;
}

/**
 * Extracts a rich 43-dimensional harmonic, bass-CQT, onset-delta, and polyphony feature frame.
 * Identical math runs in offline ML training (Node) and live Web Audio inference (Browser).
 */
export function extractChordFeaturesFromDbSpectrum(
  dbMagnitudes: Float32Array,
  sampleRate: number,
  fftSize: number,
  options?: FeatureExtractionOptions
): ChordFeatureFrame {
  const binHz = sampleRate / fftSize;
  const minFreq = 73; // D2
  const maxFreq = 1950; // ~B6
  const bassMaxFreq = 330; // ~E4
  const bassComp = options?.bassCompensation ?? 1.15;
  const tuningCents = options?.tuningOffsetCents ?? 0;
  const tunedA4 = A4_FREQ * Math.pow(2, tuningCents / 1200);

  const minBin = Math.max(1, Math.floor(minFreq / binHz));
  const maxBin = Math.min(dbMagnitudes.length - 2, Math.ceil(maxFreq / binHz));

  // 1. Estimate adaptive spectral noise floor (45th percentile in musical band)
  const validDbs: number[] = [];
  let maxDb = -120;
  for (let b = minBin; b <= maxBin; b++) {
    const db = dbMagnitudes[b];
    if (Number.isFinite(db) && db > -119) {
      validDbs.push(db);
      if (db > maxDb) maxDb = db;
    }
  }

  if (validDbs.length === 0 || maxDb < -64) {
    return {
      chroma: new Float32Array(12),
      bassChroma: new Float32Array(12),
      deltaChroma: new Float32Array(12),
      snrNorm: 0,
      spectralFlatness: 1,
      chromaEntropy: 1,
      secondPeakRatio: 0,
      thirdPeakRatio: 0,
      fourthPeakRatio: 0,
      activePitchCountNorm: 0,
      activePitchCount: 0,
    };
  }

  validDbs.sort((a, b) => a - b);
  const medianDb = validDbs[Math.floor(validDbs.length * 0.45)];
  const calibratedBaseFloor =
    typeof options?.ambientNoiseFloorDb === "number"
      ? options.ambientNoiseFloorDb + 5
      : -66;
  const noiseFloorDb = Math.max(
    calibratedBaseFloor,
    Math.min(maxDb - 6, medianDb + 7)
  );
  const snrDb = Math.max(0, maxDb - Math.max(medianDb, calibratedBaseFloor - 5));
  const snrNorm = Math.min(1, snrDb / 42);

  // 2. Spectral flatness + Peak-picked HPCP accumulation
  let logPowerSum = 0;
  let powerSum = 0;
  let powerCount = 0;

  const rawChroma = new Float32Array(12);
  const rawBass = new Float32Array(12);

  for (let b = minBin; b <= maxBin; b++) {
    const db = dbMagnitudes[b];
    if (!Number.isFinite(db)) continue;

    const linPow = Math.pow(10, Math.max(-100, db) / 10);
    powerSum += linPow;
    logPowerSum += Math.log(linPow + 1e-12);
    powerCount++;

    if (db <= noiseFloorDb) continue;

    const prevDb = dbMagnitudes[b - 1];
    const nextDb = dbMagnitudes[b + 1];
    const isPeak = db >= prevDb && db >= nextDb && (db > prevDb || db > nextDb);
    if (!isPeak) continue;

    // Parabolic interpolation for sub-bin frequency precision
    let refinedBin = b;
    const denom = prevDb - 2 * db + nextDb;
    if (
      Math.abs(denom) > 1e-6 &&
      Number.isFinite(prevDb) &&
      Number.isFinite(nextDb)
    ) {
      const delta = Math.max(
        -0.5,
        Math.min(0.5, (0.5 * (prevDb - nextDb)) / denom)
      );
      refinedBin = b + delta;
    }

    const freq = refinedBin * binHz;
    if (freq < minFreq || freq > maxFreq) continue;

    const dbAbove = db - noiseFloorDb;
    const magAbove = Math.pow(10, dbAbove / 20) - 1;
    const compressed = Math.log1p(magAbove * 3.5);
    if (compressed <= 0) continue;

    const midiFloat = A4_MIDI + 12 * Math.log2(freq / tunedA4);
    const nearestMidi = Math.round(midiFloat);
    const deviation = Math.abs(midiFloat - nearestMidi);
    if (deviation > 0.36) continue;

    const tuningWeight = Math.cos((deviation / 0.36) * (Math.PI / 2));
    // Boost guitar body & middle-register fretted notes (140–880 Hz, e.g. G#3 in E7!)
    // and apply MEMS low-frequency compensation below 180 Hz
    let rangeWeight = 1.0;
    if (freq < 180) {
      rangeWeight = 1.05 * bassComp;
    } else if (freq <= 880) {
      rangeWeight = 1.15;
    } else {
      rangeWeight = Math.max(0.32, 1.1 - (freq - 880) / 1400);
    }

    const pc = ((nearestMidi % 12) + 12) % 12;
    const energy = compressed * tuningWeight * rangeWeight;
    rawChroma[pc] += energy;

    if (freq <= bassMaxFreq) {
      const bassBoost = (freq <= 220 ? 1.3 : 0.85) * bassComp;
      rawBass[pc] += compressed * tuningWeight * bassBoost;
    }
  }

  // 3. Fuse exact Goertzel bass CQT if time-domain buffer is available
  if (options?.timeBuffer && options.timeBuffer.length >= 1024) {
    const goertzelBass = extractBassCqtFromTimeBuffer(
      options.timeBuffer,
      sampleRate,
      tuningCents
    );
    for (let pc = 0; pc < 12; pc++) {
      // Blend Goertzel (sharp E2 vs F2 separation) with FFT bass
      rawBass[pc] = rawBass[pc] * 0.45 + goertzelBass[pc] * 0.85 * bassComp;
      // Gently reinforce fundamental chroma with clean bass CQT (helps weak MEMS bass)
      rawChroma[pc] += goertzelBass[pc] * 0.28 * bassComp;
    }
  }

  // Optional gentle ambient chroma leakage subtraction from room calibration
  if (options?.ambientChromaFloor && options.ambientChromaFloor.length === 12) {
    for (let pc = 0; pc < 12; pc++) {
      rawChroma[pc] = Math.max(0, rawChroma[pc] - options.ambientChromaFloor[pc] * 0.45);
    }
  }

  const arithMean = powerCount > 0 ? powerSum / powerCount : 1e-12;
  const geomMean = powerCount > 0 ? Math.exp(logPowerSum / powerCount) : 0;
  const spectralFlatness = Math.max(
    0,
    Math.min(1, geomMean / (arithMean + 1e-12))
  );

  const chroma = normalizeVector(rawChroma);
  const bassChroma = normalizeVector(rawBass);

  // 4. Positive delta chroma (highlights newly entered notes on chord transitions like Am -> E7)
  const rawDelta = new Float32Array(12);
  if (options?.prevChroma) {
    for (let pc = 0; pc < 12; pc++) {
      rawDelta[pc] = Math.max(0, chroma[pc] - options.prevChroma[pc] * 0.55);
    }
  } else {
    rawDelta.set(chroma);
  }
  const deltaChroma = normalizeVector(rawDelta);

  // 5. Polyphony & chroma distribution statistics
  const sorted = Array.from(chroma).sort((a, b) => b - a);
  const top1 = sorted[0] || 0;
  const secondPeakRatio = top1 > 1e-6 ? sorted[1] / top1 : 0;
  const thirdPeakRatio = top1 > 1e-6 ? sorted[2] / top1 : 0;
  const fourthPeakRatio = top1 > 1e-6 ? sorted[3] / top1 : 0;

  let activePitchCount = 0;
  if (top1 > 0.1) {
    for (let i = 0; i < 12; i++) {
      if (chroma[i] >= top1 * 0.26) activePitchCount++;
    }
  }
  const activePitchCountNorm = Math.min(1, activePitchCount / 6);

  let entropy = 0;
  let sumSq = 0;
  for (let i = 0; i < 12; i++) sumSq += chroma[i] * chroma[i];
  if (sumSq > 1e-9) {
    for (let i = 0; i < 12; i++) {
      const p = (chroma[i] * chroma[i]) / sumSq;
      if (p > 1e-9) entropy -= p * Math.log2(p);
    }
    entropy /= Math.log2(12);
  } else {
    entropy = 1;
  }

  return {
    chroma,
    bassChroma,
    deltaChroma,
    snrNorm,
    spectralFlatness,
    chromaEntropy: Math.max(0, Math.min(1, entropy)),
    secondPeakRatio,
    thirdPeakRatio,
    fourthPeakRatio,
    activePitchCountNorm,
    activePitchCount,
  };
}

/**
 * Builds the 43-dim transposition-invariant feature vector rotated to candidate root `rootPc` (0..11).
 */
export function buildRotatedFeatureVector(
  frame: ChordFeatureFrame,
  rootPc: number,
  out?: Float32Array
): Float32Array {
  const vec = out ?? new Float32Array(ML_FEATURE_DIM);
  for (let i = 0; i < 12; i++) {
    const src = (rootPc + i) % 12;
    vec[i] = frame.chroma[src];
    vec[12 + i] = frame.bassChroma[src];
    vec[24 + i] = frame.deltaChroma[src];
  }
  vec[36] = frame.snrNorm;
  vec[37] = frame.spectralFlatness;
  vec[38] = frame.chromaEntropy;
  vec[39] = frame.secondPeakRatio;
  vec[40] = frame.thirdPeakRatio;
  vec[41] = frame.fourthPeakRatio;
  vec[42] = frame.activePitchCountNorm;
  return vec;
}
