/**
 * Real-time acoustic beat / tempo (BPM) tracker for Dynamic Auto-Scroll.
 * Uses half-wave rectified spectral flux + adaptive onset peaking + IOI histogram
 * to track live strumming/rhythm tempo between 55 and 185 BPM.
 */

export interface BeatEstimate {
  bpm: number | null;
  confidence: number; // 0 .. 1
  isPlaying: boolean;
  onBeatPulse: boolean;
}

export class BeatTempoDetector {
  private prevSpectrum: Float32Array | null = null;
  private fluxHistory: number[] = [];
  private onsetTimesMs: number[] = [];
  private lastOnsetMs = -Infinity;
  private lastActiveSoundMs = -Infinity;
  private smoothedBpm: number | null = null;
  private smoothedConfidence = 0;

  private readonly minBpm = 55;
  private readonly maxBpm = 185;
  private readonly minOnsetGapMs = 220; // <= 272 max sub-beat
  private readonly historyWindowSize = 48; // ~0.8-1.5s of frames
  private readonly onsetWindowMs = 8000; // keep last 8s of beats

  public reset(): void {
    this.prevSpectrum = null;
    this.fluxHistory = [];
    this.onsetTimesMs = [];
    this.lastOnsetMs = -Infinity;
    this.lastActiveSoundMs = -Infinity;
    this.smoothedBpm = null;
    this.smoothedConfidence = 0;
  }

  public processFrame(
    dbMagnitudes: Float32Array,
    sampleRate: number,
    fftSize: number,
    rms: number,
    timestampMs: number
  ): BeatEstimate {
    const isAudible = rms >= 0.012;
    if (isAudible) {
      this.lastActiveSoundMs = timestampMs;
    }

    const binHz = sampleRate / fftSize;
    const minBin = Math.max(1, Math.floor(80 / binHz));
    const maxBin = Math.min(dbMagnitudes.length - 1, Math.ceil(2600 / binHz));
    const bandLen = Math.max(1, maxBin - minBin + 1);

    if (!this.prevSpectrum || this.prevSpectrum.length !== bandLen) {
      this.prevSpectrum = new Float32Array(bandLen);
      for (let i = 0; i < bandLen; i++) {
        this.prevSpectrum[i] = Math.max(-90, dbMagnitudes[minBin + i] ?? -90);
      }
      return {
        bpm: this.smoothedBpm,
        confidence: this.smoothedConfidence,
        isPlaying: timestampMs - this.lastActiveSoundMs < 2600,
        onBeatPulse: false,
      };
    }

    // Half-wave rectified spectral flux in dB domain
    let flux = 0;
    for (let i = 0; i < bandLen; i++) {
      const cur = Math.max(-90, dbMagnitudes[minBin + i] ?? -90);
      const diff = cur - this.prevSpectrum[i];
      if (diff > 1.2) {
        flux += diff;
      }
      this.prevSpectrum[i] = cur;
    }
    flux /= bandLen;

    this.fluxHistory.push(flux);
    if (this.fluxHistory.length > this.historyWindowSize) {
      this.fluxHistory.shift();
    }

    // Adaptive peak threshold (mean + 1.35 * std)
    let mean = 0;
    for (let i = 0; i < this.fluxHistory.length; i++) mean += this.fluxHistory[i];
    mean /= Math.max(1, this.fluxHistory.length);

    let variance = 0;
    for (let i = 0; i < this.fluxHistory.length; i++) {
      const d = this.fluxHistory[i] - mean;
      variance += d * d;
    }
    const std = Math.sqrt(variance / Math.max(1, this.fluxHistory.length));
    const threshold = Math.max(0.55, mean + 1.35 * std);

    let onBeatPulse = false;
    if (
      isAudible &&
      flux > threshold &&
      timestampMs - this.lastOnsetMs >= this.minOnsetGapMs
    ) {
      this.lastOnsetMs = timestampMs;
      this.onsetTimesMs.push(timestampMs);
      onBeatPulse = true;
    }

    // Prune old onsets outside 8s window
    while (
      this.onsetTimesMs.length > 0 &&
      timestampMs - this.onsetTimesMs[0] > this.onsetWindowMs
    ) {
      this.onsetTimesMs.shift();
    }

    // Estimate BPM via pairwise IOI histogram with octave folding into [68, 165] BPM preferred zone
    if (this.onsetTimesMs.length >= 4) {
      const bins = new Float32Array(this.maxBpm - this.minBpm + 1);
      const n = this.onsetTimesMs.length;

      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < Math.min(n, i + 5); j++) {
          const dt = this.onsetTimesMs[j] - this.onsetTimesMs[i];
          if (dt < 240 || dt > 1600) continue;
          let candidateBpm = 60000 / dt;
          while (candidateBpm < 68) candidateBpm *= 2;
          while (candidateBpm > 165) candidateBpm /= 2;
          const rounded = Math.round(candidateBpm);
          if (rounded >= this.minBpm && rounded <= this.maxBpm) {
            // Slight preference for adjacent onsets and recent beats
            const recencyWeight = 0.5 + 0.5 * (j / n);
            const adjWeight = j === i + 1 ? 1.4 : 0.75;
            const weight = recencyWeight * adjWeight;
            const idx = rounded - this.minBpm;
            bins[idx] += weight;
            if (idx > 0) bins[idx - 1] += weight * 0.55;
            if (idx + 1 < bins.length) bins[idx + 1] += weight * 0.55;
          }
        }
      }

      let bestIdx = 0;
      let bestScore = 0;
      let totalScore = 0;
      for (let i = 0; i < bins.length; i++) {
        totalScore += bins[i];
        if (bins[i] > bestScore) {
          bestScore = bins[i];
          bestIdx = i;
        }
      }

      if (bestScore > 1.8 && totalScore > 0) {
        const rawBpm = this.minBpm + bestIdx;
        const conf = Math.min(1, (bestScore / totalScore) * 3.5);
        this.smoothedBpm =
          this.smoothedBpm === null
            ? rawBpm
            : this.smoothedBpm * 0.85 + rawBpm * 0.15;
        this.smoothedConfidence = this.smoothedConfidence * 0.8 + conf * 0.2;
      }
    }

    const isPlaying = timestampMs - this.lastActiveSoundMs < 2600;
    if (!isPlaying) {
      this.smoothedConfidence *= 0.96;
    }

    return {
      bpm: this.smoothedBpm !== null ? Math.round(this.smoothedBpm) : null,
      confidence: Number(this.smoothedConfidence.toFixed(2)),
      isPlaying,
      onBeatPulse,
    };
  }
}
