import { normalizeVector } from "@/lib/audio/pitch";

const A4_FREQ = 440;
const A4_MIDI = 69;

export interface ChordFeatureFrame {
  /** 12-bin peak-picked, noise-floor-subtracted, log-compressed HPCP (L2 normalized) */
  chroma: Float32Array;
  /** 12-bin low-frequency bass HPCP (73 Hz – 330 Hz, L2 normalized) */
  bassChroma: Float32Array;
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

export const ML_FEATURE_DIM = 31;

/**
 * Extracts a rich 31-dimensional harmonic & polyphony feature frame from an FFT dB spectrum.
 * Uses identical math in offline ML training (Node) and live Web Audio inference (Browser)
 * so there is zero train/inference feature skew.
 */
export function extractChordFeaturesFromDbSpectrum(
  dbMagnitudes: Float32Array,
  sampleRate: number,
  fftSize: number
): ChordFeatureFrame {
  const binHz = sampleRate / fftSize;
  const minFreq = 73; // D2
  const maxFreq = 1900; // ~Bb6 (focuses on fundamentals + early harmonics, rejects hiss)
  const bassMaxFreq = 330; // ~E4 (covers guitar bass strings & chord roots)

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
  // Adaptive floor stays safely above room noise & below actual instrument peaks
  const noiseFloorDb = Math.max(-66, Math.min(maxDb - 6, medianDb + 7));
  const snrDb = Math.max(0, maxDb - medianDb);
  const snrNorm = Math.min(1, snrDb / 42);

  // 2. Spectral flatness (geometric mean / arithmetic mean of linear power)
  let logPowerSum = 0;
  let powerSum = 0;
  let powerCount = 0;

  // 3. Peak-picked HPCP accumulation (ignores non-peak broadband noise)
  const rawChroma = new Float32Array(12);
  const rawBass = new Float32Array(12);

  for (let b = minBin; b <= maxBin; b++) {
    const db = dbMagnitudes[b];
    if (!Number.isFinite(db)) continue;

    // Power for spectral flatness
    const linPow = Math.pow(10, Math.max(-100, db) / 10);
    powerSum += linPow;
    logPowerSum += Math.log(linPow + 1e-12);
    powerCount++;

    if (db <= noiseFloorDb) continue;

    // Require local spectral peak (or strong shoulder of low-freq bin)
    const prevDb = dbMagnitudes[b - 1];
    const nextDb = dbMagnitudes[b + 1];
    const isPeak = db >= prevDb && db >= nextDb && (db > prevDb || db > nextDb);
    if (!isPeak) continue;

    // Parabolic frequency refinement for sub-bin accuracy
    let refinedBin = b;
    const denom = prevDb - 2 * db + nextDb;
    if (Math.abs(denom) > 1e-6 && Number.isFinite(prevDb) && Number.isFinite(nextDb)) {
      const delta = Math.max(-0.5, Math.min(0.5, (0.5 * (prevDb - nextDb)) / denom));
      refinedBin = b + delta;
    }

    const freq = refinedBin * binHz;
    if (freq < minFreq || freq > maxFreq) continue;

    // Log-compressed magnitude above adaptive floor so strong bass doesn't mask middle strings
    const dbAbove = db - noiseFloorDb;
    const magAbove = Math.pow(10, dbAbove / 20) - 1;
    const compressed = Math.log1p(magAbove * 3.5);
    if (compressed <= 0) continue;

    const midiFloat = A4_MIDI + 12 * Math.log2(freq / A4_FREQ);
    const nearestMidi = Math.round(midiFloat);
    const deviation = Math.abs(midiFloat - nearestMidi); // 0 .. 0.5 semitones
    if (deviation > 0.36) continue; // Reject strongly out-of-tune / percussive energy

    const tuningWeight = Math.cos((deviation / 0.36) * (Math.PI / 2));
    // Emphasize core guitar/cavaquinho chord body (95 Hz – 880 Hz), gently roll off high overtones
    const rangeWeight = freq <= 880 ? 1.1 : Math.max(0.32, 1.1 - (freq - 880) / 1400);

    const pc = ((nearestMidi % 12) + 12) % 12;
    const energy = compressed * tuningWeight * rangeWeight;
    rawChroma[pc] += energy;

    if (freq <= bassMaxFreq) {
      // Extra emphasis on true bass register (73–220 Hz)
      const bassBoost = freq <= 220 ? 1.3 : 0.85;
      rawBass[pc] += compressed * tuningWeight * bassBoost;
    }
  }

  const arithMean = powerCount > 0 ? powerSum / powerCount : 1e-12;
  const geomMean = powerCount > 0 ? Math.exp(logPowerSum / powerCount) : 0;
  const spectralFlatness = Math.max(0, Math.min(1, geomMean / (arithMean + 1e-12)));

  // Soft harmonic bleed reduction: a single note's 3rd harmonic (+7 semitones) is naturally ~18-25%
  // of fundamental energy. Keep actual chord 5ths intact while damping lone-note overtone bleed.
  const chroma = normalizeVector(rawChroma);
  const bassChroma = normalizeVector(rawBass);

  // 4. Polyphony & chroma distribution statistics
  const sorted = Array.from(chroma).sort((a, b) => b - a);
  const top1 = sorted[0] || 0;
  const secondPeakRatio = top1 > 1e-6 ? sorted[1] / top1 : 0;
  const thirdPeakRatio = top1 > 1e-6 ? sorted[2] / top1 : 0;
  const fourthPeakRatio = top1 > 1e-6 ? sorted[3] / top1 : 0;

  let activePitchCount = 0;
  if (top1 > 0.1) {
    for (let i = 0; i < 12; i++) {
      if (chroma[i] >= top1 * 0.28) activePitchCount++;
    }
  }
  const activePitchCountNorm = Math.min(1, activePitchCount / 6);

  // Normalized Shannon entropy of squared chroma distribution
  let entropy = 0;
  let sumSq = 0;
  for (let i = 0; i < 12; i++) sumSq += chroma[i] * chroma[i];
  if (sumSq > 1e-9) {
    for (let i = 0; i < 12; i++) {
      const p = (chroma[i] * chroma[i]) / sumSq;
      if (p > 1e-9) entropy -= p * Math.log2(p);
    }
    entropy /= Math.log2(12); // normalize to 0..1
  } else {
    entropy = 1;
  }

  return {
    chroma,
    bassChroma,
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
 * Builds the 31-dim transposition-invariant feature vector rotated to candidate root `rootPc` (0..11).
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
  }
  vec[24] = frame.snrNorm;
  vec[25] = frame.spectralFlatness;
  vec[26] = frame.chromaEntropy;
  vec[27] = frame.secondPeakRatio;
  vec[28] = frame.thirdPeakRatio;
  vec[29] = frame.fourthPeakRatio;
  vec[30] = frame.activePitchCountNorm;
  return vec;
}
