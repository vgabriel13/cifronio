import { describe, expect, it } from "vitest";
import {
  normalizeChordForTonal,
  resolveBassDegreeMidi,
  resolveChordNotes,
} from "@/lib/vs/chordAdapter";

describe("chordAdapter", () => {
  it("normalizes Brazilian Cifra Club chord idioms for Tonal.js", () => {
    expect(normalizeChordForTonal("C7M")?.symbol).toBe("Cmaj7");
    expect(normalizeChordForTonal("Bm7(b5)")?.symbol).toBe("Bm7b5");
    expect(normalizeChordForTonal("Bm7(5-)")?.symbol).toBe("Bm7b5");
    expect(normalizeChordForTonal("A7(4/9)")?.symbol).toBe("A9sus4");
    expect(normalizeChordForTonal("F#º")?.symbol).toBe("F#dim7");
    expect(normalizeChordForTonal("G/B")).toEqual({
      symbol: "G",
      root: "G",
      bass: "B",
    });
  });

  it("returns null for non-chord strings", () => {
    expect(normalizeChordForTonal("Amor")).toBeNull();
    expect(resolveChordNotes("invalid!")).toBeNull();
  });

  it("resolves pitch classes and bass inversions accurately", () => {
    const cMaj7 = resolveChordNotes("C7M", 0);
    expect(cMaj7).not.toBeNull();
    expect(cMaj7!.rootPc).toBe(0);
    expect(cMaj7!.pitchClasses).toEqual(expect.arrayContaining([0, 4, 7, 11]));

    const gOverB = resolveChordNotes("G/B", 0);
    expect(gOverB).not.toBeNull();
    expect(gOverB!.rootPc).toBe(7); // G
    expect(gOverB!.bassPc).toBe(11); // B
    expect(resolveBassDegreeMidi(gOverB!, "BASS") % 12).toBe(11);
  });

  it("applies real-time semitone transposition offset", () => {
    const cUpTwo = resolveChordNotes("C", 2);
    expect(cUpTwo).not.toBeNull();
    expect(cUpTwo!.rootPc).toBe(2); // D
    expect(cUpTwo!.pitchClasses).toEqual(expect.arrayContaining([2, 6, 9]));
  });

  it("computes smooth chromatic approach note toward next chord", () => {
    const dm7 = resolveChordNotes("Dm7", 0)!;
    const g7 = resolveChordNotes("G7", 0)!;
    const approach = resolveBassDegreeMidi(dm7, "APPROACH", g7);
    expect(Math.abs(approach - g7.bassMidi)).toBe(1);
  });
});
