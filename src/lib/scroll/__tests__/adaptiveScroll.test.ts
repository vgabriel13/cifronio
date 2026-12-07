import { describe, it, expect } from "vitest";
import {
  ALL_SCROLL_SPEEDS,
  computeAdaptiveScrollPxPerSec,
  estimateSongDurationSec,
  formatScrollSpeedLabel,
  stepScrollSpeed,
} from "../adaptiveScroll";
import type { ContentBlock } from "@/lib/types";

describe("Adaptive & Dynamic Scroll Engine", () => {
  it("starts with 'dynamic' and supports 0.25x increments up to 2x", () => {
    expect(ALL_SCROLL_SPEEDS).toEqual([
      "dynamic",
      0.25,
      0.5,
      0.75,
      1,
      1.25,
      1.5,
      1.75,
      2,
    ]);
    expect(formatScrollSpeedLabel("dynamic")).toBe("Dinâmica");
    expect(formatScrollSpeedLabel(0.25)).toBe("0,25x");
    expect(formatScrollSpeedLabel(0.5)).toBe("0,5x");
    expect(formatScrollSpeedLabel(1)).toBe("1x");
    expect(stepScrollSpeed("dynamic", 1)).toBe(0.25);
    expect(stepScrollSpeed(0.25, -1)).toBe("dynamic");
    expect(stepScrollSpeed(0.5, 1)).toBe(0.75);
  });

  it("adapts scroll velocity to viewport rendered height and detected BPM", () => {
    const blocks: ContentBlock[] = Array.from({ length: 40 }, () => ({
      type: "lyric_line" as const,
      chords: [
        { chord: "G", charIndex: 0 },
        { chord: "D", charIndex: 12 },
      ],
      lyric: "Verso de teste para duração musical",
    }));
    const dur = estimateSongDurationSec(blocks);
    expect(dur).toBeGreaterThanOrEqual(100);

    // Narrow mobile viewport (taller document due to wrapping) vs wide desktop
    const mobilePx = computeAdaptiveScrollPxPerSec({
      speed: 1,
      scrollableHeightPx: 3200,
      estimatedDurationSec: dur,
      detectedBpm: null,
      beatConfidence: 0,
      isAudioPlaying: true,
      micBeatActive: false,
    });
    const desktopPx = computeAdaptiveScrollPxPerSec({
      speed: 1,
      scrollableHeightPx: 1800,
      estimatedDurationSec: dur,
      detectedBpm: null,
      beatConfidence: 0,
      isAudioPlaying: true,
      micBeatActive: false,
    });
    expect(mobilePx).toBeGreaterThan(desktopPx);

    // Dynamic mode accelerates smoothly with higher BPM and slows when paused
    const slowBpmPx = computeAdaptiveScrollPxPerSec({
      speed: "dynamic",
      scrollableHeightPx: 2400,
      estimatedDurationSec: dur,
      detectedBpm: 72,
      beatConfidence: 0.7,
      isAudioPlaying: true,
      micBeatActive: true,
    });
    const fastBpmPx = computeAdaptiveScrollPxPerSec({
      speed: "dynamic",
      scrollableHeightPx: 2400,
      estimatedDurationSec: dur,
      detectedBpm: 144,
      beatConfidence: 0.7,
      isAudioPlaying: true,
      micBeatActive: true,
    });
    const pausedPx = computeAdaptiveScrollPxPerSec({
      speed: "dynamic",
      scrollableHeightPx: 2400,
      estimatedDurationSec: dur,
      detectedBpm: 120,
      beatConfidence: 0.7,
      isAudioPlaying: false,
      micBeatActive: true,
    });

    expect(fastBpmPx).toBeGreaterThan(slowBpmPx * 1.5);
    expect(pausedPx).toBeLessThan(slowBpmPx);
  });
});
