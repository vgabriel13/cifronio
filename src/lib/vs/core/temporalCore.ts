export interface TempoChange {
  /** Absolute integer tick (>= 0), sorted ascending. */
  tick: number;
  /** Beats per minute (> 0). */
  bpm: number;
  /** [numerator, denominator], e.g. [4, 4], [6, 8], [2, 4], [3, 4]. */
  timeSignature: [number, number];
}

export interface CompiledTempoSegment extends TempoChange {
  /** Exact accumulated sample index at the start of this segment. */
  startSample: number;
  /** 1-based bar number at the start of this segment. */
  startBar: number;
  /** Ticks per beat adjusted to denominator (e.g. 480 in x/4, 240 in x/8). */
  ticksPerBeat: number;
  /** Total ticks per bar (`ticksPerBeat * numerator`). */
  ticksPerBar: number;
  /** Exact samples per tick (`(60 * sampleRate) / (bpm * ppq)`). */
  samplesPerTick: number;
}

export interface BbtPosition {
  tick: number;
  bar: number;
  beat: number;
  tickInBeat: number;
}

export const DEFAULT_PPQ = 480;
export const DEFAULT_SAMPLE_RATE = 48000;

/**
 * Sample-accurate integer-tick timeline engine supporting tempo changes,
 * meter changes (4/4, 3/4, 2/4, 6/8), and zero accumulated floating-point drift.
 */
export class TemporalCore {
  public readonly ppq: number;
  public readonly sampleRate: number;
  public readonly segments: CompiledTempoSegment[];

  constructor(
    tempoMap: TempoChange[],
    ppq = DEFAULT_PPQ,
    sampleRate = DEFAULT_SAMPLE_RATE
  ) {
    if (!Number.isInteger(ppq) || ppq <= 0) {
      throw new Error("PPQ deve ser um inteiro positivo.");
    }
    if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
      throw new Error("sampleRate deve ser positivo.");
    }

    const sorted = [...tempoMap].sort((a, b) => a.tick - b.tick);
    if (sorted.length === 0 || sorted[0].tick !== 0) {
      throw new Error("TempoMap deve iniciar no tick 0.");
    }

    this.ppq = ppq;
    this.sampleRate = sampleRate;
    this.segments = [];

    let accSamples = 0;
    let accBar = 1;

    for (let i = 0; i < sorted.length; i++) {
      const cur = sorted[i];
      if (!Number.isFinite(cur.bpm) || cur.bpm <= 0) {
        throw new Error(`BPM inválido no tick ${cur.tick}: ${cur.bpm}`);
      }
      const [num, den] = cur.timeSignature;
      const ticksPerBeat = Math.round((ppq * 4) / den);
      const ticksPerBar = ticksPerBeat * num;
      // Note: bpm always refers to quarter-notes per minute (standard MIDI convention)
      const samplesPerTick = (60 * sampleRate) / (cur.bpm * ppq);

      if (i > 0) {
        const prev = this.segments[i - 1];
        const deltaTicks = cur.tick - prev.tick;
        accSamples += deltaTicks * prev.samplesPerTick;
        accBar += deltaTicks / prev.ticksPerBar;
      }

      this.segments.push({
        tick: Math.round(cur.tick),
        bpm: cur.bpm,
        timeSignature: [num, den],
        startSample: Math.round(accSamples),
        startBar: Math.floor(accBar + 1e-9),
        ticksPerBeat,
        ticksPerBar,
        samplesPerTick,
      });
    }
  }

  public getSegmentAtTick(tick: number): CompiledTempoSegment {
    const safeTick = Math.max(0, Math.round(tick));
    let seg = this.segments[0];
    for (let i = this.segments.length - 1; i >= 0; i--) {
      if (this.segments[i].tick <= safeTick) {
        seg = this.segments[i];
        break;
      }
    }
    return seg;
  }

  /** Converts (bar 1-based, beat 1-based, integer tickOffset) -> absolute integer tick. */
  public bbtToTick(bar: number, beat: number, tickOffset = 0): number {
    let seg = this.segments[0];
    for (let i = this.segments.length - 1; i >= 0; i--) {
      if (this.segments[i].startBar <= bar) {
        seg = this.segments[i];
        break;
      }
    }
    const barDelta = Math.max(0, bar - seg.startBar);
    const beatDelta = Math.max(0, beat - 1);
    return (
      seg.tick +
      barDelta * seg.ticksPerBar +
      beatDelta * seg.ticksPerBeat +
      Math.round(tickOffset)
    );
  }

  /** Converts absolute integer tick -> exact absolute sample index. */
  public tickToSample(tick: number): number {
    const safeTick = Math.max(0, Math.round(tick));
    const seg = this.getSegmentAtTick(safeTick);
    return Math.round(seg.startSample + (safeTick - seg.tick) * seg.samplesPerTick);
  }

  /** Converts absolute sample index -> (tick, bar 1-based, beat 1-based, tickInBeat). */
  public sampleToBbt(sampleIndex: number): BbtPosition {
    const safeSample = Math.max(0, Math.round(sampleIndex));
    let seg = this.segments[0];
    for (let i = this.segments.length - 1; i >= 0; i--) {
      if (this.segments[i].startSample <= safeSample) {
        seg = this.segments[i];
        break;
      }
    }
    const deltaTicks = Math.round(
      (safeSample - seg.startSample) / seg.samplesPerTick
    );
    const tick = seg.tick + deltaTicks;
    const barOffset = Math.floor(deltaTicks / seg.ticksPerBar);
    const remInBar = deltaTicks % seg.ticksPerBar;
    const beatOffset = Math.floor(remInBar / seg.ticksPerBeat);
    const tickInBeat = remInBar % seg.ticksPerBeat;

    return {
      tick,
      bar: seg.startBar + barOffset,
      beat: beatOffset + 1,
      tickInBeat,
    };
  }

  /** Converts absolute integer tick -> exact time in seconds. */
  public tickToSeconds(tick: number): number {
    return this.tickToSample(tick) / this.sampleRate;
  }

  /** Converts a tick offset (microtiming) -> seconds at the given tick's BPM. */
  public tickOffsetToSeconds(tickOffset: number, atTick = 0): number {
    const seg = this.getSegmentAtTick(atTick);
    return (tickOffset * seg.samplesPerTick) / this.sampleRate;
  }

  /** Converts time in seconds -> nearest absolute integer tick. */
  public secondsToTick(seconds: number): number {
    const sample = Math.max(0, Math.round(seconds * this.sampleRate));
    return this.sampleToBbt(sample).tick;
  }
}
