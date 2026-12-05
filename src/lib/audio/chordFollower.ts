import type { ContentBlock } from "@/lib/types";
import {
  buildChordTemplate,
  type ChordTemplate,
} from "@/lib/audio/chordTemplates";
import { cosineSimilarity, type DetectedPitch } from "@/lib/audio/pitch";

export interface ChordOccurrence {
  index: number;
  blockIndex: number;
  chordIndex: number;
  chord: string;
  template: ChordTemplate;
}

export type FollowerSensitivity = "low" | "medium" | "high";

export interface FollowerConfig {
  sensitivity: FollowerSensitivity;
  confirmMs: number;
  lookaheadConfirmMs: number;
  cooldownMs: number;
  repeatChordDelayMs: number;
}

const SENSITIVITY_THRESHOLDS: Record<
  FollowerSensitivity,
  {
    chromaThreshold: number;
    lookaheadThreshold: number;
    minRms: number;
    monophonicClarity: number;
  }
> = {
  low: {
    chromaThreshold: 0.72,
    lookaheadThreshold: 0.80,
    minRms: 0.025,
    monophonicClarity: 0.82,
  },
  medium: {
    chromaThreshold: 0.62,
    lookaheadThreshold: 0.74,
    minRms: 0.014,
    monophonicClarity: 0.74,
  },
  high: {
    chromaThreshold: 0.52,
    lookaheadThreshold: 0.66,
    minRms: 0.008,
    monophonicClarity: 0.65,
  },
};

export const DEFAULT_FOLLOWER_CONFIG: FollowerConfig = {
  sensitivity: "medium",
  confirmMs: 160,
  lookaheadConfirmMs: 360,
  cooldownMs: 280,
  repeatChordDelayMs: 850,
};

/**
 * Extracts every chord occurrence in sequential order from transposed ContentBlocks.
 * `acousticOffset` accounts for capo frets when matching acoustic microphone audio.
 */
export function flattenSongChords(
  blocks: ContentBlock[],
  acousticOffset = 0
): ChordOccurrence[] {
  const timeline: ChordOccurrence[] = [];
  let seq = 0;

  blocks.forEach((block, blockIndex) => {
    if (block.type === "chords_only") {
      block.chords.forEach((chord, chordIndex) => {
        const template = buildChordTemplate(chord, acousticOffset);
        if (template) {
          timeline.push({
            index: seq++,
            blockIndex,
            chordIndex,
            chord,
            template,
          });
        }
      });
    } else if (block.type === "lyric_line") {
      block.chords.forEach((pos, chordIndex) => {
        const template = buildChordTemplate(pos.chord, acousticOffset);
        if (template) {
          timeline.push({
            index: seq++,
            blockIndex,
            chordIndex,
            chord: pos.chord,
            template,
          });
        }
      });
    }
  });

  return timeline;
}

export interface FollowerFrameInput {
  chroma: Float32Array;
  pitch: DetectedPitch | null;
  rms: number;
  timestampMs: number;
}

export interface FollowerStepResult {
  activeIndex: number;
  matchedIndices: Set<number>;
  justMatchedIndex: number | null;
  currentScore: number;
  isCurrentMatching: boolean;
  accuracyPercent: number;
}

/**
 * Real-time sequential chord score follower.
 * Tracks the musician's position along the ordered chord timeline, combining
 * polyphonic HPCP chromagram template matching with monophonic YIN pitch confirmation,
 * temporal smoothing, onset detection for repeated chords, and 1-step lookahead recovery.
 */
export class SequentialChordFollower {
  private timeline: ChordOccurrence[];
  private config: FollowerConfig;

  private activeIndex = 0;
  private matchedIndices = new Set<number>();
  private smoothedChroma = new Float32Array(12);
  private lastRms = 0;

  private currentMatchStartedAt: number | null = null;
  private lookaheadMatchStartedAt: number | null = null;
  private lastAdvanceAt = -Infinity;
  private lastMatchedChordName: string | null = null;

  constructor(
    timeline: ChordOccurrence[],
    config?: Partial<FollowerConfig>
  ) {
    this.timeline = timeline;
    this.config = { ...DEFAULT_FOLLOWER_CONFIG, ...config };
  }

  public setSensitivity(sensitivity: FollowerSensitivity): void {
    this.config.sensitivity = sensitivity;
  }

  public getTimeline(): ChordOccurrence[] {
    return this.timeline;
  }

  public getActiveIndex(): number {
    return this.activeIndex;
  }

  public getMatchedIndices(): Set<number> {
    return new Set(this.matchedIndices);
  }

  public jumpTo(index: number): void {
    if (this.timeline.length === 0) return;
    this.activeIndex = Math.max(0, Math.min(this.timeline.length - 1, index));
    this.currentMatchStartedAt = null;
    this.lookaheadMatchStartedAt = null;
    this.lastAdvanceAt = -Infinity;
    this.lastMatchedChordName = null;
  }

  public reset(): void {
    this.activeIndex = 0;
    this.matchedIndices.clear();
    this.smoothedChroma.fill(0);
    this.currentMatchStartedAt = null;
    this.lookaheadMatchStartedAt = null;
    this.lastAdvanceAt = -Infinity;
    this.lastMatchedChordName = null;
    this.lastRms = 0;
  }

  private scoreOccurrence(
    occ: ChordOccurrence,
    chroma: Float32Array,
    pitch: DetectedPitch | null,
    monophonicClarity: number
  ): number {
    const chromaScore = cosineSimilarity(chroma, occ.template.vector);

    // Hybrid boost: if monophonic YIN detects the exact root or bass note cleanly
    // (e.g. fingerstyle / arpeggio / single-note intro), blend it with chroma score
    let monoBoost = 0;
    if (pitch && pitch.clarity >= monophonicClarity) {
      const targetBassOrRoot = occ.template.bassPc ?? occ.template.rootPc;
      if (
        pitch.pitchClass === occ.template.rootPc ||
        pitch.pitchClass === targetBassOrRoot
      ) {
        monoBoost = 0.22;
      } else if (occ.template.corePitchClasses.includes(pitch.pitchClass)) {
        monoBoost = 0.1;
      }
    }

    return Math.min(1, chromaScore + monoBoost);
  }

  public processFrame(input: FollowerFrameInput): FollowerStepResult {
    const { chroma, pitch, rms, timestampMs } = input;
    const params = SENSITIVITY_THRESHOLDS[this.config.sensitivity];

    // Exponential moving average on chroma to absorb transient pick noise
    const alpha = 0.45;
    for (let i = 0; i < 12; i++) {
      this.smoothedChroma[i] =
        alpha * chroma[i] + (1 - alpha) * this.smoothedChroma[i];
    }

    const isOnset = rms > this.lastRms * 1.45 && rms >= params.minRms;
    this.lastRms = rms;

    if (
      this.timeline.length === 0 ||
      this.activeIndex >= this.timeline.length
    ) {
      return {
        activeIndex: this.activeIndex,
        matchedIndices: new Set(this.matchedIndices),
        justMatchedIndex: null,
        currentScore: 0,
        isCurrentMatching: false,
        accuracyPercent: this.computeAccuracy(),
      };
    }

    // Noise gate
    if (rms < params.minRms) {
      this.currentMatchStartedAt = null;
      this.lookaheadMatchStartedAt = null;
      return {
        activeIndex: this.activeIndex,
        matchedIndices: new Set(this.matchedIndices),
        justMatchedIndex: null,
        currentScore: 0,
        isCurrentMatching: false,
        accuracyPercent: this.computeAccuracy(),
      };
    }

    const currentOcc = this.timeline[this.activeIndex];
    const currentScore = this.scoreOccurrence(
      currentOcc,
      this.smoothedChroma,
      pitch,
      params.monophonicClarity
    );

    const timeSinceAdvance = timestampMs - this.lastAdvanceAt;
    const isRepeatedChord =
      this.lastMatchedChordName !== null &&
      this.lastMatchedChordName === currentOcc.chord;

    // Prevent one sustained strum from double-triggering identical consecutive chords
    const requiredCooldown = isRepeatedChord
      ? isOnset
        ? this.config.cooldownMs
        : this.config.repeatChordDelayMs
      : this.config.cooldownMs;

    const inCooldown = timeSinceAdvance < requiredCooldown;
    const meetsCurrent = currentScore >= params.chromaThreshold;

    let justMatchedIndex: number | null = null;

    if (!inCooldown && meetsCurrent) {
      if (this.currentMatchStartedAt === null) {
        this.currentMatchStartedAt = timestampMs;
      }
      this.lookaheadMatchStartedAt = null;

      if (timestampMs - this.currentMatchStartedAt >= this.config.confirmMs) {
        justMatchedIndex = this.activeIndex;
        this.matchedIndices.add(this.activeIndex);
        this.lastMatchedChordName = currentOcc.chord;
        this.lastAdvanceAt = timestampMs;
        this.activeIndex = Math.min(
          this.timeline.length,
          this.activeIndex + 1
        );
        this.currentMatchStartedAt = null;
      }
    } else {
      this.currentMatchStartedAt = null;

      // 1-step lookahead recovery if musician cleanly played the next chord in order
      const nextOcc = this.timeline[this.activeIndex + 1];
      if (
        !inCooldown &&
        nextOcc &&
        nextOcc.chord !== currentOcc.chord
      ) {
        const nextScore = this.scoreOccurrence(
          nextOcc,
          this.smoothedChroma,
          pitch,
          params.monophonicClarity
        );
        if (
          nextScore >= params.lookaheadThreshold &&
          nextScore > currentScore + 0.08
        ) {
          if (this.lookaheadMatchStartedAt === null) {
            this.lookaheadMatchStartedAt = timestampMs;
          }
          if (
            timestampMs - this.lookaheadMatchStartedAt >=
            this.config.lookaheadConfirmMs
          ) {
            justMatchedIndex = this.activeIndex + 1;
            this.matchedIndices.add(this.activeIndex + 1);
            this.lastMatchedChordName = nextOcc.chord;
            this.lastAdvanceAt = timestampMs;
            this.activeIndex = Math.min(
              this.timeline.length,
              this.activeIndex + 2
            );
            this.lookaheadMatchStartedAt = null;
          }
        } else {
          this.lookaheadMatchStartedAt = null;
        }
      } else {
        this.lookaheadMatchStartedAt = null;
      }
    }

    return {
      activeIndex: this.activeIndex,
      matchedIndices: new Set(this.matchedIndices),
      justMatchedIndex,
      currentScore,
      isCurrentMatching: meetsCurrent,
      accuracyPercent: this.computeAccuracy(),
    };
  }

  private computeAccuracy(): number {
    if (this.timeline.length === 0) return 0;
    return Math.round((this.matchedIndices.size / this.timeline.length) * 100);
  }
}
