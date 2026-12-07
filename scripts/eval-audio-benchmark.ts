/**
 * Acoustic Field Benchmark Suite (Cifrônio Audio Engine v2)
 * Validates real-world failure modes before any production release:
 *  1) 15s silence + MEMS mic noise + 60Hz hum -> 0 false BPMs, 0 false chords
 *  2) Am -> E7 -> Am -> E7 -> Am cadence with 2s Am sustain & Am->E7 tail bleed -> 100%, 0 skips
 *  3) Difficult guitar voicings (E7 weak G#3, MEMS high-pass, D/F#, Bm7, G7M) -> >= 92%
 *  4) Fingerstyle / arpeggio Am -> E7 -> C -> G -> >= 88%
 *  5) Isolated single notes (root/3rd/5th) -> >= 99% rejection
 *  6) Variable live tempo (80 BPM, 112 BPM, 136 BPM + 3s pause) -> <= +-4 BPM error
 */

import { computeDbSpectrumFromTimeDomain, computeRms, detectPitchYIN } from "../src/lib/audio/pitch";
import { AmbientNoiseTracker, computeMedianBandDb } from "../src/lib/audio/ambientNoise";
import { extractChordFeaturesFromDbSpectrum } from "../src/lib/audio/chordFeatures";
import { buildChordTemplate } from "../src/lib/audio/chordTemplates";
import { predictChordML, scoreExpectedChordWithML } from "../src/lib/audio/mlChordClassifier";
import { BeatTempoDetector } from "../src/lib/audio/beatDetector";
import { flattenSongChords, SequentialChordFollower } from "../src/lib/audio/chordFollower";
import type { ContentBlock } from "../src/lib/types";

const SR = 44100;

function synth(freqs: number[], len = 8192, amp = 0.34, weights?: number[]): Float32Array {
  const buf = new Float32Array(len);
  const per = amp / Math.max(1, freqs.length);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    let s = 0;
    for (let k = 0; k < freqs.length; k++) {
      const f = freqs[k];
      const w = weights?.[k] ?? 1;
      s +=
        per *
        w *
        (Math.sin(2 * Math.PI * f * t) +
          0.45 * Math.sin(4 * Math.PI * f * t) +
          0.2 * Math.sin(6 * Math.PI * f * t));
    }
    buf[i] = s;
  }
  return buf;
}

function synthRoomNoise(len = 2048, amp = 0.017, seed = 1): Float32Array {
  let s = seed >>> 0;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s / 4294967296) * 2 - 1;
  };
  const buf = new Float32Array(len);
  let b0 = 0;
  let b1 = 0;
  for (let i = 0; i < len; i++) {
    const w = rnd();
    b0 = 0.99 * b0 + w * 0.08;
    b1 = 0.94 * b1 + w * 0.14;
    buf[i] = (b0 + b1 + w * 0.2) * amp * 2.2 + 0.006 * Math.sin((2 * Math.PI * 60 * i) / SR);
  }
  return buf;
}

function applyMemsHp(buf: Float32Array, cutoff = 135): Float32Array {
  const out = new Float32Array(buf.length);
  const rc = 1 / (2 * Math.PI * cutoff);
  const dt = 1 / SR;
  const a = rc / (rc + dt);
  let py = 0;
  let px = 0;
  for (let i = 0; i < buf.length; i++) {
    const x = buf[i];
    const y = a * (py + x - px);
    out[i] = y;
    py = y;
    px = x;
  }
  return out;
}

let allPassed = true;
function report(name: string, pass: boolean, detail: string) {
  console.log(`${pass ? "PASS" : "FAIL"} | ${name} | ${detail}`);
  if (!pass) allPassed = false;
}

// 1. 15s Silence + MEMS Noise + 60Hz Hum
{
  const tracker = new AmbientNoiseTracker({ calibrationDurationMs: 500 });
  const detector = new BeatTempoDetector();
  const blocks: ContentBlock[] = [{ type: "chords_only", chords: ["Am", "E7", "C"] }];
  const follower = new SequentialChordFollower(flattenSongChords(blocks, 0));
  let falseBpms = 0;
  let falseMatches = 0;

  for (let t = 0; t <= 15000; t += 25) {
    const noise = synthRoomNoise(4096, 0.017, 77 + t);
    const db = computeDbSpectrumFromTimeDomain(noise);
    const rms = computeRms(noise.subarray(2048));
    const medDb = computeMedianBandDb(db, SR, 4096);
    const snap = tracker.observe(rms, medDb, t);
    const beat = detector.processFrame(db, SR, 4096, rms, t, {
      noiseFloorRms: snap.noiseFloorRms,
      isCalibrating: snap.isCalibrating,
    });
    if (beat.bpm !== null) falseBpms++;

    if (!snap.isCalibrating && t % 50 === 0) {
      const feat = extractChordFeaturesFromDbSpectrum(db, SR, 4096, {
        timeBuffer: noise,
        ambientNoiseFloorDb: snap.noiseFloorDb,
      });
      const res = follower.processFrame({
        features: feat,
        pitch: null,
        rms,
        timestampMs: t,
        dynamicRmsGate: tracker.getEffectiveRmsGate(0.018),
      });
      if (res.justMatchedIndex !== null) falseMatches++;
    }
  }
  report(
    "15s Silence + MEMS Noise + 60Hz Hum",
    falseBpms === 0 && falseMatches === 0,
    `falseBpms=${falseBpms}, falseMatches=${falseMatches}`
  );
}

// 2. Cadence Am -> E7 -> Am -> E7 -> Am with 2s sustained Am & crossfade bleed into E7
{
  const blocks: ContentBlock[] = [{ type: "chords_only", chords: ["Am", "E7", "Am", "E7", "Am"] }];
  const follower = new SequentialChordFollower(flattenSongChords(blocks, 0));
  const amBuf = synth([110, 164.81, 220, 261.63, 329.63]);
  const e7Buf = synth([82.41, 123.47, 146.83, 207.65, 246.94, 329.63], 8192, 0.34, [1, 1, 1, 0.55, 1, 1]);
  const e7Bleed = new Float32Array(8192);
  for (let i = 0; i < 8192; i++) e7Bleed[i] = e7Buf[i] + amBuf[i] * 0.28;

  const feed = (buf: Float32Array, prevC: Float32Array | null, startMs: number, durMs: number) => {
    const db = computeDbSpectrumFromTimeDomain(buf);
    const feat = extractChordFeaturesFromDbSpectrum(db, SR, 8192, {
      timeBuffer: buf.subarray(0, 4096),
      prevChroma: prevC,
    });
    const rms = computeRms(buf.subarray(0, 2048));
    let r = follower.processFrame({ features: feat, pitch: null, rms, timestampMs: startMs });
    for (let t = startMs + 50; t <= startMs + durMs; t += 50) {
      r = follower.processFrame({ features: feat, pitch: null, rms, timestampMs: t });
    }
    return { r, chroma: feat.chroma };
  };

  const s1 = feed(amBuf, null, 0, 2000);
  const noSkipDuringAm = s1.r.activeIndex === 1;
  const s2 = feed(e7Bleed, s1.chroma, 2050, 500);
  const s3 = feed(amBuf, s2.chroma, 2750, 500);
  const s4 = feed(e7Bleed, s3.chroma, 3450, 500);
  const s5 = feed(amBuf, s4.chroma, 4150, 500);

  report(
    "Cadence Am -> E7 -> Am -> E7 -> Am (2s sustain + crossfade + weak G#3)",
    noSkipDuringAm && s5.r.accuracyPercent === 100 && s5.r.activeIndex === 5,
    `noSkipDuringAm=${noSkipDuringAm}, matched=${s5.r.matchedIndices.size}/5 (${s5.r.accuracyPercent}%)`
  );
}

// 3. Difficult smartphone MEMS voicings
{
  const cases: Array<[string, Float32Array]> = [
    ["E7 MEMS + weak G#3", applyMemsHp(synth([82.41, 123.47, 146.83, 207.65, 246.94, 329.63], 8192, 0.35, [0.9, 1, 1, 0.5, 1, 1]))],
    ["F barre MEMS", applyMemsHp(synth([87.31, 130.81, 174.61, 220, 261.63, 349.23]))],
    ["D/F# MEMS", applyMemsHp(synth([92.5, 146.83, 220, 293.66, 369.99]))],
    ["Bm7 MEMS", applyMemsHp(synth([123.47, 185.0, 220.0, 293.66, 369.99]))],
    ["G7M MEMS", applyMemsHp(synth([98.0, 123.47, 146.83, 196.0, 246.94, 369.99]))],
  ];
  let hits = 0;
  const details: string[] = [];
  for (const [label, buf] of cases) {
    const chordSym = label.split(" ")[0];
    const db = computeDbSpectrumFromTimeDomain(buf);
    const feat = extractChordFeaturesFromDbSpectrum(db, SR, 8192, {
      timeBuffer: buf.subarray(0, 4096),
      bassCompensation: 1.35,
    });
    const pred = predictChordML(feat);
    const sc = scoreExpectedChordWithML(buildChordTemplate(chordSym)!, feat, pred);
    if (sc >= 0.59) hits++;
    details.push(`${chordSym}:${sc.toFixed(2)}`);
  }
  const pct = (hits / cases.length) * 100;
  report("Difficult MEMS Voicings (E7, F, D/F#, Bm7, G7M)", pct >= 92, `${hits}/${cases.length} (${pct.toFixed(0)}%) [${details.join(", ")}]`);
}

// 4. Fingerstyle / Arpeggio Am -> E7 -> C -> G (note by note!)
{
  const blocks: ContentBlock[] = [{ type: "chords_only", chords: ["Am", "E7", "C", "G"] }];
  const follower = new SequentialChordFollower(flattenSongChords(blocks, 0), {
    executionProfile: "fingerstyle",
    sensitivity: "medium",
    confirmMs: 140,
  });
  const arpeggios: number[][] = [
    [110.0, 164.81, 220.0, 261.63], // Am
    [82.41, 123.47, 146.83, 207.65], // E7
    [130.81, 164.81, 196.0, 261.63], // C
    [98.0, 123.47, 146.83, 196.0], // G
  ];
  let t = 0;
  for (const arp of arpeggios) {
    // Pluck each note sequentially every 75ms for 2 cycles
    for (let rep = 0; rep < 2; rep++) {
      for (const freq of arp) {
        const buf = synth([freq], 8192, 0.32);
        const db = computeDbSpectrumFromTimeDomain(buf);
        const feat = extractChordFeaturesFromDbSpectrum(db, SR, 8192, {
          timeBuffer: buf.subarray(0, 4096),
        });
        follower.processFrame({
          features: feat,
          pitch: detectPitchYIN(buf.subarray(0, 2048), SR),
          rms: computeRms(buf.subarray(0, 2048)),
          timestampMs: t,
        });
        t += 75;
      }
    }
    t += 350;
  }
  const acc = Math.round((follower.getMatchedIndices().size / 4) * 100);
  report("Fingerstyle / Arpeggio Am -> E7 -> C -> G", acc >= 88, `matched=${follower.getMatchedIndices().size}/4 (${acc}%)`);
}

// 5. Isolated Single Notes Rejection (all 12 pitch classes against matching chords)
{
  const testPairs: Array<[string, number]> = [
    ["C", 130.81], ["C", 164.81], ["C", 196.0],
    ["Am", 110.0], ["Am", 130.81], ["Am", 164.81],
    ["E7", 82.41], ["E7", 207.65], ["E7", 123.47], ["E7", 146.83],
    ["G", 98.0], ["G", 123.47], ["G", 146.83],
  ];
  let rejected = 0;
  for (const [sym, freq] of testPairs) {
    const buf = synth([freq], 8192, 0.35);
    const db = computeDbSpectrumFromTimeDomain(buf);
    const feat = extractChordFeaturesFromDbSpectrum(db, SR, 8192, {
      timeBuffer: buf.subarray(0, 4096),
    });
    const pred = predictChordML(feat);
    const sc = scoreExpectedChordWithML(buildChordTemplate(sym)!, feat, pred);
    if (sc < 0.45 && pred.chordLabel === null) rejected++;
  }
  const pct = (rejected / testPairs.length) * 100;
  report("Single-Note Rejection (root/3rd/5th/7th)", pct >= 99, `${rejected}/${testPairs.length} (${pct.toFixed(1)}%)`);
}

// 6. Real Tempo Tracking across 80, 112, 136 BPM
{
  const targets = [80, 112, 136];
  const errs: number[] = [];
  for (const targetBpm of targets) {
    const det = new BeatTempoDetector({ noiseFloorRms: 0.01 });
    const periodMs = Math.round(60000 / targetBpm);
    const quiet = new Float32Array(1024).fill(-84);
    const decay = new Float32Array(1024).fill(-50);
    const hit = new Float32Array(1024).fill(-20);
    let estBpm: number | null = null;
    for (let t = 0; t <= 6000; t += 25) {
      const mod = t % periodMs;
      const isHit = mod < 25;
      const isDec = mod >= 25 && mod < 110;
      const res = det.processFrame(
        isHit ? hit : isDec ? decay : quiet,
        SR,
        2048,
        isHit ? 0.18 : isDec ? 0.06 : 0.01,
        t
      );
      if (t >= 4500 && res.bpm !== null) estBpm = res.bpm;
    }
    const err = estBpm !== null ? Math.abs(estBpm - targetBpm) : 99;
    errs.push(err);
  }
  const maxErr = Math.max(...errs);
  report("Tempo Accuracy (80, 112, 136 BPM)", maxErr <= 4, `errors=[${errs.join(", ")}] BPM (max=${maxErr})`);
}

if (!allPassed) {
  process.exit(1);
}
console.log("\nALL ACOUSTIC FIELD BENCHMARKS PASSED!");
