/**
 * Acoustic Corpus Generator & Neural Chord Classifier Trainer (Cifrônio ML Engine)
 *
 * Generates a realistic multi-instrument plucked-string & acoustic corpus using:
 *  - Karplus-Strong physical string synthesis (nylon guitar, steel guitar, cavaquinho)
 *  - Multi-harmonic realistic guitar voicings (open, barre, inversions, capo, strum stagger)
 *  - Controlled detuning (+/-15 cents), pick attack transients & pink/white room noise
 *  - Dedicated negative corpora:
 *      * single_note (isolated root, 3rd, 5th, open/fretted strings with real overtones)
 *      * incomplete dyads (two notes without full triad definition)
 *      * noise_speech (ambient room noise, pink noise, vocal-like formants, body percussion)
 *      * hard-negative root rotations (relative minor/major, 5th, 3rd rotations)
 *
 * Trains a transposition-invariant 31 -> 36 -> 24 -> 8 MLP with Mini-Batch Adam + L2 decay
 * using the EXACT same DSP frontend (`extractChordFeaturesFromDbSpectrum`) that runs in the browser,
 * evaluates on a held-out test set (including single-note rejection rate), and exports weights to:
 *   src/lib/audio/trainedChordModel.ts
 */

import fs from "node:fs";
import path from "node:path";
import { computeDbSpectrumFromTimeDomain } from "../src/lib/audio/pitch";
import {
  buildRotatedFeatureVector,
  extractChordFeaturesFromDbSpectrum,
  ML_FEATURE_DIM,
} from "../src/lib/audio/chordFeatures";

const SAMPLE_RATE = 44100;
const FFT_SIZE = 8192;

// 8 transposition-invariant classes
const CLASS_NAMES = [
  "non_chord", // 0
  "single_note", // 1
  "major", // 2
  "minor", // 3
  "dom7", // 4
  "maj7", // 5
  "sus4", // 6
  "dim", // 7
] as const;

const NUM_CLASSES = CLASS_NAMES.length;
const H1 = 36;
const H2 = 24;

// Deterministic PRNG (Mulberry32) for reproducible training
function createRng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = createRng(20261207);
const randRange = (lo: number, hi: number) => lo + rng() * (hi - lo);
const randChoice = <T,>(arr: readonly T[]): T =>
  arr[Math.floor(rng() * arr.length)];

function midiToFreq(midi: number, detuneCents = 0): number {
  return 440 * Math.pow(2, (midi - 69 + detuneCents / 100) / 12);
}

/**
 * Physical-modeling Karplus-Strong plucked string + harmonic body synthesis.
 * Produces authentic nylon guitar, steel guitar, or cavaquinho string vibration
 * with natural overtone decay, slight inharmonicity, and strum onset staggering.
 */
function synthPluckedString(
  freq: number,
  length: number,
  instrument: "nylon" | "steel" | "cavaquinho",
  amplitude: number,
  startSample: number,
  out: Float32Array
): void {
  const period = Math.max(4, Math.round(SAMPLE_RATE / freq));
  const ring = new Float32Array(period);

  // Excitation burst shaped by instrument brightness
  const brightness =
    instrument === "steel" ? 0.62 : instrument === "cavaquinho" ? 0.56 : 0.44;
  for (let i = 0; i < period; i++) {
    const noise = rng() * 2 - 1;
    const smooth = Math.sin((2 * Math.PI * i) / period);
    ring[i] = (brightness * noise + (1 - brightness) * smooth) * amplitude;
  }

  // Low-pass damping factor per cycle
  const decay =
    instrument === "steel"
      ? 0.9965
      : instrument === "cavaquinho"
        ? 0.9945
        : 0.995;
  const lpBlend = instrument === "nylon" ? 0.55 : 0.45;

  let idx = 0;
  for (let n = startSample; n < length; n++) {
    const cur = ring[idx];
    const next = ring[(idx + 1) % period];
    const filtered = decay * (lpBlend * cur + (1 - lpBlend) * next);
    ring[idx] = filtered;
    out[n] += cur;
    idx = (idx + 1) % period;
  }
}

/**
 * Additive warm harmonic string synthesis (complements Karplus-Strong so the model
 * generalizes across both steady-state sustained rings and freshly plucked strums).
 */
function synthHarmonicString(
  freq: number,
  length: number,
  instrument: "nylon" | "steel" | "cavaquinho",
  amplitude: number,
  startSample: number,
  out: Float32Array
): void {
  const harmonics =
    instrument === "steel"
      ? [1.0, 0.58, 0.34, 0.2, 0.12]
      : instrument === "cavaquinho"
        ? [0.9, 0.65, 0.38, 0.18, 0.08]
        : [1.0, 0.44, 0.22, 0.1, 0.05];
  const inharm = instrument === "steel" ? 0.00035 : 0.00012;
  const phase0 = rng() * Math.PI * 2;
  const decayRate = randRange(1.2, 3.2);

  for (let n = startSample; n < length; n++) {
    const t = (n - startSample) / SAMPLE_RATE;
    const env = Math.exp(-decayRate * t);
    let s = 0;
    for (let h = 0; h < harmonics.length; h++) {
      const k = h + 1;
      const fh = freq * k * Math.sqrt(1 + inharm * k * k);
      if (fh > 5500) break;
      s += harmonics[h] * Math.sin(2 * Math.PI * fh * t + phase0 * k);
    }
    out[n] += amplitude * env * s * 0.55;
  }
}

function addRoomNoise(buf: Float32Array, noiseRms: number): void {
  // Simple Paul Kellet pink-ish noise + white floor
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  for (let i = 0; i < buf.length; i++) {
    const white = rng() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.95 * b2 + white * 0.048;
    const pink = (b0 + b1 + b2 + white * 0.18) * 1.4;
    buf[i] += pink * noiseRms;
  }
}

function synthVoiceOrPercussionNoise(length: number): Float32Array {
  const buf = new Float32Array(length);
  const mode = rng();
  if (mode < 0.35) {
    // Pure pink/white ambient noise
    addRoomNoise(buf, randRange(0.02, 0.12));
  } else if (mode < 0.7) {
    // Vocal formant-like signal (sung/spoken melody with vibrato + noise, no guitar chord)
    const f0 = randRange(110, 320);
    const vibRate = randRange(4.5, 6.5);
    const vibDepth = randRange(0.01, 0.03);
    const amp = randRange(0.12, 0.3);
    let phase = 0;
    for (let i = 0; i < length; i++) {
      const t = i / SAMPLE_RATE;
      const f = f0 * (1 + vibDepth * Math.sin(2 * Math.PI * vibRate * t));
      phase += (2 * Math.PI * f) / SAMPLE_RATE;
      buf[i] =
        amp *
        (0.55 * Math.sin(phase) +
          0.35 * Math.sin(2 * phase) +
          0.25 * Math.sin(3 * phase) +
          0.12 * Math.sin(5 * phase));
    }
    addRoomNoise(buf, randRange(0.015, 0.05));
  } else {
    // Guitar body thump / muted percussive strum (chuck)
    const hitCount = 1 + Math.floor(rng() * 3);
    for (let h = 0; h < hitCount; h++) {
      const start = Math.floor(rng() * (length - 1200));
      const fBody = randRange(95, 160);
      for (let i = start; i < Math.min(length, start + 1400); i++) {
        const dt = (i - start) / SAMPLE_RATE;
        const env = Math.exp(-dt * 38);
        buf[i] +=
          env *
          (0.25 * Math.sin(2 * Math.PI * fBody * dt) +
            0.35 * (rng() * 2 - 1));
      }
    }
    addRoomNoise(buf, randRange(0.008, 0.03));
  }
  return buf;
}

const CHORD_INTERVAL_TEMPLATES: Record<
  number,
  { required: number[]; optional: number[] }
> = {
  2: { required: [0, 4, 7], optional: [0, 7, 12, 2, 9] }, // major (+ add9 / 6)
  3: { required: [0, 3, 7], optional: [0, 7, 10, 12, 2] }, // minor (+ m7 / m9)
  4: { required: [0, 4, 7, 10], optional: [0, 12, 2] }, // dom7
  5: { required: [0, 4, 7, 11], optional: [0, 12, 2] }, // maj7
  6: { required: [0, 5, 7], optional: [0, 10, 12, 2] }, // sus4
  7: { required: [0, 3, 6], optional: [9, 10, 12] }, // dim / m7b5
};

function buildRealisticGuitarVoicing(rootPc: number, classId: number): number[] {
  const spec = CHORD_INTERVAL_TEMPLATES[classId];
  const instrumentOctaveBase = randChoice([40, 43, 45, 48, 50]); // E2..D3 bass range
  const rootBass =
    instrumentOctaveBase + ((rootPc - (instrumentOctaveBase % 12) + 12) % 12);

  // Occasionally generate 1st or 2nd inversion (slash chords like D/F#, G/B)
  const useInversion = rng() < 0.22;
  const midiNotes: number[] = [];

  if (useInversion) {
    const invInterval = randChoice([spec.required[1], spec.required[2]]);
    midiNotes.push(rootBass + invInterval - (invInterval > 5 ? 12 : 0));
    midiNotes.push(rootBass + 12);
  } else {
    midiNotes.push(rootBass);
  }

  for (const iv of spec.required) {
    if (iv === 0 && !useInversion && rng() < 0.4) continue;
    const octaveShift = rng() < 0.55 ? 12 : 0;
    let m = rootBass + iv + octaveShift;
    while (m < 45) m += 12;
    while (m > 74) m -= 12;
    midiNotes.push(m);
  }

  // Add 1–2 doubled strings (typical 5-6 string guitar strum)
  const extraCount = 1 + Math.floor(rng() * 2);
  for (let i = 0; i < extraCount; i++) {
    const iv = randChoice([...spec.required, ...spec.optional]);
    let m = rootBass + iv + randChoice([12, 24]);
    while (m > 76) m -= 12;
    if (m >= 40) midiNotes.push(m);
  }

  return midiNotes.sort((a, b) => a - b);
}

function synthAudioFromMidiNotes(midiNotes: number[]): Float32Array {
  // Synthesize slightly longer than FFT_SIZE and take steady-state slice after pick transient
  const preRoll = Math.floor(randRange(1200, 4800));
  const totalLen = preRoll + FFT_SIZE;
  const full = new Float32Array(totalLen);
  const instrument = randChoice(["nylon", "steel", "cavaquinho"] as const);
  const useKarplus = rng() < 0.65;
  const strumStepSamples = Math.floor(randRange(160, 720));
  const baseAmp = randRange(0.18, 0.42) / Math.sqrt(Math.max(1, midiNotes.length));

  midiNotes.forEach((midi, idx) => {
    const detune = randRange(-14, 14);
    const freq = midiToFreq(midi, detune);
    const amp = baseAmp * randRange(0.7, 1.3);
    const start = Math.min(preRoll - 200, idx * strumStepSamples);
    if (useKarplus) {
      synthPluckedString(freq, totalLen, instrument, amp, Math.max(0, start), full);
    } else {
      synthHarmonicString(freq, totalLen, instrument, amp, Math.max(0, start), full);
    }
  });

  const slice = full.subarray(preRoll, preRoll + FFT_SIZE);
  const copy = new Float32Array(slice);
  addRoomNoise(copy, randRange(0.001, 0.028));
  return copy;
}

interface Sample {
  x: Float32Array;
  y: number;
  tag: string;
}

function generateCorpus(): Sample[] {
  const samples: Sample[] = [];
  console.log("Generating acoustic training corpus (Karplus-Strong + harmonic voicings + negatives)...");

  // 1. Polyphonic chords across all 12 roots and 6 qualities (+ hard-negative root rotations!)
  const chordClasses = [2, 3, 4, 5, 6, 7];
  const examplesPerClass = 480; // 480 * 6 = 2880 chords -> with hard negatives ~11,500 vectors

  for (const classId of chordClasses) {
    for (let i = 0; i < examplesPerClass; i++) {
      const rootPc = i % 12;
      const voicing = buildRealisticGuitarVoicing(rootPc, classId);
      const pcm = synthAudioFromMidiNotes(voicing);
      const db = computeDbSpectrumFromTimeDomain(pcm);
      const feat = extractChordFeaturesFromDbSpectrum(db, SAMPLE_RATE, FFT_SIZE);

      // Positive sample at true root
      samples.push({
        x: buildRotatedFeatureVector(feat, rootPc),
        y: classId,
        tag: `chord_${CLASS_NAMES[classId]}`,
      });

      // Hard-negative rotations: relative minor/major (+9/+3), 5th (+7), 3rd (+4), random
      const hardOffsets = [3, 4, 7, 9, ((1 + Math.floor(rng() * 11)) % 12)];
      const chosenNegs = new Set<number>();
      while (chosenNegs.size < 3) {
        const off = randChoice(hardOffsets);
        if (off !== 0) chosenNegs.add((rootPc + off) % 12);
      }
      for (const negRoot of chosenNegs) {
        samples.push({
          x: buildRotatedFeatureVector(feat, negRoot),
          y: 0, // non_chord at wrong root!
          tag: "hard_neg_rotation",
        });
      }
    }
  }

  // 2. Single-note negatives (isolated root, 3rd, 5th — must NEVER trigger chord!)
  const singleNoteCount = 1200;
  for (let i = 0; i < singleNoteCount; i++) {
    const pc = i % 12;
    const octaveMidi = randChoice([40, 45, 50, 55, 59, 64]) + ((pc - 4 + 12) % 12);
    const notes = rng() < 0.8 ? [octaveMidi] : [octaveMidi, octaveMidi + 12]; // single note or octave unison
    const pcm = synthAudioFromMidiNotes(notes);
    const db = computeDbSpectrumFromTimeDomain(pcm);
    const feat = extractChordFeaturesFromDbSpectrum(db, SAMPLE_RATE, FFT_SIZE);

    // Evaluate from perspective where this note is root (0), major 3rd (-4), minor 3rd (-3), or 5th (-7)
    const perspectives = [0, 8, 9, 5];
    const p1 = (pc + perspectives[i % 4]) % 12;
    const p2 = (pc + perspectives[(i + 1) % 4]) % 12;
    samples.push({
      x: buildRotatedFeatureVector(feat, p1),
      y: 1, // single_note
      tag: "single_note",
    });
    samples.push({
      x: buildRotatedFeatureVector(feat, p2),
      y: 1, // single_note
      tag: "single_note",
    });
  }

  // 3. Incomplete 2-note dyads (root+5th or root+3rd without full triad) -> classified as single_note/incomplete
  const dyadCount = 450;
  for (let i = 0; i < dyadCount; i++) {
    const pc = i % 12;
    const base = 45 + pc;
    const interval = randChoice([3, 4, 7]);
    const pcm = synthAudioFromMidiNotes([base, base + interval]);
    const db = computeDbSpectrumFromTimeDomain(pcm);
    const feat = extractChordFeaturesFromDbSpectrum(db, SAMPLE_RATE, FFT_SIZE);
    samples.push({
      x: buildRotatedFeatureVector(feat, pc),
      y: 1, // incomplete/not full triad
      tag: "incomplete_dyad",
    });
  }

  // 4. Ambient noise, pink noise, vocal formants, and percussive hits -> non_chord
  const noiseCount = 900;
  for (let i = 0; i < noiseCount; i++) {
    const pcm = synthVoiceOrPercussionNoise(FFT_SIZE);
    const db = computeDbSpectrumFromTimeDomain(pcm);
    const feat = extractChordFeaturesFromDbSpectrum(db, SAMPLE_RATE, FFT_SIZE);
    samples.push({
      x: buildRotatedFeatureVector(feat, i % 12),
      y: 0, // non_chord
      tag: "noise_voice",
    });
  }

  // Shuffle deterministically
  for (let i = samples.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = samples[i];
    samples[i] = samples[j];
    samples[j] = tmp;
  }

  console.log(`Generated ${samples.length} labeled acoustic feature vectors.`);
  return samples;
}

// ============================================================================
// Pure TypeScript MLP Trainer (31 -> 36 ReLU -> 24 ReLU -> 8 Softmax) with Adam
// ============================================================================

interface MLPWeights {
  w1: Float32Array; // H1 * IN
  b1: Float32Array; // H1
  w2: Float32Array; // H2 * H1
  b2: Float32Array; // H2
  w3: Float32Array; // OUT * H2
  b3: Float32Array; // OUT
}

function initWeights(): MLPWeights {
  const initMat = (rows: number, cols: number) => {
    const arr = new Float32Array(rows * cols);
    const scale = Math.sqrt(2 / cols); // He initialization for ReLU
    for (let i = 0; i < arr.length; i++) {
      // Box-Muller Gaussian
      const u1 = Math.max(1e-7, rng());
      const u2 = rng();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      arr[i] = z * scale;
    }
    return arr;
  };
  return {
    w1: initMat(H1, ML_FEATURE_DIM),
    b1: new Float32Array(H1),
    w2: initMat(H2, H1),
    b2: new Float32Array(H2),
    w3: initMat(NUM_CLASSES, H2),
    b3: new Float32Array(NUM_CLASSES),
  };
}

function forward(
  w: MLPWeights,
  x: Float32Array,
  h1Out: Float32Array,
  h2Out: Float32Array,
  probsOut: Float32Array
): void {
  for (let i = 0; i < H1; i++) {
    let sum = w.b1[i];
    const row = i * ML_FEATURE_DIM;
    for (let j = 0; j < ML_FEATURE_DIM; j++) sum += w.w1[row + j] * x[j];
    h1Out[i] = sum > 0 ? sum : 0;
  }
  for (let i = 0; i < H2; i++) {
    let sum = w.b2[i];
    const row = i * H1;
    for (let j = 0; j < H1; j++) sum += w.w2[row + j] * h1Out[j];
    h2Out[i] = sum > 0 ? sum : 0;
  }
  let maxLogit = -Infinity;
  for (let i = 0; i < NUM_CLASSES; i++) {
    let sum = w.b3[i];
    const row = i * H2;
    for (let j = 0; j < H2; j++) sum += w.w3[row + j] * h2Out[j];
    probsOut[i] = sum;
    if (sum > maxLogit) maxLogit = sum;
  }
  let expSum = 0;
  for (let i = 0; i < NUM_CLASSES; i++) {
    const e = Math.exp(probsOut[i] - maxLogit);
    probsOut[i] = e;
    expSum += e;
  }
  for (let i = 0; i < NUM_CLASSES; i++) {
    probsOut[i] /= expSum;
  }
}

function trainMLP(train: Sample[], val: Sample[]): MLPWeights {
  const w = initWeights();
  const params: Float32Array[] = [w.w1, w.b1, w.w2, w.b2, w.w3, w.b3];
  const grads = params.map((p) => new Float32Array(p.length));
  const m = params.map((p) => new Float32Array(p.length));
  const v = params.map((p) => new Float32Array(p.length));

  // Class weights to slightly emphasize chord precision & single-note rejection
  const classCounts = new Float32Array(NUM_CLASSES);
  for (const s of train) classCounts[s.y]++;
  const avgCount = train.length / NUM_CLASSES;
  const classWeights = new Float32Array(NUM_CLASSES);
  for (let c = 0; c < NUM_CLASSES; c++) {
    classWeights[c] = Math.min(2.4, Math.max(0.55, Math.sqrt(avgCount / Math.max(1, classCounts[c]))));
  }
  // Extra weight on rejecting single_note so isolated root/3rd/5th are never mistaken for chords
  classWeights[1] *= 1.25;

  const epochs = 42;
  const batchSize = 64;
  const baseLr = 0.0045;
  const l2 = 0.0004;
  const beta1 = 0.9;
  const beta2 = 0.999;
  const eps = 1e-8;
  let step = 0;

  const h1 = new Float32Array(H1);
  const h2 = new Float32Array(H2);
  const probs = new Float32Array(NUM_CLASSES);
  const dh2 = new Float32Array(H2);
  const dh1 = new Float32Array(H1);

  let bestValAcc = -1;
  let bestSnapshot: MLPWeights | null = null;

  for (let epoch = 1; epoch <= epochs; epoch++) {
    // Shuffle train indices
    for (let i = train.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = train[i];
      train[i] = train[j];
      train[j] = tmp;
    }

    const lr = baseLr * (0.1 + 0.9 * 0.5 * (1 + Math.cos((Math.PI * epoch) / epochs)));
    let epochLoss = 0;

    for (let start = 0; start < train.length; start += batchSize) {
      const end = Math.min(train.length, start + batchSize);
      const bs = end - start;
      for (const g of grads) g.fill(0);

      for (let idx = start; idx < end; idx++) {
        const s = train[idx];
        forward(w, s.x, h1, h2, probs);

        const cw = classWeights[s.y];
        epochLoss += -cw * Math.log(Math.max(1e-7, probs[s.y]));

        // dLogits
        dh2.fill(0);
        for (let c = 0; c < NUM_CLASSES; c++) {
          const dLogit = cw * (probs[c] - (c === s.y ? 1 : 0));
          grads[5][c] += dLogit;
          const row = c * H2;
          for (let j = 0; j < H2; j++) {
            grads[4][row + j] += dLogit * h2[j];
            dh2[j] += dLogit * w.w3[row + j];
          }
        }

        dh1.fill(0);
        for (let j = 0; j < H2; j++) {
          if (h2[j] <= 0) continue;
          const dj = dh2[j];
          grads[3][j] += dj;
          const row = j * H1;
          for (let k = 0; k < H1; k++) {
            grads[2][row + k] += dj * h1[k];
            dh1[k] += dj * w.w2[row + k];
          }
        }

        for (let k = 0; k < H1; k++) {
          if (h1[k] <= 0) continue;
          const dk = dh1[k];
          grads[1][k] += dk;
          const row = k * ML_FEATURE_DIM;
          for (let d = 0; d < ML_FEATURE_DIM; d++) {
            grads[0][row + d] += dk * s.x[d];
          }
        }
      }

      // Adam update
      step++;
      const bc1 = 1 - Math.pow(beta1, step);
      const bc2 = 1 - Math.pow(beta2, step);

      for (let pIdx = 0; pIdx < params.length; pIdx++) {
        const p = params[pIdx];
        const g = grads[pIdx];
        const mp = m[pIdx];
        const vp = v[pIdx];
        const isWeight = pIdx % 2 === 0;
        for (let i = 0; i < p.length; i++) {
          const gi = g[i] / bs + (isWeight ? l2 * p[i] : 0);
          mp[i] = beta1 * mp[i] + (1 - beta1) * gi;
          vp[i] = beta2 * vp[i] + (1 - beta2) * gi * gi;
          const mHat = mp[i] / bc1;
          const vHat = vp[i] / bc2;
          p[i] -= (lr * mHat) / (Math.sqrt(vHat) + eps);
        }
      }
    }

    if (epoch === 1 || epoch % 6 === 0 || epoch === epochs) {
      const valMetrics = evaluate(w, val);
      console.log(
        `Epoch ${String(epoch).padStart(2, " ")}/${epochs} | loss=${(
          epochLoss / train.length
        ).toFixed(4)} | val_acc=${(valMetrics.accuracy * 100).toFixed(
          2
        )}% | chord_acc=${(valMetrics.chordAcc * 100).toFixed(
          2
        )}% | single_note_rej=${(valMetrics.singleNoteRej * 100).toFixed(
          2
        )}% | noise_rej=${(valMetrics.noiseRej * 100).toFixed(2)}%`
      );
      if (valMetrics.accuracy > bestValAcc) {
        bestValAcc = valMetrics.accuracy;
        bestSnapshot = {
          w1: new Float32Array(w.w1),
          b1: new Float32Array(w.b1),
          w2: new Float32Array(w.w2),
          b2: new Float32Array(w.b2),
          w3: new Float32Array(w.w3),
          b3: new Float32Array(w.b3),
        };
      }
    }
  }

  return bestSnapshot ?? w;
}

function evaluate(w: MLPWeights, dataset: Sample[]) {
  const h1 = new Float32Array(H1);
  const h2 = new Float32Array(H2);
  const probs = new Float32Array(NUM_CLASSES);

  let correct = 0;
  let chordTotal = 0;
  let chordCorrect = 0;
  let singleTotal = 0;
  let singleRejected = 0;
  let noiseTotal = 0;
  let noiseRejected = 0;

  for (const s of dataset) {
    forward(w, s.x, h1, h2, probs);
    let pred = 0;
    for (let c = 1; c < NUM_CLASSES; c++) {
      if (probs[c] > probs[pred]) pred = c;
    }
    if (pred === s.y) correct++;

    if (s.y >= 2) {
      chordTotal++;
      if (pred === s.y) chordCorrect++;
    } else if (s.tag === "single_note") {
      singleTotal++;
      // Rejected as a chord if predicted non_chord (0) or single_note (1)
      if (pred < 2) singleRejected++;
    } else if (s.tag === "noise_voice") {
      noiseTotal++;
      if (pred < 2) noiseRejected++;
    }
  }

  return {
    accuracy: correct / Math.max(1, dataset.length),
    chordAcc: chordCorrect / Math.max(1, chordTotal),
    singleNoteRej: singleRejected / Math.max(1, singleTotal),
    noiseRej: noiseRejected / Math.max(1, noiseTotal),
  };
}

function roundArr(arr: Float32Array): number[] {
  return Array.from(arr, (v) => Math.round(v * 10000) / 10000);
}

function main() {
  const corpus = generateCorpus();
  const nTrain = Math.floor(corpus.length * 0.75);
  const nVal = Math.floor(corpus.length * 0.15);
  const trainSet = corpus.slice(0, nTrain);
  const valSet = corpus.slice(nTrain, nTrain + nVal);
  const testSet = corpus.slice(nTrain + nVal);

  console.log(
    `Split: train=${trainSet.length}, val=${valSet.length}, test=${testSet.length}`
  );

  const weights = trainMLP(trainSet, valSet);
  const testMetrics = evaluate(weights, testSet);

  console.log("\n=== HELD-OUT TEST EVALUATION ===");
  console.log(`Overall 8-class Accuracy : ${(testMetrics.accuracy * 100).toFixed(2)}%`);
  console.log(`Polyphonic Chord Accuracy: ${(testMetrics.chordAcc * 100).toFixed(2)}%`);
  console.log(`Single-Note Rejection    : ${(testMetrics.singleNoteRej * 100).toFixed(2)}%`);
  console.log(`Noise/Voice Rejection    : ${(testMetrics.noiseRej * 100).toFixed(2)}%`);

  const outPath = path.resolve("src/lib/audio/trainedChordModel.ts");
  const content = `// Auto-generated by scripts/train-chord-model.ts — DO NOT EDIT MANUALLY
// Trained on ${corpus.length} multi-instrument Karplus-Strong & harmonic acoustic samples
// Held-out test metrics: overall=${(testMetrics.accuracy * 100).toFixed(2)}%, polyphonic_chord=${(testMetrics.chordAcc * 100).toFixed(2)}%, single_note_rejection=${(testMetrics.singleNoteRej * 100).toFixed(2)}%, noise_rejection=${(testMetrics.noiseRej * 100).toFixed(2)}%

export const CHORD_ML_CLASSES = [
  "non_chord",
  "single_note",
  "major",
  "minor",
  "dom7",
  "maj7",
  "sus4",
  "dim",
] as const;

export type ChordMlClass = (typeof CHORD_ML_CLASSES)[number];

export const CHORD_ML_META = {
  inputDim: ${ML_FEATURE_DIM},
  hidden1: ${H1},
  hidden2: ${H2},
  numClasses: ${NUM_CLASSES},
  corpusSize: ${corpus.length},
  testAccuracy: ${Number(testMetrics.accuracy.toFixed(4))},
  chordAccuracy: ${Number(testMetrics.chordAcc.toFixed(4))},
  singleNoteRejection: ${Number(testMetrics.singleNoteRej.toFixed(4))},
  noiseRejection: ${Number(testMetrics.noiseRej.toFixed(4))},
} as const;

export const CHORD_ML_WEIGHTS = {
  w1: new Float32Array(${JSON.stringify(roundArr(weights.w1))}),
  b1: new Float32Array(${JSON.stringify(roundArr(weights.b1))}),
  w2: new Float32Array(${JSON.stringify(roundArr(weights.w2))}),
  b2: new Float32Array(${JSON.stringify(roundArr(weights.b2))}),
  w3: new Float32Array(${JSON.stringify(roundArr(weights.w3))}),
  b3: new Float32Array(${JSON.stringify(roundArr(weights.b3))}),
};
`;

  fs.writeFileSync(outPath, content, "utf8");
  console.log(`\nExported trained ML model to ${outPath} (${(content.length / 1024).toFixed(1)} KB)`);
}

main();
