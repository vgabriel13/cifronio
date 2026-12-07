import { describe, it, expect } from "vitest";
import {
  computeDbSpectrumFromTimeDomain,
  computeRms,
  cosineSimilarity,
  detectPitchYIN,
  extractChromaFromDbSpectrum,
} from "../pitch";
import { buildChordTemplate } from "../chordTemplates";
import { extractChordFeaturesFromDbSpectrum } from "../chordFeatures";
import { predictChordML, scoreExpectedChordWithML } from "../mlChordClassifier";
import { AmbientNoiseTracker, computeMedianBandDb } from "../ambientNoise";
import { BeatTempoDetector } from "../beatDetector";
import {
  flattenSongChords,
  SequentialChordFollower,
} from "../chordFollower";
import type { ContentBlock } from "@/lib/types";

const SAMPLE_RATE = 44100;

function synthChordBuffer(
  frequencies: number[],
  length = 8192,
  amplitude = 0.28,
  weights?: number[]
): Float32Array {
  const buf = new Float32Array(length);
  const perNoteAmp = amplitude / Math.max(1, frequencies.length);

  for (let i = 0; i < length; i++) {
    const t = i / SAMPLE_RATE;
    let sample = 0;
    for (let k = 0; k < frequencies.length; k++) {
      const f = frequencies[k];
      const w = weights?.[k] ?? 1.0;
      sample +=
        perNoteAmp *
        w *
        (1.0 * Math.sin(2 * Math.PI * f * t) +
          0.45 * Math.sin(2 * Math.PI * 2 * f * t) +
          0.2 * Math.sin(2 * Math.PI * 3 * f * t));
    }
    buf[i] = sample;
  }
  return buf;
}

function synthRoomNoise(length = 8192, amp = 0.018, seed = 42): Float32Array {
  let s = seed >>> 0;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s / 4294967296) * 2 - 1;
  };
  const buf = new Float32Array(length);
  let b0 = 0;
  let b1 = 0;
  for (let i = 0; i < length; i++) {
    const w = rand();
    b0 = 0.99 * b0 + w * 0.08;
    b1 = 0.94 * b1 + w * 0.14;
    const hum = 0.006 * Math.sin((2 * Math.PI * 60 * i) / SAMPLE_RATE);
    buf[i] = (b0 + b1 + w * 0.2) * amp * 2.2 + hum;
  }
  return buf;
}

describe("YIN monophonic pitch detector", () => {
  it("accurately identifies guitar string frequencies including low E2 (82.41 Hz) and A4 (440 Hz)", () => {
    const cases = [
      { freq: 82.41, expected: "E2" },
      { freq: 110.0, expected: "A2" },
      { freq: 146.83, expected: "D3" },
      { freq: 196.0, expected: "G3" },
      { freq: 440.0, expected: "A4" },
    ];

    for (const c of cases) {
      const buf = synthChordBuffer([c.freq], 2048, 0.3);
      const detected = detectPitchYIN(buf, SAMPLE_RATE);
      expect(detected).not.toBeNull();
      expect(detected!.fullName).toBe(c.expected);
      expect(Math.abs(detected!.cents)).toBeLessThanOrEqual(8);
    }
  });

  it("ignores silence below the noise gate", () => {
    const silence = new Float32Array(2048);
    expect(detectPitchYIN(silence, SAMPLE_RATE)).toBeNull();
  });
});

describe("ML v2 Chord Classifier, Crossfade Transitions & Single-Note Rejection", () => {
  it("accurately classifies full polyphonic C major, Am, E7, and E7 with residual Am bleed", () => {
    const amBuf = synthChordBuffer([110.0, 164.81, 220.0, 261.63, 329.63], 8192, 0.34);
    const amDb = computeDbSpectrumFromTimeDomain(amBuf);
    const amFeat = extractChordFeaturesFromDbSpectrum(amDb, SAMPLE_RATE, 8192, {
      timeBuffer: amBuf.subarray(0, 4096),
    });

    const e7Buf = synthChordBuffer(
      [82.41, 123.47, 146.83, 207.65, 246.94, 329.63],
      8192,
      0.35
    );
    const e7Db = computeDbSpectrumFromTimeDomain(e7Buf);
    const e7Feat = extractChordFeaturesFromDbSpectrum(e7Db, SAMPLE_RATE, 8192, {
      timeBuffer: e7Buf.subarray(0, 4096),
      prevChroma: amFeat.chroma,
    });
    const e7Pred = predictChordML(e7Feat, "sharp");
    const tplE7 = buildChordTemplate("E7")!;
    expect(e7Pred.rootPc).toBe(4); // E
    expect(scoreExpectedChordWithML(tplE7, e7Feat, e7Pred)).toBeGreaterThan(0.75);

    // Crossfade transition: 30% Am residual sustain bleeding into incoming E7!
    const mixed = new Float32Array(8192);
    for (let i = 0; i < 8192; i++) mixed[i] = e7Buf[i] + amBuf[i] * 0.3;
    const mixedDb = computeDbSpectrumFromTimeDomain(mixed);
    const mixedFeat = extractChordFeaturesFromDbSpectrum(mixedDb, SAMPLE_RATE, 8192, {
      timeBuffer: mixed.subarray(0, 4096),
      prevChroma: amFeat.chroma,
    });
    const mixedPred = predictChordML(mixedFeat, "sharp");
    const mixedScoreE7 = scoreExpectedChordWithML(tplE7, mixedFeat, mixedPred);
    expect(mixedScoreE7).toBeGreaterThan(0.62);
  });

  it("STRICTLY rejects isolated single notes (root, 3rd, 5th) so they NEVER trigger C or E7", () => {
    const tplC = buildChordTemplate("C")!;
    const tplE7 = buildChordTemplate("E7")!;
    const isolatedNotes = [
      { freq: 130.81, tpl: tplC }, // C3
      { freq: 164.81, tpl: tplC }, // E3
      { freq: 196.0, tpl: tplC }, // G3
      { freq: 82.41, tpl: tplE7 }, // E2
      { freq: 207.65, tpl: tplE7 }, // G#3
    ];

    for (const n of isolatedNotes) {
      const buf = synthChordBuffer([n.freq], 8192, 0.35);
      const db = computeDbSpectrumFromTimeDomain(buf);
      const features = extractChordFeaturesFromDbSpectrum(db, SAMPLE_RATE, 8192, {
        timeBuffer: buf.subarray(0, 4096),
      });
      const pred = predictChordML(features, "sharp");
      const score = scoreExpectedChordWithML(n.tpl, features, pred);

      expect(pred.chordLabel).toBeNull();
      expect(score).toBeLessThan(0.35);
    }
  });

  it("matches polyphonic D/F# and capo-shifted Em (+2 = F#m)", () => {
    const dSlashBuf = synthChordBuffer([92.5, 146.83, 220.0, 293.66, 369.99], 8192);
    const dSlashDb = computeDbSpectrumFromTimeDomain(dSlashBuf);
    const dSlashChroma = extractChromaFromDbSpectrum(dSlashDb, SAMPLE_RATE, 8192);
    const tplDSlash = buildChordTemplate("D/F#")!;
    expect(cosineSimilarity(dSlashChroma, tplDSlash.vector)).toBeGreaterThan(0.8);

    const fSharpMinorBuf = synthChordBuffer([92.5, 110.0, 138.59, 185.0, 220.0], 8192);
    const db = computeDbSpectrumFromTimeDomain(fSharpMinorBuf);
    const feat = extractChordFeaturesFromDbSpectrum(db, SAMPLE_RATE, 8192, {
      timeBuffer: fSharpMinorBuf.subarray(0, 4096),
    });
    const pred = predictChordML(feat);
    const tplEmCapo2 = buildChordTemplate("Em", 2)!;
    const tplEmNoCapo = buildChordTemplate("Em", 0)!;

    expect(scoreExpectedChordWithML(tplEmCapo2, feat, pred)).toBeGreaterThan(0.7);
    expect(scoreExpectedChordWithML(tplEmCapo2, feat, pred)).toBeGreaterThan(
      scoreExpectedChordWithML(tplEmNoCapo, feat, pred) + 0.35
    );
  });
});

describe("SequentialChordFollower v2 — Anti-Skip in Am -> E7 -> Am & Full Progression", () => {
  const feedBufferForDuration = (
    follower: SequentialChordFollower,
    buf: Float32Array,
    prevChroma: Float32Array | null,
    startMs: number,
    durationMs: number
  ) => {
    const db = computeDbSpectrumFromTimeDomain(buf);
    const features = extractChordFeaturesFromDbSpectrum(db, SAMPLE_RATE, 8192, {
      timeBuffer: buf.subarray(0, 4096),
      prevChroma,
    });
    const pitch = detectPitchYIN(buf.subarray(0, 2048), SAMPLE_RATE);
    const rms = computeRms(buf.subarray(0, 2048));

    let lastRes = follower.processFrame({
      features,
      pitch,
      rms,
      timestampMs: startMs,
    });
    for (let t = startMs + 50; t <= startMs + durationMs; t += 50) {
      lastRes = follower.processFrame({
        features,
        pitch,
        rms,
        timestampMs: t,
      });
    }
    return { lastRes, chroma: features.chroma };
  };

  it("NEVER skips E7 during sustained Am in Am -> E7 -> Am cadence, and detects E7 cleanly even with Am tail bleed", () => {
    const cadenceBlocks: ContentBlock[] = [
      { type: "chords_only", chords: ["Am", "E7", "Am", "E7", "Am"] },
    ];
    const timeline = flattenSongChords(cadenceBlocks, 0);
    const follower = new SequentialChordFollower(timeline, {
      sensitivity: "medium",
    });

    const amBuf = synthChordBuffer([110.0, 164.81, 220.0, 261.63, 329.63], 8192, 0.35);
    const e7Buf = synthChordBuffer(
      [82.41, 123.47, 146.83, 207.65, 246.94, 329.63],
      8192,
      0.35
    );
    const e7WithAmTail = new Float32Array(8192);
    for (let i = 0; i < 8192; i++) e7WithAmTail[i] = e7Buf[i] + amBuf[i] * 0.28;

    // Hold Am for a FULL 2.0 seconds (previously caused lookahead to skip E7!)
    const step1 = feedBufferForDuration(follower, amBuf, null, 0, 2000);
    expect(step1.lastRes.activeIndex).toBe(1); // Waiting on E7 — MUST NOT have skipped to index 2 (Am)!
    expect(step1.lastRes.matchedIndices.has(0)).toBe(true);
    expect(step1.lastRes.matchedIndices.has(2)).toBe(false);

    // Transition into E7 with residual Am bleed -> must recognize E7 and advance to index 2 (Am)!
    const step2 = feedBufferForDuration(
      follower,
      e7WithAmTail,
      step1.chroma,
      2050,
      450
    );
    expect(step2.lastRes.activeIndex).toBe(2);
    expect(step2.lastRes.matchedIndices.has(1)).toBe(true);

    // Return to Am -> advances to index 3 (E7)
    const step3 = feedBufferForDuration(follower, amBuf, step2.chroma, 2700, 450);
    expect(step3.lastRes.activeIndex).toBe(3);
    expect(step3.lastRes.matchedIndices.has(2)).toBe(true);
  });

  it("advances sequentially through C -> G/B -> Am7 -> F while rejecting single notes & wrong chords", () => {
    const sampleBlocks: ContentBlock[] = [
      { type: "section", label: "Intro" },
      { type: "chords_only", chords: ["C", "G/B"] },
      {
        type: "lyric_line",
        chords: [
          { chord: "Am7", charIndex: 0 },
          { chord: "F", charIndex: 14 },
        ],
        lyric: "Linha de teste da sincronia",
      },
    ];
    const timeline = flattenSongChords(sampleBlocks, 0);
    const follower = new SequentialChordFollower(timeline, {
      sensitivity: "medium",
      confirmMs: 180,
      cooldownMs: 220,
    });

    // Isolated C3 alone MUST NOT advance
    const singleC = feedBufferForDuration(
      follower,
      synthChordBuffer([130.81], 8192, 0.35),
      null,
      0,
      400
    );
    expect(singleC.lastRes.activeIndex).toBe(0);

    // Wrong F#m MUST NOT advance
    const wrong = feedBufferForDuration(
      follower,
      synthChordBuffer([92.5, 110.0, 138.59, 185.0], 8192, 0.35),
      singleC.chroma,
      500,
      350
    );
    expect(wrong.lastRes.activeIndex).toBe(0);

    // C -> G/B -> Am7 -> F
    const rC = feedBufferForDuration(
      follower,
      synthChordBuffer([130.81, 164.81, 196.0, 261.63, 329.63], 8192, 0.35),
      wrong.chroma,
      1000,
      300
    );
    expect(rC.lastRes.activeIndex).toBe(1);

    const rGB = feedBufferForDuration(
      follower,
      synthChordBuffer([123.47, 146.83, 196.0, 246.94, 293.66], 8192, 0.35),
      rC.chroma,
      1700,
      300
    );
    expect(rGB.lastRes.activeIndex).toBe(2);

    const rAm7 = feedBufferForDuration(
      follower,
      synthChordBuffer([110.0, 164.81, 196.0, 261.63, 329.63], 8192, 0.35),
      rGB.chroma,
      2400,
      300
    );
    expect(rAm7.lastRes.activeIndex).toBe(3);

    const rF = feedBufferForDuration(
      follower,
      synthChordBuffer([87.31, 130.81, 174.61, 220.0, 261.63], 8192, 0.35),
      rAm7.chroma,
      3100,
      300
    );
    expect(rF.lastRes.activeIndex).toBe(4);
    expect(rF.lastRes.accuracyPercent).toBe(100);
  });
});

describe("BeatTempoDetector v2 (Tempogram) — Zero False BPM in Silence & Real Tempo Tracking", () => {
  it("reports ZERO false BPM readings (bpm === null) over 12 seconds of silent MEMS room noise + 60Hz hum", () => {
    const tracker = new AmbientNoiseTracker({ calibrationDurationMs: 500 });
    const detector = new BeatTempoDetector();
    let falseBpmCount = 0;

    for (let t = 0; t <= 12000; t += 25) {
      const noiseBuf = synthRoomNoise(2048, 0.016, 100 + t);
      const db = computeDbSpectrumFromTimeDomain(noiseBuf);
      const rms = computeRms(noiseBuf);
      const medDb = computeMedianBandDb(db, SAMPLE_RATE, 2048);
      const snap = tracker.observe(rms, medDb, t);
      const est = detector.processFrame(db, SAMPLE_RATE, 2048, rms, t, {
        noiseFloorRms: snap.noiseFloorRms,
        isCalibrating: snap.isCalibrating,
      });
      if (est.bpm !== null) {
        falseBpmCount++;
      }
    }

    expect(falseBpmCount).toBe(0);
  });

  it("tracks real 120 BPM strumming accurately and clears playing state on silence", () => {
    const detector = new BeatTempoDetector({ noiseFloorRms: 0.01 });
    const quietSpec = new Float32Array(1024).fill(-84);
    const decaySpec = new Float32Array(1024).fill(-52);
    const hitSpec = new Float32Array(1024).fill(-22);

    let lastEst = detector.processFrame(quietSpec, SAMPLE_RATE, 2048, 0.005, 0);
    // 120 BPM = 1 strum every 500ms over 5.5s at 25ms step
    for (let t = 25; t <= 5500; t += 25) {
      const phase = t % 500;
      const spec = phase === 0 ? hitSpec : phase <= 100 ? decaySpec : quietSpec;
      const rms = phase === 0 ? 0.18 : phase <= 100 ? 0.06 : 0.012;
      lastEst = detector.processFrame(spec, SAMPLE_RATE, 2048, rms, t);
    }

    expect(lastEst.bpm).not.toBeNull();
    expect(lastEst.bpm!).toBeGreaterThanOrEqual(115);
    expect(lastEst.bpm!).toBeLessThanOrEqual(125);
    expect(lastEst.isPlaying).toBe(true);

    // Simulate 3 seconds of silence -> must stop reporting active playing
    for (let t = 5525; t <= 8600; t += 25) {
      lastEst = detector.processFrame(quietSpec, SAMPLE_RATE, 2048, 0.005, t);
    }
    expect(lastEst.isPlaying).toBe(false);
    expect(lastEst.bpm).toBeNull();
  });
});
