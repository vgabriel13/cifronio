import type { ChordPosition } from "@/lib/types";

export interface IndexedChordPosition extends ChordPosition {
  seqIdx?: number;
}

export interface AlignedChordSegment {
  spacesBefore: number;
  chord: string;
  renderedColumn: number;
  seqIdx?: number;
}

export interface AlignedChordLine {
  segments: AlignedChordSegment[];
  text: string;
  minLineWidth: number;
}

export interface WrappedLyricChunk {
  lyric: string;
  segments: AlignedChordSegment[];
  isContinuation: boolean;
}

/**
 * Recalculates exact monospace column positions for chords above a lyric line.
 * When a transposed chord becomes wider than the original (e.g., "C" -> "C#m7"),
 * subsequent chords are automatically shifted right to maintain at least 1 space
 * between chords, preventing overlap while preserving alignment for untouched chords.
 */
export function buildAlignedChordLine(
  chords: IndexedChordPosition[],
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
      seqIdx: item.seqIdx,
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

/**
 * Wraps a lyric line AND its aligned chord line together at synchronized column
 * boundaries so narrow smartphone screens never clip text or desynchronize chords
 * from their target syllables.
 *
 * Guarantees:
 * - Never splits a chord token across two visual lines.
 * - Prefers breaking at word spaces in the lyric line.
 * - Preserves chords that extend past the end of the lyric string.
 * - Preserves `seqIdx` on every chord for live audio-sync highlighting.
 */
export function wrapAlignedLyricLine(
  chords: IndexedChordPosition[],
  lyric: string,
  maxCols: number | null
): WrappedLyricChunk[] {
  const aligned = buildAlignedChordLine(chords, lyric);

  // No wrapping needed if unconstrained or already fits within viewport columns
  if (!maxCols || maxCols <= 0 || aligned.minLineWidth <= maxCols) {
    return [
      {
        lyric,
        segments: aligned.segments,
        isContinuation: false,
      },
    ];
  }

  const placedChords = aligned.segments.map((seg) => ({
    start: seg.renderedColumn,
    end: seg.renderedColumn + seg.chord.length,
    chord: seg.chord,
    seqIdx: seg.seqIdx,
  }));

  const totalCols = aligned.minLineWidth;
  const chunks: WrappedLyricChunk[] = [];
  let cursor = 0;
  let safetyGuard = 0;

  while (cursor < totalCols && safetyGuard < 200) {
    safetyGuard++;

    const remaining = totalCols - cursor;
    let splitCol: number;

    if (remaining <= maxCols) {
      splitCol = totalCols;
    } else {
      let safeLimit = cursor + maxCols;

      // Never split inside a chord token: if a chord straddles safeLimit, pull back before it
      const straddlingChord = placedChords.find(
        (c) => c.start < safeLimit && c.end > safeLimit
      );
      if (straddlingChord) {
        if (straddlingChord.start > cursor) {
          safeLimit = straddlingChord.start;
        } else {
          // Single chord longer than maxCols — allow it to finish intact
          safeLimit = straddlingChord.end;
        }
      }

      // Prefer breaking cleanly on a space in the lyric line (without cutting any chord)
      const minBreakCol = cursor + Math.max(1, Math.floor(maxCols * 0.4));
      let wordBreakCol = -1;

      for (let col = safeLimit; col >= minBreakCol; col--) {
        const cutsChord = placedChords.some(
          (c) => c.start < col && c.end > col
        );
        if (cutsChord) continue;

        const isSpaceBoundary =
          col >= lyric.length || lyric[col] === " " || lyric[col - 1] === " ";
        if (isSpaceBoundary) {
          wordBreakCol = col;
          break;
        }
      }

      splitCol = wordBreakCol > cursor ? wordBreakCol : safeLimit;
      if (splitCol <= cursor) {
        splitCol = Math.min(totalCols, cursor + maxCols);
      }
    }

    const rawLyricSlice = lyric.slice(cursor, splitCol);
    const chunkChords = placedChords.filter(
      (c) => c.start >= cursor && c.start < splitCol
    );

    // On continuation lines, trim redundant leading spaces safely so chords stay locked to syllables
    let leadingTrim = 0;
    if (cursor > 0) {
      const lyricLeadingSpaces = rawLyricSlice.match(/^ +/)?.[0].length ?? 0;
      const firstChordRelCol =
        chunkChords.length > 0 ? chunkChords[0].start - cursor : Infinity;

      if (rawLyricSlice.trim().length === 0 && chunkChords.length > 0) {
        // Chord-only continuation past the end of lyric: align first chord cleanly near left edge
        leadingTrim = firstChordRelCol;
      } else {
        leadingTrim = Math.min(lyricLeadingSpaces, firstChordRelCol);
      }
    }

    const finalLyric = rawLyricSlice.slice(leadingTrim).replace(/\s+$/, "");
    const rebasedChords: IndexedChordPosition[] = chunkChords.map((c) => ({
      chord: c.chord,
      charIndex: Math.max(0, c.start - cursor - leadingTrim),
      seqIdx: c.seqIdx,
    }));

    const chunkAligned = buildAlignedChordLine(rebasedChords, finalLyric);

    chunks.push({
      lyric: finalLyric,
      segments: chunkAligned.segments,
      isContinuation: cursor > 0,
    });

    cursor = splitCol;

    // Skip single space separator after word wrap if no chord begins right at that space
    while (
      cursor < totalCols &&
      cursor < lyric.length &&
      lyric[cursor] === " " &&
      !placedChords.some((c) => c.start === cursor)
    ) {
      cursor++;
    }
  }

  return chunks;
}
