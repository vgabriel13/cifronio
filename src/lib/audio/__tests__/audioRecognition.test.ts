import { describe, it, expect } from "vitest";
import {
  computeDbSpectrumFromTimeDomain,
  computeRms,
  cosineSimilarity,
  detectPitchYIN,
  extractChromaFromDbSpectrum,
} from "../pitch";
import { buildChordTemplate } from "../chordTemplates";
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
  amplitude = 0.25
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

describe("HPCP Chromagram & Chord Templates", () => {
  it("matches polyphonic C major and D/F# guitar strums against their chord templates", () => {
    // C3=130.81, E3=164.81, G3=196.00, C4=261.63
    const cBuf = synthChordBuffer([130.81, 164.81, 196.0, 261.63], 8192);
    const cDb = computeDbSpectrumFromTimeDomain(cBuf);
    const cChroma = extractChromaFromDbSpectrum(cDb, SAMPLE_RATE, 8192);

    const tplC = buildChordTemplate("C")!;
    const tplFSharp = buildChordTemplate("F#")!;

    expect(cosineSimilarity(cChroma, tplC.vector)).toBeGreaterThan(0.8);
    expect(cosineSimilarity(cChroma, tplC.vector)).toBeGreaterThan(
      cosineSimilarity(cChroma, tplFSharp.vector) + 0.4
    );

    // D/F# -> F#2=92.50, D3=146.83, A3=220.00, D4=293.66
    const dSlashBuf = synthChordBuffer([92.5, 146.83, 220.0, 293.66], 8192);
    const dSlashDb = computeDbSpectrumFromTimeDomain(dSlashBuf);
    const dSlashChroma = extractChromaFromDbSpectrum(dSlashDb, SAMPLE_RATE, 8192);
    const tplDSlash = buildChordTemplate("D/F#")!;

    expect(cosineSimilarity(dSlashChroma, tplDSlash.vector)).toBeGreaterThan(0.8);
  });

  it("shifts acoustic chord templates when capo offset is active (Em shape + capo 2 = acoustic F#m)", () => {
    // Acoustic F#m: F#2=92.50, A2=110.00, C#3=138.59, F#3=185.00
    const fSharpMinorBuf = synthChordBuffer([92.5, 110.0, 138.59, 185.0], 8192);
    const db = computeDbSpectrumFromTimeDomain(fSharpMinorBuf);
    const chroma = extractChromaFromDbSpectrum(db, SAMPLE_RATE, 8192);

    const tplEmWithCapo2 = buildChordTemplate("Em", 2)!;
    const tplEmNoCapo = buildChordTemplate("Em", 0)!;

    expect(cosineSimilarity(chroma, tplEmWithCapo2.vector)).toBeGreaterThan(0.8);
    expect(cosineSimilarity(chroma, tplEmWithCapo2.vector)).toBeGreaterThan(
      cosineSimilarity(chroma, tplEmNoCapo.vector) + 0.35
    );
  });
});

describe("SequentialChordFollower synchronization", () => {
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

  const feedChordForDuration = (
    follower: SequentialChordFollower,
    frequencies: number[],
    startMs: number,
    durationMs: number
  ) => {
    const buf = synthChordBuffer(frequencies, 8192, 0.35);
    const db = computeDbSpectrumFromTimeDomain(buf);
    const chroma = extractChromaFromDbSpectrum(db, SAMPLE_RATE, 8192);
    const pitch = detectPitchYIN(buf.subarray(0, 2048), SAMPLE_RATE);
    const rms = computeRms(buf.subarray(0, 2048));

    let lastRes = follower.processFrame({ chroma, pitch, rms, timestampMs: startMs });
    for (let t = startMs + 50; t <= startMs + durationMs; t += 50) {
      lastRes = follower.processFrame({ chroma, pitch, rms, timestampMs: t });
    }
    return lastRes;
  };

  it("advances sequentially when expected chords are played in order and ignores wrong chords", () => {
    const timeline = flattenSongChords(sampleBlocks, 0);
    expect(timeline.map((t) => t.chord)).toEqual(["C", "G/B", "Am7", "F"]);

    const follower = new SequentialChordFollower(timeline, {
      sensitivity: "medium",
      confirmMs: 150,
      cooldownMs: 200,
    });

    // 1. Wrong chord (F#m) should NOT match C
    const wrongRes = feedChordForDuration(
      follower,
      [92.5, 110.0, 138.59, 185.0],
      0,
      300
    );
    expect(wrongRes.activeIndex).toBe(0);
    expect(wrongRes.matchedIndices.size).toBe(0);

    // 2. Correct C major -> advances to 1 (G/B)
    const resC = feedChordForDuration(
      follower,
      [130.81, 164.81, 196.0, 261.63],
      500,
      250
    );
    expect(resC.activeIndex).toBe(1);
    expect(resC.matchedIndices.has(0)).toBe(true);

    // 3. Correct G/B (B2=123.47, D3=146.83, G3=196.00) -> advances to 2 (Am7)
    const resGB = feedChordForDuration(
      follower,
      [123.47, 146.83, 196.0, 246.94],
      1100,
      250
    );
    expect(resGB.activeIndex).toBe(2);
    expect(resGB.matchedIndices.has(1)).toBe(true);

    // 4. Correct Am7 (A2=110, C3=130.81, E3=164.81, G3=196) -> advances to 3 (F)
    const resAm7 = feedChordForDuration(
      follower,
      [110.0, 130.81, 164.81, 196.0],
      1700,
      250
    );
    expect(resAm7.activeIndex).toBe(3);
    expect(resAm7.matchedIndices.has(2)).toBe(true);

    // 5. Correct F major (F2=87.31, A2=110, C3=130.81, F3=174.61) -> completes song (100%)
    const resF = feedChordForDuration(
      follower,
      [87.31, 110.0, 130.81, 174.61],
      2300,
      250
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
