/**
 * Acoustic Corpus Generator & Neural Chord Classifier Trainer v2 (Cifrônio ML Engine)
 *
 * Trains a 43 -> 52 -> 32 -> 8 transposition-invariant MLP using the EXACT browser DSP:
 *  - High-resolution Goertzel bass CQT (73–330 Hz) + peak-picked HPCP + positive deltaChroma
 *  - Realistic field conditions:
 *      1) Clean multi-instrument chords (Karplus-Strong nylon, steel, cavaquinho, open/barre/inversions)
 *      2) Crossfade / transition bleed samples (e.g. Am residual sustain bleeding into E7!)
 *      3) Smartphone MEMS microphone EQ simulation (high-pass bass roll-off + weak fretted 3rd G#3)
 *      4) Fingerpicked / arpeggiated chord spreads
 *      5) Hard negatives: isolated single notes (root/3rd/5th), incomplete dyads,
 *         60Hz hum + room noise + vocal formants + percussive hits, and wrong-root rotations.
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
const H1 = 52;
const H2 = 32;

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

const rng = createRng(20261208);
const randRange = (lo: number, hi: number) => lo + rng() * (hi - lo);
const randChoice = <T,>(arr: readonly T[]): T =>
  arr[Math.floor(rng() * arr.length)];

function midiToFreq(midi: number, detuneCents = 0): number {
  return 440 * Math.pow(2, (midi - 69 + detuneCents / 100) / 12);
}

/**
 * Simple 1-pole high-pass filter simulating smartphone MEMS mic low-end roll-off (100–170 Hz).
 */
function applyMemsMicHighPass(buf: Float32Array, cutoffHz: number): void {
  const rc = 1 / (2 * Math.PI * cutoffHz);
  const dt = 1 / SAMPLE_RATE;
  const alpha = rc / (rc + dt);
  let prevY = 0;
  let prevX = 0;
  for (let i = 0; i < buf.length; i++) {
    const x = buf[i];
    const y = alpha * (prevY + x - prevX);
    buf[i] = y;
    prevY = y;
    prevX = x;
  }
}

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
  const brightness =
    instrument === "steel" ? 0.62 : instrument === "cavaquinho" ? 0.56 : 0.44;
  for (let i = 0; i < period; i++) {
    const noise = rng() * 2 - 1;
    const smooth = Math.sin((2 * Math.PI * i) / period);
    ring[i] = (brightness * noise + (1 - brightness) * smooth) * amplitude;
  }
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
    ring[idx] = decay * (lpBlend * cur + (1 - lpBlend) * next);
    out[n] += cur;
    idx = (idx + 1) % period;
  }
}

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

function addRoomNoise(buf: Float32Array, noiseRms: number, addHum = false): void {
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  const humAmp = addHum ? randRange(0.004, 0.02) : 0;
  const humFreq = rng() < 0.5 ? 60 : 50;
  for (let i = 0; i < buf.length; i++) {
    const white = rng() * 2 - 1;
    b0 = 0.997 * b0 + white * 0.029;
    b1 = 0.985 * b1 + white * 0.032;
    b2 = 0.95 * b2 + white * 0.048;
    const pink = (b0 + b1 + b2 + white * 0.18) * 1.4;
    const hum = humAmp > 0 ? humAmp * Math.sin((2 * Math.PI * humFreq * i) / SAMPLE_RATE) : 0;
    buf[i] += pink * noiseRms + hum;
  }
}

function synthVoiceOrPercussionNoise(length: number): Float32Array {
  const buf = new Float32Array(length);
  const mode = rng();
  if (mode < 0.35) {
    addRoomNoise(buf, randRange(0.012, 0.12), rng() < 0.5);
  } else if (mode < 0.72) {
    const f0 = randRange(110, 340);
    const vibRate = randRange(4.5, 6.5);
    const vibDepth = randRange(0.01, 0.032);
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
    addRoomNoise(buf, randRange(0.01, 0.045));
  } else {
    const hitCount = 1 + Math.floor(rng() * 3);
    for (let h = 0; h < hitCount; h++) {
      const start = Math.floor(rng() * (length - 1200));
      const fBody = randRange(90, 165);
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
  2: { required: [0, 4, 7], optional: [0, 7, 12, 2, 9] }, // major
  3: { required: [0, 3, 7], optional: [0, 7, 10, 12, 2] }, // minor
  4: { required: [0, 4, 7, 10], optional: [0, 12, 2] }, // dom7
  5: { required: [0, 4, 7, 11], optional: [0, 12, 2] }, // maj7
  6: { required: [0, 5, 7], optional: [0, 10, 12, 2] }, // sus4
  7: { required: [0, 3, 6], optional: [9, 10, 12] }, // dim
};

function buildRealisticGuitarVoicing(
  rootPc: number,
  classId: number
): Array<{ midi: number; gain: number }> {
  const spec = CHORD_INTERVAL_TEMPLATES[classId];
  const instrumentOctaveBase = randChoice([40, 43, 45, 48, 50]);
  const rootBass =
    instrumentOctaveBase + ((rootPc - (instrumentOctaveBase % 12) + 12) % 12);
  const useInversion = rng() < 0.22;
  const notes: Array<{ midi: number; gain: number }> = [];

  // Occasionally simulate weaker fretted 3rd (e.g. G#3 in open E7 vs loud open strings!)
  const weakThird = rng() < 0.28;

  if (useInversion) {
    const invInterval = randChoice([spec.required[1], spec.required[2]]);
    notes.push({
      midi: rootBass + invInterval - (invInterval > 5 ? 12 : 0),
      gain: randRange(0.85, 1.2),
    });
    notes.push({ midi: rootBass + 12, gain: randRange(0.8, 1.1) });
  } else {
    notes.push({ midi: rootBass, gain: randRange(0.95, 1.3) });
  }

  for (const iv of spec.required) {
    if (iv === 0 && !useInversion && rng() < 0.35) continue;
    const octaveShift = rng() < 0.55 ? 12 : 0;
    let m = rootBass + iv + octaveShift;
    while (m < 45) m += 12;
    while (m > 74) m -= 12;
    const isThird = iv === 3 || iv === 4;
    const gain =
      isThird && weakThird ? randRange(0.32, 0.55) : randRange(0.7, 1.25);
    notes.push({ midi: m, gain });
  }

  const extraCount = 1 + Math.floor(rng() * 2);
  for (let i = 0; i < extraCount; i++) {
    const iv = randChoice([...spec.required, ...spec.optional]);
    let m = rootBass + iv + randChoice([12, 24]);
    while (m > 76) m -= 12;
    if (m >= 40) notes.push({ midi: m, gain: randRange(0.6, 1.15) });
  }

  return notes.sort((a, b) => a.midi - b.midi);
}

function synthAudioFromNotes(
  notes: Array<{ midi: number; gain: number }>,
  options?: { arpeggio?: boolean; memsMic?: boolean }
): Float32Array {
  const preRoll = options?.arpeggio
    ? Math.floor(randRange(2600, 5200))
    : Math.floor(randRange(1000, 4400));
  const totalLen = preRoll + FFT_SIZE;
  const full = new Float32Array(totalLen);
  const instrument = randChoice(["nylon", "steel", "cavaquinho"] as const);
  const useKarplus = rng() < 0.65;
  const strumStepSamples = options?.arpeggio
    ? Math.floor(randRange(900, 1800))
    : Math.floor(randRange(140, 680));
  const baseAmp = randRange(0.18, 0.42) / Math.sqrt(Math.max(1, notes.length));

  notes.forEach(({ midi, gain }, idx) => {
    const detune = randRange(-15, 15);
    const freq = midiToFreq(midi, detune);
    const amp = baseAmp * gain;
    const start = Math.min(preRoll - 200, idx * strumStepSamples);
    if (useKarplus) {
      synthPluckedString(freq, totalLen, instrument, amp, Math.max(0, start), full);
    } else {
      synthHarmonicString(freq, totalLen, instrument, amp, Math.max(0, start), full);
    }
  });

  const copy = new Float32Array(full.subarray(preRoll, preRoll + FFT_SIZE));
  if (options?.memsMic) {
    applyMemsMicHighPass(copy, randRange(105, 168));
  }
  addRoomNoise(copy, randRange(0.001, 0.028), rng() < 0.25);
  return copy;
}

interface Sample {
  x: Float32Array;
  y: number;
  tag: string;
}

function generateCorpus(): Sample[] {
  const samples: Sample[] = [];
  console.log(
    "Generating realistic field corpus v2 (Karplus-Strong + crossfade bleed + MEMS mic + arpeggios + negatives)..."
  );

  const chordClasses = [2, 3, 4, 5, 6, 7];

  // 1. Standard + MEMS + Arpeggiated polyphonic chords (460 per class = 2760 chords)
  for (const classId of chordClasses) {
    for (let i = 0; i < 460; i++) {
      const rootPc = i % 12;
      const voicing = buildRealisticGuitarVoicing(rootPc, classId);
      const memsMic = rng() < 0.35;
      const arpeggio = rng() < 0.16;
      const pcm = synthAudioFromNotes(voicing, { memsMic, arpeggio });
      const db = computeDbSpectrumFromTimeDomain(pcm);
      const feat = extractChordFeaturesFromDbSpectrum(db, SAMPLE_RATE, FFT_SIZE, {
        timeBuffer: pcm.subarray(0, 4096),
      });

      samples.push({
        x: buildRotatedFeatureVector(feat, rootPc),
        y: classId,
        tag: `chord_${CLASS_NAMES[classId]}`,
      });

      // Hard-negative rotations
      const hardOffsets = [3, 4, 5, 7, 9, ((1 + Math.floor(rng() * 11)) % 12)];
      const chosenNegs = new Set<number>();
      while (chosenNegs.size < 3) {
        const off = randChoice(hardOffsets);
        if (off !== 0) chosenNegs.add((rootPc + off) % 12);
      }
      for (const negRoot of chosenNegs) {
        samples.push({
          x: buildRotatedFeatureVector(feat, negRoot),
          y: 0,
          tag: "hard_neg_rotation",
        });
      }
    }
  }

  // 2. Crossfade / Transition-Bleed Chords (e.g. Am -> E7, G -> D7, C -> G/B, Dm -> A7!)
  // Teaches the neural network to recognize the incoming chord even with 18%–45% tail of previous chord!
  const crossfadePerClass = 220;
  for (const classId of chordClasses) {
    for (let i = 0; i < crossfadePerClass; i++) {
      const targetRoot = i % 12;
      // Common musical predecessor intervals: IV (+5), V (+7), vi (+9), ii (+2), iii (+4)
      const prevRoot = (targetRoot + randChoice([5, 7, 9, 2, 4, 3])) % 12;
      const prevClass = randChoice([2, 3, 4]);

      const prevPcm = synthAudioFromNotes(
        buildRealisticGuitarVoicing(prevRoot, prevClass)
      );
      const prevDb = computeDbSpectrumFromTimeDomain(prevPcm);
      const prevFeat = extractChordFeaturesFromDbSpectrum(
        prevDb,
        SAMPLE_RATE,
        FFT_SIZE,
        { timeBuffer: prevPcm.subarray(0, 4096) }
      );

      const targetPcm = synthAudioFromNotes(
        buildRealisticGuitarVoicing(targetRoot, classId),
        { memsMic: rng() < 0.3 }
      );

      // Mix residual tail (18% - 45%) of previous chord into target chord
      const bleedRatio = randRange(0.18, 0.45);
      const mixed = new Float32Array(FFT_SIZE);
      for (let n = 0; n < FFT_SIZE; n++) {
        mixed[n] = targetPcm[n] + prevPcm[n] * bleedRatio;
      }

      const mixedDb = computeDbSpectrumFromTimeDomain(mixed);
      const mixedFeat = extractChordFeaturesFromDbSpectrum(
        mixedDb,
        SAMPLE_RATE,
        FFT_SIZE,
        {
          timeBuffer: mixed.subarray(0, 4096),
          prevChroma: prevFeat.chroma,
        }
      );

      // Positive: incoming target chord MUST be recognized despite tail bleed!
      samples.push({
        x: buildRotatedFeatureVector(mixedFeat, targetRoot),
        y: classId,
        tag: "crossfade_target",
      });

      // Hard negative: the fading previous chord must NOT win over the incoming chord!
      if (prevRoot !== targetRoot) {
        samples.push({
          x: buildRotatedFeatureVector(mixedFeat, prevRoot),
          y: 0,
          tag: "crossfade_prev_neg",
        });
      }
    }
  }

  // 3. Single-note negatives (isolated root, 3rd, 5th — must NEVER trigger chords!)
  for (let i = 0; i < 1200; i++) {
    const pc = i % 12;
    const octaveMidi =
      randChoice([40, 45, 50, 55, 59, 64]) + ((pc - 4 + 12) % 12);
    const notes =
      rng() < 0.8
        ? [{ midi: octaveMidi, gain: 1.0 }]
        : [
            { midi: octaveMidi, gain: 1.0 },
            { midi: octaveMidi + 12, gain: 0.7 },
          ];
    const pcm = synthAudioFromNotes(notes, { memsMic: rng() < 0.3 });
    const db = computeDbSpectrumFromTimeDomain(pcm);
    const feat = extractChordFeaturesFromDbSpectrum(db, SAMPLE_RATE, FFT_SIZE, {
      timeBuffer: pcm.subarray(0, 4096),
    });

    const perspectives = [0, 8, 9, 5];
    samples.push({
      x: buildRotatedFeatureVector(feat, (pc + perspectives[i % 4]) % 12),
      y: 1,
      tag: "single_note",
    });
    samples.push({
      x: buildRotatedFeatureVector(feat, (pc + perspectives[(i + 1) % 4]) % 12),
      y: 1,
      tag: "single_note",
    });
  }

  // 4. Incomplete dyads -> class 1
  for (let i = 0; i < 450; i++) {
    const pc = i % 12;
    const base = 45 + pc;
    const interval = randChoice([3, 4, 7]);
    const pcm = synthAudioFromNotes([
      { midi: base, gain: 1.0 },
      { midi: base + interval, gain: 0.9 },
    ]);
    const db = computeDbSpectrumFromTimeDomain(pcm);
    const feat = extractChordFeaturesFromDbSpectrum(db, SAMPLE_RATE, FFT_SIZE, {
      timeBuffer: pcm.subarray(0, 4096),
    });
    samples.push({
      x: buildRotatedFeatureVector(feat, pc),
      y: 1,
      tag: "incomplete_dyad",
    });
  }

  // 5. Ambient noise, hum, vocal formants, percussion -> class 0
  for (let i = 0; i < 1000; i++) {
    const pcm = synthVoiceOrPercussionNoise(FFT_SIZE);
    const db = computeDbSpectrumFromTimeDomain(pcm);
    const feat = extractChordFeaturesFromDbSpectrum(db, SAMPLE_RATE, FFT_SIZE, {
      timeBuffer: pcm.subarray(0, 4096),
    });
    samples.push({
      x: buildRotatedFeatureVector(feat, i % 12),
      y: 0,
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

interface MLPWeights {
  w1: Float32Array;
  b1: Float32Array;
  w2: Float32Array;
  b2: Float32Array;
  w3: Float32Array;
  b3: Float32Array;
}

function initWeights(): MLPWeights {
  const initMat = (rows: number, cols: number) => {
    const arr = new Float32Array(rows * cols);
    const scale = Math.sqrt(2 / cols);
    for (let i = 0; i < arr.length; i++) {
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
  for (let i = 0; i < NUM_CLASSES; i++) probsOut[i] /= expSum;
}

function evaluate(w: MLPWeights, dataset: Sample[]) {
  const h1 = new Float32Array(H1);
  const h2 = new Float32Array(H2);
  const probs = new Float32Array(NUM_CLASSES);

  let correct = 0;
  let chordTotal = 0;
  let chordCorrect = 0;
  let crossTotal = 0;
  let crossCorrect = 0;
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

    if (s.tag === "crossfade_target") {
      crossTotal++;
      if (pred === s.y) crossCorrect++;
    }
    if (s.y >= 2) {
      chordTotal++;
      if (pred === s.y) chordCorrect++;
    } else if (s.tag === "single_note") {
      singleTotal++;
      if (pred < 2) singleRejected++;
    } else if (s.tag === "noise_voice") {
      noiseTotal++;
      if (pred < 2) noiseRejected++;
    }
  }

  return {
    accuracy: correct / Math.max(1, dataset.length),
    chordAcc: chordCorrect / Math.max(1, chordTotal),
    crossfadeAcc: crossCorrect / Math.max(1, crossTotal),
    singleNoteRej: singleRejected / Math.max(1, singleTotal),
    noiseRej: noiseRejected / Math.max(1, noiseTotal),
  };
}

function trainMLP(train: Sample[], val: Sample[]): MLPWeights {
  const w = initWeights();
  const params: Float32Array[] = [w.w1, w.b1, w.w2, w.b2, w.w3, w.b3];
  const grads = params.map((p) => new Float32Array(p.length));
  const m = params.map((p) => new Float32Array(p.length));
  const v = params.map((p) => new Float32Array(p.length));

  const classCounts = new Float32Array(NUM_CLASSES);
  for (const s of train) classCounts[s.y]++;
  const avgCount = train.length / NUM_CLASSES;
  const classWeights = new Float32Array(NUM_CLASSES);
  for (let c = 0; c < NUM_CLASSES; c++) {
    classWeights[c] = Math.min(
      2.4,
      Math.max(0.55, Math.sqrt(avgCount / Math.max(1, classCounts[c])))
    );
  }
  classWeights[1] *= 1.25;
  classWeights[4] *= 1.1; // Slight emphasis on dom7 clarity (E7, A7, D7, G7)

  const epochs = 44;
  const batchSize = 64;
  const baseLr = 0.004;
  const l2 = 0.00035;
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
    for (let i = train.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = train[i];
      train[i] = train[j];
      train[j] = tmp;
    }

    const lr =
      baseLr * (0.1 + 0.9 * 0.5 * (1 + Math.cos((Math.PI * epoch) / epochs)));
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
      const vm = evaluate(w, val);
      console.log(
        `Epoch ${String(epoch).padStart(2, " ")}/${epochs} | loss=${(
          epochLoss / train.length
        ).toFixed(4)} | val_acc=${(vm.accuracy * 100).toFixed(
          2
        )}% | chord=${(vm.chordAcc * 100).toFixed(2)}% | crossfade=${(
          vm.crossfadeAcc * 100
        ).toFixed(2)}% | single_rej=${(vm.singleNoteRej * 100).toFixed(
          2
        )}% | noise_rej=${(vm.noiseRej * 100).toFixed(2)}%`
      );
      if (vm.accuracy > bestValAcc) {
        bestValAcc = vm.accuracy;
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
  const tm = evaluate(weights, testSet);

  console.log("\n=== HELD-OUT TEST EVALUATION (ML v2) ===");
  console.log(`Overall 8-class Accuracy : ${(tm.accuracy * 100).toFixed(2)}%`);
  console.log(`Polyphonic Chord Accuracy: ${(tm.chordAcc * 100).toFixed(2)}%`);
  console.log(`Crossfade Transition Acc : ${(tm.crossfadeAcc * 100).toFixed(2)}%`);
  console.log(`Single-Note Rejection    : ${(tm.singleNoteRej * 100).toFixed(2)}%`);
  console.log(`Noise/Voice Rejection    : ${(tm.noiseRej * 100).toFixed(2)}%`);

  const outPath = path.resolve("src/lib/audio/trainedChordModel.ts");
  const content = `// Auto-generated by scripts/train-chord-model.ts (ML Engine v2) — DO NOT EDIT MANUALLY
// Trained on ${corpus.length} multi-instrument Karplus-Strong, Crossfade-Bleed, MEMS-Mic & Arpeggio samples
// Held-out test metrics: overall=${(tm.accuracy * 100).toFixed(2)}%, chord=${(tm.chordAcc * 100).toFixed(2)}%, crossfade=${(tm.crossfadeAcc * 100).toFixed(2)}%, single_note_rej=${(tm.singleNoteRej * 100).toFixed(2)}%, noise_rej=${(tm.noiseRej * 100).toFixed(2)}%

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
  version: 2,
  inputDim: ${ML_FEATURE_DIM},
  hidden1: ${H1},
  hidden2: ${H2},
  numClasses: ${NUM_CLASSES},
  corpusSize: ${corpus.length},
  testAccuracy: ${Number(tm.accuracy.toFixed(4))},
  chordAccuracy: ${Number(tm.chordAcc.toFixed(4))},
  crossfadeAccuracy: ${Number(tm.crossfadeAcc.toFixed(4))},
  singleNoteRejection: ${Number(tm.singleNoteRej.toFixed(4))},
  noiseRejection: ${Number(tm.noiseRej.toFixed(4))},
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
  console.log(
    `\nExported trained ML v2 model to ${outPath} (${(content.length / 1024).toFixed(1)} KB)`
  );
}

main();
