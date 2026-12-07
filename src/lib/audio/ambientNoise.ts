import type { AudioCalibrationProfile } from "@/lib/storage/localUserStore";

export interface AmbientNoiseSnapshot {
  noiseFloorRms: number;
  noiseFloorDb: number;
  isCalibrating: boolean;
  snrMultiplier: number;
  bassCompensation: number;
  tuningOffsetCents: number;
  ambientChromaFloor: Float32Array | null;
}

/**
 * Adaptive room-noise floor tracker.
 * Automatically calibrates over the first ~500ms (or hydrates from a user-saved
 * AudioCalibrationProfile) and tracks the 20th percentile of RMS over a sliding
 * window so constant fan/AC/MEMS-mic hum never produces false beats or ghost chords.
 */
export class AmbientNoiseTracker {
  private rmsWindow: number[] = [];
  private dbWindow: number[] = [];
  private noiseFloorRms: number;
  private noiseFloorDb: number;
  private bassCompensation: number;
  private tuningOffsetCents: number;
  private ambientChromaFloor: Float32Array | null;
  private startedAtMs: number | null = null;
  private readonly calibrationDurationMs: number;
  private readonly maxWindowSize = 180; // ~3-4 seconds at ~50Hz
  private snrMultiplier: number;

  constructor(options?: {
    calibration?: AudioCalibrationProfile | null;
    calibrationDurationMs?: number;
    snrMultiplier?: number;
  }) {
    const cal = options?.calibration ?? null;
    this.noiseFloorRms = cal ? Math.max(0.004, cal.noiseFloorRms) : 0.012;
    this.noiseFloorDb = cal ? cal.noiseFloorDb : -64;
    this.bassCompensation = cal ? cal.bassCompensation : 1.15;
    this.tuningOffsetCents = cal ? cal.tuningOffsetCents : 0;
    this.ambientChromaFloor =
      cal && Array.isArray(cal.ambientChromaFloor) && cal.ambientChromaFloor.length === 12
        ? new Float32Array(cal.ambientChromaFloor)
        : null;
    this.calibrationDurationMs = cal ? 0 : (options?.calibrationDurationMs ?? 520);
    this.snrMultiplier = options?.snrMultiplier ?? 2.6;
  }

  public setSnrMultiplier(mult: number): void {
    this.snrMultiplier = Math.max(1.8, Math.min(4.5, mult));
  }

  public reset(calibration?: AudioCalibrationProfile | null): void {
    this.rmsWindow = [];
    this.dbWindow = [];
    this.startedAtMs = null;
    if (calibration) {
      this.noiseFloorRms = Math.max(0.004, calibration.noiseFloorRms);
      this.noiseFloorDb = calibration.noiseFloorDb;
      this.bassCompensation = calibration.bassCompensation;
      this.tuningOffsetCents = calibration.tuningOffsetCents;
      this.ambientChromaFloor =
        calibration.ambientChromaFloor.length === 12
          ? new Float32Array(calibration.ambientChromaFloor)
          : null;
    }
  }

  /**
   * Feeds a frame's RMS and median musical-band dB to update the adaptive noise floor.
   */
  public observe(
    rms: number,
    medianBandDb: number,
    timestampMs: number
  ): AmbientNoiseSnapshot {
    if (this.startedAtMs === null) {
      this.startedAtMs = timestampMs;
    }

    const elapsed = timestampMs - this.startedAtMs;
    const isCalibrating = elapsed < this.calibrationDurationMs;

    this.rmsWindow.push(rms);
    if (this.rmsWindow.length > this.maxWindowSize) {
      this.rmsWindow.shift();
    }

    if (Number.isFinite(medianBandDb) && medianBandDb > -115) {
      this.dbWindow.push(medianBandDb);
      if (this.dbWindow.length > this.maxWindowSize) {
        this.dbWindow.shift();
      }
    }

    if (isCalibrating) {
      // During initial silent calibration window, estimate the 75th percentile as quiet room ceiling
      const sortedRms = [...this.rmsWindow].sort((a, b) => a - b);
      const p75 = sortedRms[Math.floor(sortedRms.length * 0.75)] ?? rms;
      this.noiseFloorRms = Math.max(0.004, Math.min(0.08, p75));

      if (this.dbWindow.length > 0) {
        const sortedDb = [...this.dbWindow].sort((a, b) => a - b);
        this.noiseFloorDb =
          sortedDb[Math.floor(sortedDb.length * 0.75)] ?? this.noiseFloorDb;
      }
    } else if (this.rmsWindow.length >= 20) {
      // Continuous slow adaptation using 20th percentile (quiet gaps between strums)
      const sortedRms = [...this.rmsWindow].sort((a, b) => a - b);
      const p20 = sortedRms[Math.floor(sortedRms.length * 0.2)] ?? this.noiseFloorRms;
      // Only adapt gently so sustained chords don't inflate the noise floor
      const clampedTarget = Math.max(0.004, Math.min(0.06, p20));
      const rate = clampedTarget < this.noiseFloorRms ? 0.08 : 0.015;
      this.noiseFloorRms =
        this.noiseFloorRms * (1 - rate) + clampedTarget * rate;

      if (this.dbWindow.length >= 20) {
        const sortedDb = [...this.dbWindow].sort((a, b) => a - b);
        const dbP20 = sortedDb[Math.floor(sortedDb.length * 0.2)] ?? this.noiseFloorDb;
        const dbRate = dbP20 < this.noiseFloorDb ? 0.08 : 0.015;
        this.noiseFloorDb =
          this.noiseFloorDb * (1 - dbRate) + dbP20 * dbRate;
      }
    }

    return {
      noiseFloorRms: this.noiseFloorRms,
      noiseFloorDb: this.noiseFloorDb,
      isCalibrating,
      snrMultiplier: this.snrMultiplier,
      bassCompensation: this.bassCompensation,
      tuningOffsetCents: this.tuningOffsetCents,
      ambientChromaFloor: this.ambientChromaFloor,
    };
  }

  public getEffectiveRmsGate(minAbsoluteRms = 0.018): number {
    return Math.max(minAbsoluteRms, this.noiseFloorRms * this.snrMultiplier);
  }

  public isSoundActive(rms: number, minAbsoluteRms = 0.018): boolean {
    return rms >= this.getEffectiveRmsGate(minAbsoluteRms);
  }

  public getSnapshot(): AmbientNoiseSnapshot {
    return {
      noiseFloorRms: this.noiseFloorRms,
      noiseFloorDb: this.noiseFloorDb,
      isCalibrating: false,
      snrMultiplier: this.snrMultiplier,
      bassCompensation: this.bassCompensation,
      tuningOffsetCents: this.tuningOffsetCents,
      ambientChromaFloor: this.ambientChromaFloor,
    };
  }
}

/**
 * Helper to compute the 45th-percentile dB in the musical band (73 Hz – 1900 Hz)
 * for feeding into AmbientNoiseTracker.
 */
export function computeMedianBandDb(
  dbMagnitudes: Float32Array,
  sampleRate: number,
  fftSize: number
): number {
  const binHz = sampleRate / fftSize;
  const minBin = Math.max(1, Math.floor(73 / binHz));
  const maxBin = Math.min(dbMagnitudes.length - 1, Math.ceil(1900 / binHz));
  const vals: number[] = [];
  for (let b = minBin; b <= maxBin; b += 2) {
    const v = dbMagnitudes[b];
    if (Number.isFinite(v) && v > -119) vals.push(v);
  }
  if (vals.length === 0) return -90;
  vals.sort((a, b) => a - b);
  return vals[Math.floor(vals.length * 0.45)];
}
