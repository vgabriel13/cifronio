import { describe, it, expect } from "vitest";
import {
  parseChord,
  transposeChord,
  transposeKey,
  transposeBlocks,
  inferAccidentalPreference,
} from "../transpose";
import { buildAlignedChordLine } from "../alignment";
import type { ContentBlock } from "@/lib/types";

describe("transpose engine", () => {
  it("transposes basic major and minor chords with # and b preferences", () => {
    expect(transposeChord("C", 2, "sharp")).toBe("D");
    expect(transposeChord("G", 2, "sharp")).toBe("A");
    expect(transposeChord("Am", -2, "sharp")).toBe("Gm");
    expect(transposeChord("C", 1, "sharp")).toBe("C#");
    expect(transposeChord("C", 1, "flat")).toBe("Db");
    expect(transposeChord("B", 1, "sharp")).toBe("C");
    expect(transposeChord("C", -1, "sharp")).toBe("B");
    expect(transposeChord("F", -1, "flat")).toBe("E");
  });

  it("handles inverted bass chords (slash chords) accurately", () => {
    expect(transposeChord("G/B", 2, "sharp")).toBe("A/C#");
    expect(transposeChord("G/B", 2, "flat")).toBe("A/Db");
    expect(transposeChord("D/F#", -1, "sharp")).toBe("C#/F");
    expect(transposeChord("D/F#", -1, "flat")).toBe("Db/F");
    expect(transposeChord("D11/F#", 2, "sharp")).toBe("E11/G#");
    expect(transposeChord("Am7/G", -2, "sharp")).toBe("Gm7/F");
  });

  it("preserves Brazilian & complex extensions without misinterpreting parenthesized slashes", () => {
    expect(transposeChord("C7(4/9)", 2, "sharp")).toBe("D7(4/9)");
    expect(transposeChord("C7(4/9)/G", 2, "sharp")).toBe("D7(4/9)/A");
    expect(transposeChord("Em7(5-)", 1, "sharp")).toBe("Fm7(5-)");
    expect(transposeChord("A#°", 2, "sharp")).toBe("C°");
    expect(transposeChord("G7M", -1, "flat")).toBe("Gb7M");
    expect(transposeChord("Bmaj7", 1, "sharp")).toBe("Cmaj7");
    expect(transposeChord("Asus4", 3, "flat")).toBe("Csus4");
    expect(transposeChord("Cadd9", 5, "sharp")).toBe("Fadd9");
    expect(transposeChord("B7(9-)", -2, "sharp")).toBe("A7(9-)");
    expect(transposeChord("A7(13-)", 1, "flat")).toBe("Bb7(13-)");
    expect(transposeChord("F#dim", 1, "sharp")).toBe("Gdim");
  });

  it("rejects ordinary Portuguese words that start with A-G", () => {
    expect(parseChord("Amor")).toBeNull();
    expect(parseChord("Casa")).toBeNull();
    expect(parseChord("Bela")).toBeNull();
    expect(parseChord("De")).toBeNull();
    expect(parseChord("Final")).toBeNull();
  });

  it("transposes song keys and infers accidental preferences", () => {
    expect(transposeKey("G", 2, "sharp")).toBe("A");
    expect(transposeKey("F#m", 1, "sharp")).toBe("Gm");
    expect(transposeKey("Em", -1, "flat")).toBe("Ebm");
    expect(inferAccidentalPreference("Bb")).toBe("flat");
    expect(inferAccidentalPreference("F")).toBe("flat");
    expect(inferAccidentalPreference("G")).toBe("sharp");
    expect(inferAccidentalPreference("F#m")).toBe("sharp");
  });

  it("transposes full content_blocks immutably", () => {
    const blocks: ContentBlock[] = [
      { type: "section", label: "Refrão" },
      { type: "chords_only", chords: ["C", "G/B", "Am7", "F"] },
      {
        type: "lyric_line",
        chords: [
          { chord: "C", charIndex: 0 },
          { chord: "G/B", charIndex: 12 },
        ],
        lyric: "Hoje o dia amanheceu",
      },
    ];

    const transposed = transposeBlocks(blocks, 2, "sharp");
    expect(transposed[0]).toEqual({ type: "section", label: "Refrão" });
    expect(transposed[1]).toEqual({
      type: "chords_only",
      chords: ["D", "A/C#", "Bm7", "G"],
    });
    expect(transposed[2]).toEqual({
      type: "lyric_line",
      chords: [
        { chord: "D", charIndex: 0 },
        { chord: "A/C#", charIndex: 12 },
      ],
      lyric: "Hoje o dia amanheceu",
    });
  });
});

describe("dynamic chord alignment", () => {
  it("recalculates spacing when a chord expands in width to prevent overlap", () => {
    // Original might have been "C" at 0 and "G" at 2; after transposing, "C#m7" (len 4) would collide with col 2
    const aligned = buildAlignedChordLine(
      [
        { chord: "C#m7", charIndex: 0 },
        { chord: "G#7(9-)", charIndex: 2 },
        { chord: "A", charIndex: 20 },
      ],
      "Uma linha de letra bem longa para testar alinhamento"
    );

    expect(aligned.segments[0].renderedColumn).toBe(0);
    // Must be pushed to at least col 5 (0 + 4 + 1 space)
    expect(aligned.segments[1].renderedColumn).toBe(5);
    // Distant chord retains its exact original alignment at col 20
    expect(aligned.segments[2].renderedColumn).toBe(20);
    expect(aligned.text).toBe("C#m7 G#7(9-)        A");
  });
});
