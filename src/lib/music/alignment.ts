import type { ChordPosition } from "@/lib/types";

export interface AlignedChordSegment {
  spacesBefore: number;
  chord: string;
  renderedColumn: number;
}

export interface AlignedChordLine {
  segments: AlignedChordSegment[];
  text: string;
  minLineWidth: number;
}

/**
 * Recalculates exact monospace column positions for chords above a lyric line.
 * When a transposed chord becomes wider than the original (e.g., "C" -> "C#m7"),
 * subsequent chords are automatically shifted right to maintain at least 1 space
 * between chords, preventing overlap while preserving alignment for untouched chords.
 */
export function buildAlignedChordLine(
  chords: ChordPosition[],
  lyric: string,
  minGap = 1
): AlignedChordLine {
  if (chords.length === 0) {
    return {
      segments: [],
      text: "",
      minLineWidth: lyric.length,
    };
  }

  const sorted = [...chords].sort((a, b) => a.charIndex - b.charIndex);
  const segments: AlignedChordSegment[] = [];
  let cursor = 0;
  let text = "";

  for (let i = 0; i < sorted.length; i++) {
    const item = sorted[i];
    const desiredCol = Math.max(0, item.charIndex);
    const actualCol = i === 0 ? desiredCol : Math.max(desiredCol, cursor + minGap);
    const spacesBefore = actualCol - cursor;

    segments.push({
      spacesBefore,
      chord: item.chord,
      renderedColumn: actualCol,
    });

    text += " ".repeat(spacesBefore) + item.chord;
    cursor = actualCol + item.chord.length;
  }

  return {
    segments,
    text,
    minLineWidth: Math.max(cursor, lyric.length),
  };
}
