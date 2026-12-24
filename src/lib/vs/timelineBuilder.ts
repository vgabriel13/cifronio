import type { ContentBlock } from "@/lib/types";
import { parseChord } from "@/lib/music/transpose";
import type {
  SongVsConfig,
  VsChordEvent,
  VsSectionSpan,
  VsTimeline,
} from "@/lib/vs/types";

/**
 * Maps a Brazilian or English section heading to a musical energy level (0..1)
 * used to drive drum fills, pad dynamics, and note velocities.
 */
export function inferSectionEnergy(label: string): number {
  const lower = label.trim().toLowerCase();
  if (/pr[eé][\s-]?refr[aã]o|pre[\s-]?chorus|subida/.test(lower)) return 0.7;
  if (/refr[aã]o|chorus/.test(lower)) return 0.92;
  if (/solo|ponte|bridge|cl[ií]max|interl[uú]dio/.test(lower)) return 0.82;
  if (/intro|final|outro|coda/.test(lower)) return 0.45;
  if (/verso|estrofe|primeira parte|segunda parte|terceira parte|verse/.test(lower)) {
    return 0.5;
  }
  return 0.6;
}

/**
 * Converts a Song's `ContentBlock[]` into a beat-aligned `VsTimeline`.
 *
 * IMPORTANT: Iterates blocks and filters tokens with `parseChord` in the exact
 * same order as `ChordSheetRenderer.tsx` (`chordSeqMap`) and `chordFollower.ts`
 * (`flattenSongChords`) so `seqIndex` matches visual chord pills 1:1.
 */
export function buildVsTimelineFromBlocks(
  blocks: ContentBlock[],
  config: SongVsConfig
): VsTimeline {
  const beatsPerBar = config.timeSignature[0] === 6 ? 6 : config.timeSignature[0];
  const events: VsChordEvent[] = [];
  const sections: VsSectionSpan[] = [];

  let cursorBeat = 0;
  let seqIndex = 0;
  let sectionCounter = 0;

  let currentSectionId = "sec_0";
  let currentSectionLabel = "Início";
  let currentSectionEnergy = 0.55;
  let currentSectionStartBeat = 0;
  let currentSectionHasChords = false;

  const flushSection = () => {
    if (!currentSectionHasChords) return;
    sections.push({
      id: currentSectionId,
      label: currentSectionLabel,
      startBeat: currentSectionStartBeat,
      endBeat: cursorBeat,
      energy: currentSectionEnergy,
    });
  };

  blocks.forEach((block, blockIndex) => {
    if (block.type === "section") {
      flushSection();
      sectionCounter += 1;
      currentSectionId = `sec_${sectionCounter}`;
      currentSectionLabel = block.label.trim() || `Seção ${sectionCounter}`;
      currentSectionEnergy = inferSectionEnergy(currentSectionLabel);
      currentSectionStartBeat = cursorBeat;
      currentSectionHasChords = false;
      return;
    }

    const pushChord = (rawChord: string, chordIndex: number) => {
      if (!parseChord(rawChord)) return;
      const override = config.chordDurationOverrides[seqIndex];
      const durationBeats =
        typeof override === "number" && override >= 1 && override <= 16
          ? Math.round(override)
          : config.defaultBeatsPerChord;

      events.push({
        seqIndex,
        blockIndex,
        chordIndex,
        symbol: rawChord,
        startBeat: cursorBeat,
        durationBeats,
        sectionId: currentSectionId,
        sectionLabel: currentSectionLabel,
        energy: currentSectionEnergy,
      });

      cursorBeat += durationBeats;
      seqIndex += 1;
      currentSectionHasChords = true;
    };

    if (block.type === "chords_only") {
      block.chords.forEach((chord, cIdx) => pushChord(chord, cIdx));
    } else if (block.type === "lyric_line") {
      block.chords.forEach((pos, cIdx) => pushChord(pos.chord, cIdx));
    }
  });

  flushSection();

  return {
    events,
    sections,
    totalBeats: cursorBeat,
    beatsPerBar,
  };
}

/**
 * Finds the active chord event at a given beat position using binary search.
 */
export function findChordEventAtBeat(
  timeline: VsTimeline,
  beat: number
): VsChordEvent | null {
  const { events } = timeline;
  if (events.length === 0) return null;
  if (beat < 0) return events[0];

  let lo = 0;
  let hi = events.length - 1;
  let found = events[0];

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const ev = events[mid];
    if (ev.startBeat <= beat) {
      found = ev;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return found;
}
