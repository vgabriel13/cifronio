import { describe, expect, it } from "vitest";
import type { ContentBlock } from "@/lib/types";
import { getDefaultVsConfigForGenre } from "@/lib/vs/styles";
import {
  buildVsTimelineFromBlocks,
  findChordEventAtBeat,
  inferSectionEnergy,
} from "@/lib/vs/timelineBuilder";

describe("timelineBuilder", () => {
  const sampleBlocks: ContentBlock[] = [
    { type: "section", label: "Intro" },
    { type: "chords_only", chords: ["C7M", "Am7"] },
    { type: "section", label: "Refrão" },
    {
      type: "lyric_line",
      lyric: "Canta comigo essa canção",
      chords: [
        { chord: "F7M", charIndex: 0 },
        { chord: "G7", charIndex: 13 },
      ],
    },
  ];

  it("infers section energy from Brazilian labels", () => {
    expect(inferSectionEnergy("Intro")).toBeLessThan(inferSectionEnergy("Verso"));
    expect(inferSectionEnergy("Verso")).toBeLessThan(inferSectionEnergy("Pré-Refrão"));
    expect(inferSectionEnergy("Pré-Refrão")).toBeLessThan(inferSectionEnergy("Refrão"));
  });

  it("preserves sequential seqIndex matching ChordSheetRenderer order", () => {
    const config = getDefaultVsConfigForGenre("MPB");
    config.defaultBeatsPerChord = 4;
    const timeline = buildVsTimelineFromBlocks(sampleBlocks, config);

    expect(timeline.events.map((e) => e.seqIndex)).toEqual([0, 1, 2, 3]);
    expect(timeline.events.map((e) => e.symbol)).toEqual(["C7M", "Am7", "F7M", "G7"]);
    expect(timeline.totalBeats).toBe(16);
    expect(timeline.sections).toHaveLength(2);
    expect(timeline.sections[0]).toMatchObject({
      label: "Intro",
      startBeat: 0,
      endBeat: 8,
    });
    expect(timeline.sections[1]).toMatchObject({
      label: "Refrão",
      startBeat: 8,
      endBeat: 16,
    });
  });

  it("applies chordDurationOverrides accurately and finds active chord by beat", () => {
    const config = getDefaultVsConfigForGenre("Pop Rock");
    config.defaultBeatsPerChord = 4;
    config.chordDurationOverrides = { 1: 2, 2: 6 };

    const timeline = buildVsTimelineFromBlocks(sampleBlocks, config);
    expect(timeline.events.map((e) => e.durationBeats)).toEqual([4, 2, 6, 4]);
    expect(timeline.totalBeats).toBe(16);

    expect(findChordEventAtBeat(timeline, 0)?.symbol).toBe("C7M");
    expect(findChordEventAtBeat(timeline, 4)?.symbol).toBe("Am7");
    expect(findChordEventAtBeat(timeline, 6)?.symbol).toBe("F7M");
    expect(findChordEventAtBeat(timeline, 12)?.symbol).toBe("G7");
  });
});
