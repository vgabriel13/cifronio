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
import { BeatTempoDetector } from "../beatDetector";
import {
  flattenSongChords,
  SequentialChordFollower,
} from "../chordFollower";
import type { ContentBlock } from "@/lib/types";

const SAMPLE_RATE = 44100;

/**
 * Synthesizes a realistic plucked-string-like PCM waveform (fundamental + harmonics)
 * for one or more simultaneous frequencies in Hz.
 */
function synthChordBuffer(
  frequencies: number[],
  length = 8192,
  amplitude = 0.28
): Float32Array {
  const buf = new Float32Array(length);
  const perNoteAmp = amplitude / Math.max(1, frequencies.length);

  for (let i = 0; i < length; i++) {
    const t = i / SAMPLE_RATE;
    let sample = 0;
    for (const f of frequencies) {
      sample +=
        perNoteAmp *
        (1.0 * Math.sin(2 * Math.PI * f * t) +
          0.45 * Math.sin(2 * Math.PI * 2 * f * t) +
          0.2 * Math.sin(2 * Math.PI * 3 * f * t));
    }
    buf[i] = sample;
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

describe("ML Chord Classifier & Single-Note Rejection", () => {
  it("accurately classifies full polyphonic C major, Am, and G7 guitar chords", () => {
    const cases = [
      {
        name: "C",
        freqs: [130.81, 164.81, 196.0, 261.63, 329.63],
        expectedRoot: 0,
      },
      {
        name: "Am",
        freqs: [110.0, 164.81, 220.0, 261.63, 329.63],
        expectedRoot: 9,
      },
      {
        name: "G7",
        freqs: [98.0, 123.47, 146.83, 196.0, 246.94, 349.23],
        expectedRoot: 7,
      },
    ];

    for (const c of cases) {
      const buf = synthChordBuffer(c.freqs, 8192, 0.35);
      const db = computeDbSpectrumFromTimeDomain(buf);
      const features = extractChordFeaturesFromDbSpectrum(db, SAMPLE_RATE, 8192);
      const pred = predictChordML(features, "sharp");
      const tpl = buildChordTemplate(c.name)!;
      const score = scoreExpectedChordWithML(tpl, features, pred);

      expect(pred.rejectionReason).toBeNull();
      expect(pred.rootPc).toBe(c.expectedRoot);
      expect(score).toBeGreaterThan(0.7);
    }
  });

  it("STRICTLY rejects isolated single notes (root C, major 3rd E, perfect 5th G) so they NEVER trigger C major", () => {
    const tplC = buildChordTemplate("C")!;
    const isolatedNotes = [
      { label: "Root C3", freq: 130.81 },
      { label: "Major 3rd E3", freq: 164.81 },
      { label: "Perfect 5th G3", freq: 196.0 },
      { label: "Root C4", freq: 261.63 },
    ];

    for (const n of isolatedNotes) {
      const buf = synthChordBuffer([n.freq], 8192, 0.35);
      const db = computeDbSpectrumFromTimeDomain(buf);
      const features = extractChordFeaturesFromDbSpectrum(db, SAMPLE_RATE, 8192);
      const pred = predictChordML(features, "sharp");
      const score = scoreExpectedChordWithML(tplC, features, pred);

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
    const feat = extractChordFeaturesFromDbSpectrum(db, SAMPLE_RATE, 8192);
    const pred = predictChordML(feat);
    const tplEmCapo2 = buildChordTemplate("Em", 2)!;
    const tplEmNoCapo = buildChordTemplate("Em", 0)!;

    expect(scoreExpectedChordWithML(tplEmCapo2, feat, pred)).toBeGreaterThan(0.7);
    expect(scoreExpectedChordWithML(tplEmCapo2, feat, pred)).toBeGreaterThan(
      scoreExpectedChordWithML(tplEmNoCapo, feat, pred) + 0.35
    );
  });
});

describe("SequentialChordFollower (ML-powered) synchronization", () => {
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

  const feedAudioForDuration = (
    follower: SequentialChordFollower,
    frequencies: number[],
    startMs: number,
    durationMs: number
  ) => {
    const buf = synthChordBuffer(frequencies, 8192, 0.35);
    const db = computeDbSpectrumFromTimeDomain(buf);
    const features = extractChordFeaturesFromDbSpectrum(db, SAMPLE_RATE, 8192);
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
    return lastRes;
  };

  it("rejects single notes and wrong chords, and advances accurately on full chords in sequence", () => {
    const timeline = flattenSongChords(sampleBlocks, 0);
    expect(timeline.map((t) => t.chord)).toEqual(["C", "G/B", "Am7", "F"]);

    const follower = new SequentialChordFollower(timeline, {
      sensitivity: "medium",
      confirmMs: 180,
      cooldownMs: 220,
    });

    // 0. Isolated root C3 alone MUST NOT advance C major!
    const singleC = feedAudioForDuration(follower, [130.81], 0, 400);
    expect(singleC.activeIndex).toBe(0);
    expect(singleC.matchedIndices.size).toBe(0);

    // 1. Wrong chord (F#m) should NOT match C
    const wrongRes = feedAudioForDuration(
      follower,
      [92.5, 110.0, 138.59, 185.0],
      500,
      350
    );
    expect(wrongRes.activeIndex).toBe(0);
    expect(wrongRes.matchedIndices.size).toBe(0);

    // 2. Full C major -> advances to 1 (G/B)
    const resC = feedAudioForDuration(
      follower,
      [130.81, 164.81, 196.0, 261.63, 329.63],
      1000,
      300
    );
    expect(resC.activeIndex).toBe(1);
    expect(resC.matchedIndices.has(0)).toBe(true);

    // 3. Full G/B -> advances to 2 (Am7)
    const resGB = feedAudioForDuration(
      follower,
      [123.47, 146.83, 196.0, 246.94, 293.66],
      1700,
      300
    );
    expect(resGB.activeIndex).toBe(2);
    expect(resGB.matchedIndices.has(1)).toBe(true);

    // 4. Full Am7 -> advances to 3 (F)
    const resAm7 = feedAudioForDuration(
      follower,
      [110.0, 164.81, 196.0, 261.63, 329.63],
      2400,
      300
    );
    expect(resAm7.activeIndex).toBe(3);
    expect(resAm7.matchedIndices.has(2)).toBe(true);

    // 5. Full F major -> completes song (100%)
    const resF = feedAudioForDuration(
      follower,
      [87.31, 130.81, 174.61, 220.0, 261.63],
      3100,
      300
    );
    expect(resF.activeIndex).toBe(4);
    expect(resF.matchedIndices.size).toBe(4);
    expect(resF.accuracyPercent).toBe(100);

    // 6. Manual jump & reset
    follower.jumpTo(1);
    expect(follower.getActiveIndex()).toBe(1);
    follower.reset();
    expect(follower.getActiveIndex()).toBe(0);
    expect(follower.getMatchedIndices().size).toBe(0);
  });
});

describe("BeatTempoDetector real-time rhythm tracking", () => {
  it("estimates tempo near 120 BPM from periodic 500ms strum onsets", () => {
    const detector = new BeatTempoDetector();
    const quietSpec = new Float32Array(1024).fill(-85);
    const hitSpec = new Float32Array(1024).fill(-30);

    let lastEst = detector.processFrame(quietSpec, SAMPLE_RATE, 2048, 0.002, 0);
    // Simulate 120 BPM (1 beat every 500ms) over 4.5 seconds at 50ms frame step
    for (let t = 50; t <= 4500; t += 50) {
      const isBeat = t % 500 === 0;
      lastEst = detector.processFrame(
        isBeat ? hitSpec : quietSpec,
        SAMPLE_RATE,
        2048,
        isBeat ? 0.15 : 0.02,
        t
      );
    }

    expect(lastEst.bpm).not.toBeNull();
    expect(lastEst.bpm!).toBeGreaterThanOrEqual(112);
    expect(lastEst.bpm!).toBeLessThanOrEqual(128);
    expect(lastEst.isPlaying).toBe(true);
  });
});
