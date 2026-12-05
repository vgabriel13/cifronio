import { describe, it, expect } from "vitest";
import {
  parseChord,
  transposeChord,
  transposeKey,
  transposeBlocks,
  inferAccidentalPreference,
} from "../transpose";
import { buildAlignedChordLine, wrapAlignedLyricLine } from "../alignment";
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

  it("wraps long lyric+chord lines cleanly for narrow mobile viewports without breaking chord alignment or seqIdx", () => {
    const lyric =
      "Quando o sol nasce devagar na varanda e o violao chama a roda toda";
    const chords = [
      { chord: "G7M", charIndex: 0, seqIdx: 10 },
      { chord: "D/F#", charIndex: 20, seqIdx: 11 },
      { chord: "Em7(9)", charIndex: 42, seqIdx: 12 },
      { chord: "C7M", charIndex: 60, seqIdx: 13 },
    ];

    const chunks = wrapAlignedLyricLine(chords, lyric, 34);
    expect(chunks.length).toBeGreaterThanOrEqual(2);

    // Every wrapped chunk fits strictly within maxCols
    for (const chunk of chunks) {
      expect(chunk.lyric.length).toBeLessThanOrEqual(34);
      const lastSeg = chunk.segments[chunk.segments.length - 1];
      if (lastSeg) {
        expect(lastSeg.renderedColumn + lastSeg.chord.length).toBeLessThanOrEqual(34);
      }
    }

    // All 4 chords and their seqIdx are preserved in exact order
    const allSeqs = chunks.flatMap((c) => c.segments.map((s) => s.seqIdx));
    expect(allSeqs).toEqual([10, 11, 12, 13]);
    expect(chunks[0].isContinuation).toBe(false);
    expect(chunks[1].isContinuation).toBe(true);
  });

  it("preserves chords extending past the end of the lyric string when wrapping", () => {
    const chunks = wrapAlignedLyricLine(
      [
        { chord: "Am7", charIndex: 0, seqIdx: 0 },
        { chord: "D7(9-)", charIndex: 36, seqIdx: 1 },
      ],
      "Curto texto",
      24
    );

    expect(chunks.length).toBe(2);
    expect(chunks[0].segments.map((s) => s.chord)).toEqual(["Am7"]);
    expect(chunks[1].segments.map((s) => s.chord)).toEqual(["D7(9-)"]);
    expect(chunks[1].segments[0].renderedColumn).toBe(0);
  });
});
