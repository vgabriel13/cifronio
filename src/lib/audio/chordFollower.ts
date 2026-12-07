import type { AccidentalPreference, ContentBlock } from "@/lib/types";
import type { AudioExecutionProfile } from "@/lib/storage/localUserStore";
import {
  buildChordTemplate,
  type ChordTemplate,
} from "@/lib/audio/chordTemplates";
import { normalizeVector, type DetectedPitch } from "@/lib/audio/pitch";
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
  executionProfile: AudioExecutionProfile;
  confirmMs: number;
  lookaheadConfirmMs: number;
  cooldownMs: number;
  repeatChordDelayMs: number;
  minStayBeforeLookaheadMs: number;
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
    matchThreshold: 0.70,
    lookaheadThreshold: 0.80,
    minRms: 0.028,
    confirmScale: 1.25,
  },
  medium: {
    matchThreshold: 0.59,
    lookaheadThreshold: 0.74,
    minRms: 0.018,
    confirmScale: 1.0,
  },
  high: {
    matchThreshold: 0.51,
    lookaheadThreshold: 0.66,
    minRms: 0.012,
    confirmScale: 0.85,
  },
};

export const DEFAULT_FOLLOWER_CONFIG: FollowerConfig = {
  sensitivity: "medium",
  executionProfile: "strum",
  confirmMs: 190,
  lookaheadConfirmMs: 420,
  cooldownMs: 300,
  repeatChordDelayMs: 900,
  minStayBeforeLookaheadMs: 850,
};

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
  /** Dynamic noise gate from AmbientNoiseTracker (overrides fixed minRms when higher) */
  dynamicRmsGate?: number;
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

interface ArpeggioRingItem {
  timestampMs: number;
  chroma: Float32Array;
  bassChroma: Float32Array;
}

/**
 * ML-powered Sequential Chord Score Follower v2:
 *  1) Anti-skip guard for alternating cadences (e.g. Am -> E7 -> Am):
 *     NEVER allows lookahead to skip an intermediate chord (E7) just because the
 *     previously matched chord (Am) is still ringing! Requires harmonic departure first.
 *  2) Onset-aware fast chroma reset: flushes residual sustain of the previous chord
 *     immediately on a new strum attack so E7 isn't drowned by Am's tail.
 *  3) Execution profiles:
 *     - "strum": crisp attack reset, fast transitions
 *     - "fingerstyle": 380ms arpeggio ring-buffer accumulation (while still rejecting 1-note solo)
 *     - "noisy": stricter SNR gate & longer confirmation stability
 */
export class SequentialChordFollower {
  private timeline: ChordOccurrence[];
  private config: FollowerConfig;

  private activeIndex = 0;
  private matchedIndices = new Set<number>();
  private smoothedChroma = new Float32Array(12);
  private smoothedBass = new Float32Array(12);
  private arpeggioRing: ArpeggioRingItem[] = [];
  private lastRms = 0;

  private currentMatchStartedAt: number | null = null;
  private lookaheadMatchStartedAt: number | null = null;
  private lastAdvanceAt = -Infinity;
  private lastMatchedChord: ChordOccurrence | null = null;
  /** Tracks whether audio has genuinely departed from `lastMatchedChord` since the last advance */
  private departedFromLastChord = true;
  private departureStartedAt: number | null = null;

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

  public setExecutionProfile(profile: AudioExecutionProfile): void {
    this.config.executionProfile = profile;
    if (profile !== "fingerstyle") {
      this.arpeggioRing = [];
    }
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
    this.lastMatchedChord = null;
    this.departedFromLastChord = true;
    this.departureStartedAt = null;
  }

  public reset(): void {
    this.activeIndex = 0;
    this.matchedIndices.clear();
    this.smoothedChroma.fill(0);
    this.smoothedBass.fill(0);
    this.arpeggioRing = [];
    this.currentMatchStartedAt = null;
    this.lookaheadMatchStartedAt = null;
    this.lastAdvanceAt = -Infinity;
    this.lastMatchedChord = null;
    this.departedFromLastChord = true;
    this.departureStartedAt = null;
    this.lastRms = 0;
  }

  private buildEffectiveFrame(
    raw: ChordFeatureFrame,
    isStrongOnset: boolean,
    timestampMs: number
  ): ChordFeatureFrame {
    // Onset-aware fast reset: flush previous chord's tail immediately on a fresh strum!
    const alpha = isStrongOnset
      ? 0.85
      : this.config.executionProfile === "noisy"
        ? 0.38
        : 0.52;

    for (let i = 0; i < 12; i++) {
      this.smoothedChroma[i] =
        alpha * raw.chroma[i] + (1 - alpha) * this.smoothedChroma[i];
      this.smoothedBass[i] =
        alpha * raw.bassChroma[i] + (1 - alpha) * this.smoothedBass[i];
    }

    let finalChroma = normalizeVector(this.smoothedChroma);
    let finalBass = normalizeVector(this.smoothedBass);
    let finalDelta = raw.deltaChroma;
    let activePitchCount = raw.activePitchCount;
    let secondPeakRatio = raw.secondPeakRatio;
    let thirdPeakRatio = raw.thirdPeakRatio;
    let fourthPeakRatio = raw.fourthPeakRatio;
    let chromaEntropy = raw.chromaEntropy;

    // Fingerstyle / Arpeggio mode: accumulate distinct plucked notes over a 420ms window
    if (this.config.executionProfile === "fingerstyle") {
      this.arpeggioRing.push({
        timestampMs,
        chroma: new Float32Array(raw.chroma),
        bassChroma: new Float32Array(raw.bassChroma),
      });
      while (
        this.arpeggioRing.length > 0 &&
        timestampMs - this.arpeggioRing[0].timestampMs > 420
      ) {
        this.arpeggioRing.shift();
      }

      const accChroma = new Float32Array(12);
      const accBass = new Float32Array(12);
      for (const item of this.arpeggioRing) {
        const ageFactor = Math.max(
          0.5,
          1 - (timestampMs - item.timestampMs) / 560
        );
        for (let i = 0; i < 12; i++) {
          accChroma[i] = Math.max(accChroma[i], item.chroma[i] * ageFactor);
          accBass[i] = Math.max(accBass[i], item.bassChroma[i] * ageFactor);
        }
      }
      finalChroma = normalizeVector(accChroma);
      finalBass = normalizeVector(accBass);
      finalDelta = finalChroma;

      // Recompute full polyphony & entropy stats on accumulated arpeggio buffer
      // (A lone repeated note still has entropy ~0.15 & 1 peak; a real Am/E7 arpeggio has 3-4!)
      const sorted = Array.from(finalChroma).sort((a, b) => b - a);
      const top1 = sorted[0] || 0;
      secondPeakRatio = top1 > 1e-6 ? sorted[1] / top1 : 0;
      thirdPeakRatio = top1 > 1e-6 ? sorted[2] / top1 : 0;
      fourthPeakRatio = top1 > 1e-6 ? sorted[3] / top1 : 0;
      let count = 0;
      let sumSq = 0;
      if (top1 > 0.1) {
        for (let i = 0; i < 12; i++) {
          if (finalChroma[i] >= top1 * 0.26) count++;
          sumSq += finalChroma[i] * finalChroma[i];
        }
      }
      activePitchCount = count;
      let ent = 0;
      if (sumSq > 1e-9) {
        for (let i = 0; i < 12; i++) {
          const p = (finalChroma[i] * finalChroma[i]) / sumSq;
          if (p > 1e-9) ent -= p * Math.log2(p);
        }
        ent /= Math.log2(12);
      } else {
        ent = 1;
      }
      chromaEntropy = Math.max(0, Math.min(1, ent));
    }

    return {
      ...raw,
      chroma: finalChroma,
      bassChroma: finalBass,
      deltaChroma: finalDelta,
      chromaEntropy,
      secondPeakRatio,
      thirdPeakRatio,
      fourthPeakRatio,
      activePitchCount,
      activePitchCountNorm: Math.min(1, activePitchCount / 6),
    };
  }

  public processFrame(input: FollowerFrameInput): FollowerStepResult {
    const {
      features,
      rms,
      timestampMs,
      preference = "sharp",
      dynamicRmsGate,
    } = input;
    const params = SENSITIVITY_THRESHOLDS[this.config.sensitivity];
    const profileRmsBoost = this.config.executionProfile === "noisy" ? 1.35 : 1.0;
    const effectiveMinRms = Math.max(
      params.minRms * profileRmsBoost,
      dynamicRmsGate ?? 0
    );

    const isStrongOnset =
      rms > this.lastRms * 1.4 && rms >= effectiveMinRms * 1.1;
    this.lastRms = rms;

    // Noise gate: silence cleanly decays history and counts as harmonic departure
    if (rms < effectiveMinRms) {
      for (let i = 0; i < 12; i++) {
        this.smoothedChroma[i] *= 0.65;
        this.smoothedBass[i] *= 0.65;
      }
      if (!this.departedFromLastChord) {
        if (this.departureStartedAt === null) {
          this.departureStartedAt = timestampMs;
        } else if (timestampMs - this.departureStartedAt >= 200) {
          this.departedFromLastChord = true;
        }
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

    const effectiveFrame = this.buildEffectiveFrame(
      features,
      isStrongOnset,
      timestampMs
    );
    const mlPrediction = predictChordML(effectiveFrame, preference);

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

    // Track whether the musician has actually stopped playing `lastMatchedChord`
    if (this.lastMatchedChord && !this.departedFromLastChord) {
      const stillPlayingPrevScore = scoreExpectedChordWithML(
        this.lastMatchedChord.template,
        effectiveFrame,
        mlPrediction
      );
      if (stillPlayingPrevScore < 0.44) {
        if (this.departureStartedAt === null) {
          this.departureStartedAt = timestampMs;
        } else if (timestampMs - this.departureStartedAt >= 240) {
          this.departedFromLastChord = true;
        }
      } else {
        this.departureStartedAt = null;
      }
    }

    const currentOcc = this.timeline[this.activeIndex];
    const currentScore = scoreExpectedChordWithML(
      currentOcc.template,
      effectiveFrame,
      mlPrediction
    );

    const timeSinceAdvance = timestampMs - this.lastAdvanceAt;
    const isRepeatedChord =
      this.lastMatchedChord !== null &&
      this.lastMatchedChord.chord === currentOcc.chord;

    const requiredCooldown = isRepeatedChord
      ? isStrongOnset
        ? this.config.cooldownMs
        : this.config.repeatChordDelayMs
      : this.config.cooldownMs;

    const inCooldown = timeSinceAdvance < requiredCooldown;
    const profileConfirmScale =
      this.config.executionProfile === "noisy" ? 1.2 : 1.0;
    const requiredConfirmMs = Math.round(
      this.config.confirmMs * params.confirmScale * profileConfirmScale
    );
    const meetsCurrent = currentScore >= params.matchThreshold;

    let justMatchedIndex: number | null = null;

    if (!inCooldown && meetsCurrent) {
      if (this.currentMatchStartedAt === null) {
        this.currentMatchStartedAt = timestampMs;
      }
      this.lookaheadMatchStartedAt = null;

      if (timestampMs - this.currentMatchStartedAt >= requiredConfirmMs) {
        justMatchedIndex = this.activeIndex;
        this.matchedIndices.add(this.activeIndex);
        this.lastMatchedChord = currentOcc;
        this.departedFromLastChord = false;
        this.departureStartedAt = null;
        this.lastAdvanceAt = timestampMs;
        this.activeIndex = Math.min(
          this.timeline.length,
          this.activeIndex + 1
        );
        this.currentMatchStartedAt = null;
      }
    } else {
      this.currentMatchStartedAt = null;

      // 1-step lookahead recovery WITH STRICT ANTI-SKIP GUARD FOR ALTERNATING CADENCES (Am -> E7 -> Am)!
      const nextOcc = this.timeline[this.activeIndex + 1];
      const nextEqualsPreviouslyMatched =
        this.lastMatchedChord !== null &&
        nextOcc !== undefined &&
        nextOcc.chord === this.lastMatchedChord.chord;

      // Never let lookahead skip E7 just because Am is still ringing!
      const lookaheadAllowed =
        !inCooldown &&
        nextOcc !== undefined &&
        nextOcc.chord !== currentOcc.chord &&
        timeSinceAdvance >= this.config.minStayBeforeLookaheadMs &&
        (!nextEqualsPreviouslyMatched || this.departedFromLastChord);

      if (lookaheadAllowed) {
        const nextScore = scoreExpectedChordWithML(
          nextOcc.template,
          effectiveFrame,
          mlPrediction
        );
        if (
          nextScore >= params.lookaheadThreshold &&
          nextScore > currentScore + 0.14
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
            this.lastMatchedChord = nextOcc;
            this.departedFromLastChord = false;
            this.departureStartedAt = null;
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
