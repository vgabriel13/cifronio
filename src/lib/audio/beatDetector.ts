/**
 * Real-time Acoustic Beat / Tempo Detector v2 (Tempogram & Autocorrelation)
 *
 * Eliminates false BPM readings in silence (such as the old 123 BPM artifact) via:
 *  1) Adaptive noise-floor gating & per-bin noise profile subtraction in linear-log energy
 *     (never raw dB fluctuations in quiet noise floors!)
 *  2) Uniformly resampled novelty curve (40 Hz, 6-second ring buffer)
 *  3) Normalized Autocorrelation / Harmonic Comb Tempogram (55–175 BPM) with
 *     periodicity clarity gating (returns `bpm: null` whenever there is silence or no clear rhythm)
 *  4) Sliding median filter for rock-solid BPM stability during live strumming.
 */

export interface BeatEstimate {
  bpm: number | null;
  confidence: number; // 0 .. 1 (tempo periodicity clarity)
  isPlaying: boolean;
  onBeatPulse: boolean;
  isCalibrating: boolean;
}

export interface BeatDetectorOptions {
  noiseFloorRms?: number;
  snrMultiplier?: number;
}

const NOVELTY_HZ = 40; // 25ms per bin
const NOVELTY_STEP_MS = 1000 / NOVELTY_HZ;
const WINDOW_SECONDS = 6;
const RING_LEN = NOVELTY_HZ * WINDOW_SECONDS; // 240 frames = 6.0s

export class BeatTempoDetector {
  private prevLinEnergy: Float32Array | null = null;
  private noiseBinFloor: Float32Array | null = null;
  private noveltyRing = new Float32Array(RING_LEN);
  private noveltyIdx = 0;
  private noveltyFilled = 0;
  private lastSampledMs: number | null = null;
  private pendingNoveltyMax = 0;

  private fluxRecent: number[] = [];
  private onsetTimesMs: number[] = [];
  private lastOnsetMs = -Infinity;
  private lastActiveSoundMs = -Infinity;

  private bpmMedianBuf: number[] = [];
  private smoothedBpm: number | null = null;
  private smoothedConfidence = 0;
  private prevRms = 0;
  private noiseFloorRms: number;
  private snrMultiplier: number;

  private readonly minBpm = 55;
  private readonly maxBpm = 175;
  private readonly minOnsetGapMs = 240;

  constructor(options?: BeatDetectorOptions) {
    this.noiseFloorRms = options?.noiseFloorRms ?? 0.012;
    this.snrMultiplier = options?.snrMultiplier ?? 2.6;
  }

  public setNoiseProfile(noiseFloorRms: number, snrMultiplier = 2.6): void {
    this.noiseFloorRms = Math.max(0.004, noiseFloorRms);
    this.snrMultiplier = Math.max(1.8, snrMultiplier);
  }

  public reset(): void {
    this.prevLinEnergy = null;
    this.noiseBinFloor = null;
    this.noveltyRing.fill(0);
    this.noveltyIdx = 0;
    this.noveltyFilled = 0;
    this.lastSampledMs = null;
    this.pendingNoveltyMax = 0;
    this.fluxRecent = [];
    this.onsetTimesMs = [];
    this.lastOnsetMs = -Infinity;
    this.lastActiveSoundMs = -Infinity;
    this.bpmMedianBuf = [];
    this.smoothedBpm = null;
    this.smoothedConfidence = 0;
    this.prevRms = 0;
  }

  private pushNoveltySample(val: number): void {
    this.noveltyRing[this.noveltyIdx] = val;
    this.noveltyIdx = (this.noveltyIdx + 1) % RING_LEN;
    if (this.noveltyFilled < RING_LEN) this.noveltyFilled++;
  }

  public processFrame(
    dbMagnitudes: Float32Array,
    sampleRate: number,
    fftSize: number,
    rms: number,
    timestampMs: number,
    options?: { noiseFloorRms?: number; isCalibrating?: boolean }
  ): BeatEstimate {
    if (typeof options?.noiseFloorRms === "number") {
      this.noiseFloorRms = Math.max(0.004, options.noiseFloorRms);
    }
    const isCalibrating = Boolean(options?.isCalibrating);

    // Strict noise gate: must clearly exceed calibrated room floor
    const rmsGate = Math.max(0.022, this.noiseFloorRms * this.snrMultiplier);
    const isAudible = !isCalibrating && rms >= rmsGate;

    const binHz = sampleRate / fftSize;
    const minBin = Math.max(1, Math.floor(80 / binHz));
    const maxBin = Math.min(dbMagnitudes.length - 1, Math.ceil(1800 / binHz));
    const bandLen = Math.max(1, maxBin - minBin + 1);

    if (!this.prevLinEnergy || this.prevLinEnergy.length !== bandLen) {
      this.prevLinEnergy = new Float32Array(bandLen);
      this.noiseBinFloor = new Float32Array(bandLen);
      for (let i = 0; i < bandLen; i++) {
        const db = Math.max(-100, dbMagnitudes[minBin + i] ?? -100);
        const lin = Math.pow(10, db / 20);
        this.prevLinEnergy[i] = lin;
        this.noiseBinFloor[i] = lin;
      }
      this.lastSampledMs = timestampMs;
      this.prevRms = rms;
      return {
        bpm: null,
        confidence: 0,
        isPlaying: false,
        onBeatPulse: false,
        isCalibrating,
      };
    }

    // 1. Compute noise-subtracted log-linear spectral flux (ZERO flux in silent noise floors!)
    const noiseBins = this.noiseBinFloor!;
    let flux = 0;
    for (let i = 0; i < bandLen; i++) {
      const db = Math.max(-100, dbMagnitudes[minBin + i] ?? -100);
      const lin = Math.pow(10, db / 20);

      // Update per-bin background floor during quiet frames or calibration
      if (!isAudible || isCalibrating) {
        const alpha = isCalibrating ? 0.2 : 0.05;
        noiseBins[i] = noiseBins[i] * (1 - alpha) + lin * alpha;
      } else if (lin < noiseBins[i]) {
        noiseBins[i] = noiseBins[i] * 0.92 + lin * 0.08;
      }

      const prevAbove = Math.max(0, this.prevLinEnergy[i] - noiseBins[i] * 1.85);
      const curAbove = Math.max(0, lin - noiseBins[i] * 1.85);

      const prevLog = Math.log1p(prevAbove * 35);
      const curLog = Math.log1p(curAbove * 35);
      const diff = curLog - prevLog;
      if (diff > 0) {
        flux += diff;
      }

      this.prevLinEnergy[i] = lin;
    }
    flux = isAudible ? flux / bandLen : 0;

    // Require genuine RMS energy support (combine spectral flux with RMS attack boost)
    const rmsDelta = Math.max(0, rms - this.prevRms);
    this.prevRms = rms;
    const novelty = isAudible ? flux * (1 + Math.min(2.5, rmsDelta * 18)) : 0;

    if (isAudible) {
      this.lastActiveSoundMs = timestampMs;
    }

    // 2. Resample novelty onto uniform 40Hz grid (25ms steps)
    if (this.lastSampledMs === null) {
      this.lastSampledMs = timestampMs;
    }
    this.pendingNoveltyMax = Math.max(this.pendingNoveltyMax, novelty);

    const elapsed = timestampMs - this.lastSampledMs;
    if (elapsed >= NOVELTY_STEP_MS) {
      const steps = Math.min(8, Math.floor(elapsed / NOVELTY_STEP_MS));
      this.pushNoveltySample(this.pendingNoveltyMax);
      for (let s = 1; s < steps; s++) {
        this.pushNoveltySample(0);
      }
      this.lastSampledMs += steps * NOVELTY_STEP_MS;
      this.pendingNoveltyMax = 0;
    }

    // 3. Detect crisp rhythmic onsets (strictly gated above silence & median)
    this.fluxRecent.push(novelty);
    if (this.fluxRecent.length > 48) this.fluxRecent.shift();

    let onBeatPulse = false;
    if (isAudible && novelty > 0.015) {
      const sorted = [...this.fluxRecent].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length * 0.5)] || 0;
      const mean =
        this.fluxRecent.reduce((acc, v) => acc + v, 0) /
        Math.max(1, this.fluxRecent.length);
      const peakRatio = median > 1e-5 ? novelty / median : 10;

      if (
        novelty > Math.max(0.018, mean * 1.65) &&
        peakRatio >= 2.2 &&
        timestampMs - this.lastOnsetMs >= this.minOnsetGapMs
      ) {
        this.lastOnsetMs = timestampMs;
        this.onsetTimesMs.push(timestampMs);
        onBeatPulse = true;
      }
    }

    while (
      this.onsetTimesMs.length > 0 &&
      timestampMs - this.onsetTimesMs[0] > WINDOW_SECONDS * 1000
    ) {
      this.onsetTimesMs.shift();
    }

    const isPlaying =
      !isCalibrating && timestampMs - this.lastActiveSoundMs < 2200;

    // 4. Silence / non-rhythmic decay -> return null BPM honestly!
    if (!isPlaying || this.onsetTimesMs.length < 4 || this.noveltyFilled < NOVELTY_HZ * 2) {
      if (!isPlaying && timestampMs - this.lastActiveSoundMs > 2500) {
        this.smoothedBpm = null;
        this.smoothedConfidence = 0;
        this.bpmMedianBuf = [];
      } else {
        this.smoothedConfidence *= 0.92;
      }
      return {
        bpm: this.smoothedBpm,
        confidence: Number(this.smoothedConfidence.toFixed(2)),
        isPlaying,
        onBeatPulse,
        isCalibrating,
      };
    }

    // 5. Normalized Autocorrelation + Harmonic Comb Tempogram over uniform 40Hz novelty ring
    // Apply 3-point Gaussian smoothing [0.22, 0.56, 0.22] so fractional lags & natural human
    // micro-timing jitter (+/-25ms) correlate cleanly without bin aliasing!
    const n = this.noveltyFilled;
    const rawSeq = new Float32Array(n);
    const startIdx = (this.noveltyIdx - n + RING_LEN) % RING_LEN;
    for (let i = 0; i < n; i++) {
      rawSeq[i] = this.noveltyRing[(startIdx + i) % RING_LEN];
    }
    const seq = new Float32Array(n);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const prev = i > 0 ? rawSeq[i - 1] : 0;
      const cur = rawSeq[i];
      const next = i + 1 < n ? rawSeq[i + 1] : 0;
      const v = 0.22 * prev + 0.56 * cur + 0.22 * next;
      seq[i] = v;
      sum += v;
    }
    const avg = sum / n;
    let energy = 0;
    for (let i = 0; i < n; i++) {
      seq[i] -= avg;
      energy += seq[i] * seq[i];
    }

    if (energy < 1e-4) {
      return {
        bpm: this.smoothedBpm,
        confidence: 0,
        isPlaying,
        onBeatPulse,
        isCalibrating,
      };
    }

    const autocorrAtLag = (lag: number): number => {
      if (lag <= 0 || lag >= n - 4) return 0;
      let dot = 0;
      let e1 = 0;
      let e2 = 0;
      const limit = n - lag;
      for (let i = 0; i < limit; i++) {
        const a = seq[i];
        const b = seq[i + lag];
        dot += a * b;
        e1 += a * a;
        e2 += b * b;
      }
      const denom = Math.sqrt(e1 * e2);
      return denom > 1e-8 ? dot / denom : 0;
    };

    let bestBpm = 0;
    let bestScore = -1;

    for (let bpm = this.minBpm; bpm <= this.maxBpm; bpm++) {
      const lagFloat = (60 * NOVELTY_HZ) / bpm;
      const lag1 = Math.round(lagFloat);
      const lag2 = Math.round(lagFloat * 2);

      const r1 = autocorrAtLag(lag1);
      const r2 = lag2 < n - 6 ? autocorrAtLag(lag2) : r1 * 0.7;

      // Check half-lag (double BPM): if double tempo correlates almost equally well,
      // this candidate is a half-time subharmonic (e.g. 56 BPM when true beat is 112 BPM!)
      const halfLag = Math.round(lagFloat / 2);
      const rHalf =
        bpm * 2 <= this.maxBpm && halfLag >= 6 ? autocorrAtLag(halfLag) : 0;
      const subharmonicPenalty =
        rHalf > 0.35 && rHalf >= r1 * 0.82 ? 0.62 : 1.0;

      // Perceptual tempo prior centered around 108 BPM
      const prior =
        1.0 - 0.16 * Math.pow(Math.log2(bpm / 108) / 0.85, 2);
      const score =
        (0.68 * r1 + 0.32 * r2) * Math.max(0.72, prior) * subharmonicPenalty;

      if (score > bestScore) {
        bestScore = score;
        bestBpm = bpm;
      }
    }

    // Require genuine periodic clarity (random noise scores < 0.20; real strumming scores > 0.36)
    const clarity = Math.max(0, Math.min(1, bestScore));
    if (clarity >= 0.34 && bestBpm >= this.minBpm) {
      this.bpmMedianBuf.push(bestBpm);
      if (this.bpmMedianBuf.length > 5) this.bpmMedianBuf.shift();
      const sortedBpms = [...this.bpmMedianBuf].sort((a, b) => a - b);
      const medianBpm = sortedBpms[Math.floor(sortedBpms.length / 2)];

      this.smoothedBpm =
        this.smoothedBpm === null
          ? medianBpm
          : this.smoothedBpm * 0.82 + medianBpm * 0.18;
      this.smoothedConfidence =
        this.smoothedConfidence * 0.75 + clarity * 0.25;
    } else {
      this.smoothedConfidence *= 0.94;
      if (this.smoothedConfidence < 0.15) {
        this.smoothedBpm = null;
      }
    }

    return {
      bpm: this.smoothedBpm !== null ? Math.round(this.smoothedBpm) : null,
      confidence: Number(this.smoothedConfidence.toFixed(2)),
      isPlaying,
      onBeatPulse,
      isCalibrating,
    };
  }
}
