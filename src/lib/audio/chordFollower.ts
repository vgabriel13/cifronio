import type { AccidentalPreference, ContentBlock } from "@/lib/types";
import {
  buildChordTemplate,
  type ChordTemplate,
} from "@/lib/audio/chordTemplates";
import type { DetectedPitch } from "@/lib/audio/pitch";
import type { ChordFeatureFrame } from "@/lib/audio/chordFeatures";
import {
  predictChordML,
  scoreExpectedChordWithML,
  type MlChordPrediction,
} from "@/lib/audio/mlChordClassifier";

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
    matchThreshold: number;
    lookaheadThreshold: number;
    minRms: number;
    confirmScale: number;
  }
> = {
  low: {
    matchThreshold: 0.72,
    lookaheadThreshold: 0.80,
    minRms: 0.028,
    confirmScale: 1.25,
  },
  medium: {
    matchThreshold: 0.62,
    lookaheadThreshold: 0.73,
    minRms: 0.018,
    confirmScale: 1.0,
  },
  high: {
    matchThreshold: 0.54,
    lookaheadThreshold: 0.66,
    minRms: 0.012,
    confirmScale: 0.85,
  },
};

export const DEFAULT_FOLLOWER_CONFIG: FollowerConfig = {
  sensitivity: "medium",
  confirmMs: 210,
  lookaheadConfirmMs: 400,
  cooldownMs: 320,
  repeatChordDelayMs: 920,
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
  features: ChordFeatureFrame;
  pitch: DetectedPitch | null;
  rms: number;
  timestampMs: number;
  preference?: AccidentalPreference;
}

export interface FollowerStepResult {
  activeIndex: number;
  matchedIndices: Set<number>;
  justMatchedIndex: number | null;
  currentScore: number;
  isCurrentMatching: boolean;
  accuracyPercent: number;
  mlPrediction: MlChordPrediction;
}

/**
 * ML-powered real-time sequential chord score follower.
 * Replaces fragile monophonic boosting with a trained neural chord classifier +
 * polyphonic coverage guards so isolated root/3rd/5th notes and ambient room noise
 * NEVER trigger false chord matches.
 */
export class SequentialChordFollower {
  private timeline: ChordOccurrence[];
  private config: FollowerConfig;

  private activeIndex = 0;
  private matchedIndices = new Set<number>();
  private smoothedChroma = new Float32Array(12);
  private smoothedBass = new Float32Array(12);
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
    this.smoothedBass.fill(0);
    this.currentMatchStartedAt = null;
    this.lookaheadMatchStartedAt = null;
    this.lastAdvanceAt = -Infinity;
    this.lastMatchedChordName = null;
    this.lastRms = 0;
  }

  private buildSmoothedFrame(raw: ChordFeatureFrame): ChordFeatureFrame {
    const alpha = 0.5;
    for (let i = 0; i < 12; i++) {
      this.smoothedChroma[i] =
        alpha * raw.chroma[i] + (1 - alpha) * this.smoothedChroma[i];
      this.smoothedBass[i] =
        alpha * raw.bassChroma[i] + (1 - alpha) * this.smoothedBass[i];
    }

    // Re-normalize smoothed vectors while preserving instantaneous polyphony metrics
    let cNormSq = 0;
    let bNormSq = 0;
    for (let i = 0; i < 12; i++) {
      cNormSq += this.smoothedChroma[i] * this.smoothedChroma[i];
      bNormSq += this.smoothedBass[i] * this.smoothedBass[i];
    }
    const cNorm = Math.sqrt(cNormSq);
    const bNorm = Math.sqrt(bNormSq);
    const normChroma = new Float32Array(12);
    const normBass = new Float32Array(12);
    if (cNorm > 1e-6) {
      for (let i = 0; i < 12; i++) normChroma[i] = this.smoothedChroma[i] / cNorm;
    }
    if (bNorm > 1e-6) {
      for (let i = 0; i < 12; i++) normBass[i] = this.smoothedBass[i] / bNorm;
    }

    return {
      ...raw,
      chroma: normChroma,
      bassChroma: normBass,
    };
  }

  public processFrame(input: FollowerFrameInput): FollowerStepResult {
    const { features, rms, timestampMs, preference = "sharp" } = input;
    const params = SENSITIVITY_THRESHOLDS[this.config.sensitivity];

    const isOnset = rms > this.lastRms * 1.45 && rms >= params.minRms;
    this.lastRms = rms;

    // Noise gate: reset smoothing slowly on silence so ghost chords don't linger
    if (rms < params.minRms) {
      for (let i = 0; i < 12; i++) {
        this.smoothedChroma[i] *= 0.7;
        this.smoothedBass[i] *= 0.7;
      }
      this.currentMatchStartedAt = null;
      this.lookaheadMatchStartedAt = null;
      return {
        activeIndex: this.activeIndex,
        matchedIndices: new Set(this.matchedIndices),
        justMatchedIndex: null,
        currentScore: 0,
        isCurrentMatching: false,
        accuracyPercent: this.computeAccuracy(),
        mlPrediction: {
          chordLabel: null,
          rootPc: null,
          qualityClass: "non_chord",
          confidence: 0,
          singleNoteProb: 0,
          nonChordProb: 1,
          rejectionReason: "noise",
          probsByRoot: new Float32Array(12 * 8),
        },
      };
    }

    const smoothedFrame = this.buildSmoothedFrame(features);
    const mlPrediction = predictChordML(smoothedFrame, preference);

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
        mlPrediction,
      };
    }

    const currentOcc = this.timeline[this.activeIndex];
    const currentScore = scoreExpectedChordWithML(
      currentOcc.template,
      smoothedFrame,
      mlPrediction
    );

    const timeSinceAdvance = timestampMs - this.lastAdvanceAt;
    const isRepeatedChord =
      this.lastMatchedChordName !== null &&
      this.lastMatchedChordName === currentOcc.chord;

    const requiredCooldown = isRepeatedChord
      ? isOnset
        ? this.config.cooldownMs
        : this.config.repeatChordDelayMs
      : this.config.cooldownMs;

    const inCooldown = timeSinceAdvance < requiredCooldown;
    const meetsCurrent = currentScore >= params.matchThreshold;
    const requiredConfirmMs = Math.round(
      this.config.confirmMs * params.confirmScale
    );

    let justMatchedIndex: number | null = null;

    if (!inCooldown && meetsCurrent) {
      if (this.currentMatchStartedAt === null) {
        this.currentMatchStartedAt = timestampMs;
      }
      this.lookaheadMatchStartedAt = null;

      if (timestampMs - this.currentMatchStartedAt >= requiredConfirmMs) {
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
      if (!inCooldown && nextOcc && nextOcc.chord !== currentOcc.chord) {
        const nextScore = scoreExpectedChordWithML(
          nextOcc.template,
          smoothedFrame,
          mlPrediction
        );
        if (
          nextScore >= params.lookaheadThreshold &&
          nextScore > currentScore + 0.1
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
      mlPrediction,
    };
  }

  private computeAccuracy(): number {
    if (this.timeline.length === 0) return 0;
    return Math.round((this.matchedIndices.size / this.timeline.length) * 100);
  }
}
