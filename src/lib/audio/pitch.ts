import type { AccidentalPreference } from "@/lib/types";
import { FLAT_NOTES, SHARP_NOTES } from "@/lib/music/transpose";

export interface DetectedPitch {
  frequency: number;
  midi: number;
  pitchClass: number; // 0 = C .. 11 = B
  noteName: string; // e.g. "A" or "F#"
  octave: number; // e.g. 4
  fullName: string; // e.g. "A4"
  cents: number; // -50 .. +50
  clarity: number; // 0 .. 1 confidence
  rms: number;
}

const A4_FREQ = 440;
const A4_MIDI = 69;

/**
 * Computes root-mean-square amplitude of a time-domain PCM frame.
 */
export function computeRms(buffer: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < buffer.length; i++) {
    const v = buffer[i];
    sum += v * v;
  }
  return Math.sqrt(sum / buffer.length);
}

/**
 * Converts a frequency in Hz to musical note metadata (MIDI, pitch class, octave, cents).
 */
export function frequencyToNote(
  frequency: number,
  preference: AccidentalPreference = "sharp"
): Omit<DetectedPitch, "clarity" | "rms"> {
  const midiFloat = A4_MIDI + 12 * Math.log2(frequency / A4_FREQ);
  const midi = Math.round(midiFloat);
  const cents = Math.round((midiFloat - midi) * 100);
  const pitchClass = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  const scale = preference === "flat" ? FLAT_NOTES : SHARP_NOTES;
  const noteName = scale[pitchClass];

  return {
    frequency,
    midi,
    pitchClass,
    noteName,
    octave,
    fullName: `${noteName}${octave}`,
    cents,
  };
}

/**
 * Pure TypeScript YIN fundamental frequency estimator (de Cheveigné & Kawahara, 2002),
 * adapted for acoustic string instruments (guitar / cavaquinho / bass range 70 Hz – 1400 Hz).
 * Minimizes octave errors via Cumulative Mean Normalized Difference Function (CMNDF)
 * + parabolic interpolation.
 */
export function detectPitchYIN(
  buffer: Float32Array,
  sampleRate: number,
  options?: {
    threshold?: number;
    minFreq?: number;
    maxFreq?: number;
    minRms?: number;
    preference?: AccidentalPreference;
  }
): DetectedPitch | null {
  const threshold = options?.threshold ?? 0.15;
  const minFreq = options?.minFreq ?? 70; // ~C#2 (covers Drop D & standard E2=82.4Hz)
  const maxFreq = options?.maxFreq ?? 1400; // ~F6 (covers guitar & cavaquinho high frets)
  const minRms = options?.minRms ?? 0.012;
  const preference = options?.preference ?? "sharp";

  const rms = computeRms(buffer);
  if (rms < minRms) return null;

  const halfLen = Math.floor(buffer.length / 2);
  const minTau = Math.max(2, Math.floor(sampleRate / maxFreq));
  const maxTau = Math.min(halfLen - 1, Math.ceil(sampleRate / minFreq));

  if (maxTau <= minTau) return null;

  // Step 1 & 2: Difference function d(tau) + Cumulative Mean Normalized Difference d'(tau)
  const cmndf = new Float32Array(maxTau + 1);
  cmndf[0] = 1;
  let runningSum = 0;

  for (let tau = 1; tau <= maxTau; tau++) {
    let diff = 0;
    for (let i = 0; i < halfLen; i++) {
      const delta = buffer[i] - buffer[i + tau];
      diff += delta * delta;
    }
    runningSum += diff;
    cmndf[tau] = runningSum === 0 ? 1 : (diff * tau) / runningSum;
  }

  // Step 3: Absolute threshold search for first local minimum below threshold
  let tauEstimate = -1;
  for (let tau = minTau; tau <= maxTau; tau++) {
    if (cmndf[tau] < threshold) {
      while (tau + 1 <= maxTau && cmndf[tau + 1] < cmndf[tau]) {
        tau++;
      }
      tauEstimate = tau;
      break;
    }
  }

  // Fallback: global minimum if clarity is decent (useful during slightly noisy chord strums)
  if (tauEstimate === -1) {
    let bestTau = minTau;
    let bestVal = cmndf[minTau];
    for (let tau = minTau + 1; tau <= maxTau; tau++) {
      if (cmndf[tau] < bestVal) {
        bestVal = cmndf[tau];
        bestTau = tau;
      }
    }
    if (bestVal > 0.35) return null;
    tauEstimate = bestTau;
  }

  // Step 4: Parabolic interpolation for sub-sample precision
  let betterTau = tauEstimate;
  if (tauEstimate > 1 && tauEstimate < maxTau) {
    const s0 = cmndf[tauEstimate - 1];
    const s1 = cmndf[tauEstimate];
    const s2 = cmndf[tauEstimate + 1];
    const denom = 2 * (2 * s1 - s2 - s0);
    if (Math.abs(denom) > 1e-9) {
      betterTau = tauEstimate + (s2 - s0) / denom;
    }
  }

  const frequency = sampleRate / betterTau;
  if (!Number.isFinite(frequency) || frequency < minFreq || frequency > maxFreq) {
    return null;
  }

  const clarity = Math.max(0, Math.min(1, 1 - cmndf[tauEstimate]));
  const note = frequencyToNote(frequency, preference);

  return {
    ...note,
    clarity,
    rms,
  };
}

/**
 * Extracts a 12-bin Harmonic Pitch Class Profile (HPCP / Chromagram) from an
 * AnalyserNode magnitude spectrum (in dB, from getFloatFrequencyData) or linear magnitudes.
 * Adapted from Meyda & Essentia HPCP algorithms for real-time guitar/cavaquinho chord recognition.
 */
export function extractChromaFromDbSpectrum(
  dbMagnitudes: Float32Array,
  sampleRate: number,
  fftSize: number,
  options?: {
    minFreq?: number;
    maxFreq?: number;
    dbFloor?: number;
  }
): Float32Array {
  const minFreq = options?.minFreq ?? 73; // D2
  const maxFreq = options?.maxFreq ?? 2100; // C7
  const dbFloor = options?.dbFloor ?? -80;

  const chroma = new Float32Array(12);
  const binHz = sampleRate / fftSize;
  const minBin = Math.max(1, Math.floor(minFreq / binHz));
  const maxBin = Math.min(dbMagnitudes.length - 1, Math.ceil(maxFreq / binHz));

  for (let bin = minBin; bin <= maxBin; bin++) {
    const db = dbMagnitudes[bin];
    if (!Number.isFinite(db) || db <= dbFloor) continue;

    // Convert dB above floor to linear power weight
    const linear = Math.pow(10, (db - dbFloor) / 20) - 1;
    if (linear <= 0) continue;

    const freq = bin * binHz;
    const midiFloat = A4_MIDI + 12 * Math.log2(freq / A4_FREQ);
    const nearestMidi = Math.round(midiFloat);
    const deviation = Math.abs(midiFloat - nearestMidi); // 0 .. 0.5 semitones

    // Smooth cosine weighting penalizes energy far from exact semitone centers
    const tuningWeight = Math.cos(deviation * Math.PI);
    if (tuningWeight <= 0) continue;

    // Slight emphasis on guitar/cavaquinho fundamental range (80 Hz - 900 Hz)
    const rangeWeight = freq <= 900 ? 1.15 : 0.75;

    const pc = ((nearestMidi % 12) + 12) % 12;
    chroma[pc] += linear * tuningWeight * rangeWeight;
  }

  return normalizeVector(chroma);
}

/**
 * Computes a pure JS Radix-2 FFT magnitude spectrum (in dB) directly from a time-domain buffer.
 * Used in unit tests and offline audio analysis without needing Web Audio's AnalyserNode.
 */
export function computeDbSpectrumFromTimeDomain(buffer: Float32Array): Float32Array {
  // Choose largest power of 2 <= buffer.length
  let n = 1;
  while (n * 2 <= buffer.length) n *= 2;

  const real = new Float32Array(n);
  const imag = new Float32Array(n);

  // Hann window to minimize spectral leakage
  for (let i = 0; i < n; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (n - 1)));
    real[i] = buffer[i] * w;
  }

  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tr = real[i];
      real[i] = real[j];
      real[j] = tr;
    }
  }

  // Cooley-Tukey iterative FFT
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angle = (-2 * Math.PI) / len;
    const wReal = Math.cos(angle);
    const wImag = Math.sin(angle);

    for (let i = 0; i < n; i += len) {
      let curR = 1;
      let curI = 0;
      for (let j = 0; j < half; j++) {
        const uR = real[i + j];
        const uI = imag[i + j];
        const vR = real[i + j + half] * curR - imag[i + j + half] * curI;
        const vI = real[i + j + half] * curI + imag[i + j + half] * curR;

        real[i + j] = uR + vR;
        imag[i + j] = uI + vI;
        real[i + j + half] = uR - vR;
        imag[i + j + half] = uI - vI;

        const nextR = curR * wReal - curI * wImag;
        curI = curR * wImag + curI * wReal;
        curR = nextR;
      }
    }
  }

  const bins = n / 2;
  const db = new Float32Array(bins);
  for (let i = 0; i < bins; i++) {
    const mag = Math.sqrt(real[i] * real[i] + imag[i] * imag[i]) / (n / 2);
    db[i] = mag > 1e-10 ? 20 * Math.log10(mag) : -120;
  }

  return db;
}

export function normalizeVector(vec: Float32Array): Float32Array {
  let normSq = 0;
  for (let i = 0; i < vec.length; i++) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  const out = new Float32Array(vec.length);
  if (norm > 1e-9) {
    for (let i = 0; i < vec.length; i++) {
      out[i] = vec[i] / norm;
    }
  }
  return out;
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < 12; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 1e-9 ? dot / denom : 0;
}

/**
 * Returns the top N sounding note names from a 12-bin chromagram.
 */
export function getTopChromaNotes(
  chroma: Float32Array,
  preference: AccidentalPreference = "sharp",
  limit = 3,
  minEnergy = 0.28
): string[] {
  const scale = preference === "flat" ? FLAT_NOTES : SHARP_NOTES;
  const indexed = Array.from(chroma)
    .map((val, pc) => ({ pc, val }))
    .filter((item) => item.val >= minEnergy)
    .sort((a, b) => b.val - a.val)
    .slice(0, limit);

  return indexed.map((item) => scale[item.pc]);
}
