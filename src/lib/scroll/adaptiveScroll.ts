import type { ContentBlock } from "@/lib/types";
import type { ScrollSpeedSetting } from "@/lib/storage/localUserStore";

export const MANUAL_SCROLL_SPEEDS = [
  0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2,
] as const;

export const ALL_SCROLL_SPEEDS: readonly ScrollSpeedSetting[] = [
  "dynamic",
  ...MANUAL_SCROLL_SPEEDS,
];

export function formatScrollSpeedLabel(speed: ScrollSpeedSetting): string {
  if (speed === "dynamic") return "Dinâmica";
  return `${String(speed).replace(".", ",")}x`;
}

export function stepScrollSpeed(
  current: ScrollSpeedSetting,
  delta: -1 | 1
): ScrollSpeedSetting {
  const idx = ALL_SCROLL_SPEEDS.indexOf(current);
  const safeIdx = idx === -1 ? 0 : idx;
  const nextIdx = Math.max(
    0,
    Math.min(ALL_SCROLL_SPEEDS.length - 1, safeIdx + delta)
  );
  return ALL_SCROLL_SPEEDS[nextIdx];
}

/**
 * Estimates musical duration (in seconds) of a chord sheet from its structured blocks.
 * Used to make 1x scroll speed musically consistent across narrow mobile and wide desktop viewports.
 */
export function estimateSongDurationSec(blocks: ContentBlock[]): number {
  let seconds = 0;

  for (const block of blocks) {
    if (block.type === "section") {
      seconds += 1.2;
    } else if (block.type === "chords_only") {
      seconds += Math.max(2.2, block.chords.length * 1.65);
    } else if (block.type === "lyric_line") {
      const lyricTime = block.lyric.trim().length > 0 ? 2.6 : 1.4;
      const chordTime = block.chords.length * 1.45;
      seconds += Math.max(lyricTime, chordTime);
    }
  }

  return Math.max(75, Math.min(340, seconds || 180));
}

export interface AdaptiveScrollParams {
  speed: ScrollSpeedSetting;
  scrollableHeightPx: number;
  estimatedDurationSec: number;
  detectedBpm: number | null;
  beatConfidence: number;
  isAudioPlaying: boolean;
  micBeatActive: boolean;
}

/**
 * Computes exact pixels-per-second scroll velocity adapting to:
 *  1) Current viewport & font-size rendered document height (`scrollableHeightPx`)
 *  2) Song structural length (`estimatedDurationSec`)
 *  3) Selected multiplier (`0.25x..2x`) or live detected tempo (`dynamic` BPM)
 */
export function computeAdaptiveScrollPxPerSec(
  params: AdaptiveScrollParams
): number {
  const {
    speed,
    scrollableHeightPx,
    estimatedDurationSec,
    detectedBpm,
    beatConfidence,
    isAudioPlaying,
    micBeatActive,
  } = params;

  const safeDuration = Math.max(45, estimatedDurationSec);
  // Base 1x speed adapts directly to rendered viewport height (more wrapping -> slightly higher px/s so musical pace stays identical)
  const rawBase =
    scrollableHeightPx > 120 ? scrollableHeightPx / safeDuration : 24;
  const basePxPerSec = Math.max(10, Math.min(62, rawBase));

  if (speed !== "dynamic") {
    return basePxPerSec * speed;
  }

  // Dynamic mode: adapt to live rhythm/BPM when mic tempo detector is active
  if (micBeatActive) {
    if (!isAudioPlaying) {
      // Gently slow down during long pauses so the page waits for the musician
      return basePxPerSec * 0.35;
    }
    if (detectedBpm !== null && beatConfidence >= 0.25) {
      // 100 BPM = 1.0x nominal pace; 70 BPM = 0.7x; 140 BPM = 1.4x
      const tempoRatio = Math.max(0.5, Math.min(1.85, detectedBpm / 100));
      return basePxPerSec * tempoRatio;
    }
  }

  // Fallback dynamic pace (viewport-adapted 1.0x)
  return basePxPerSec;
}
