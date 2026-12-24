import { describe, expect, it } from "vitest";
import { TemporalCore } from "@/lib/vs/core/temporalCore";

describe("TemporalCore (PPQ=480 sample-accurate timeline)", () => {
  it("converts (bar, beat, tick) <-> sampleIndex accurately with zero drift over 500 bars", () => {
    const core = new TemporalCore(
      [{ tick: 0, bpm: 120, timeSignature: [4, 4] }],
      480,
      48000
    );

    const tick500 = core.bbtToTick(501, 1, 0);
    expect(tick500).toBe(500 * 4 * 480);

    // At 120 BPM, 1 beat = 0.5s = 24000 samples -> 500 bars = 2000 beats = 1000s = 48,000,000 samples
    const sample500 = core.tickToSample(tick500);
    expect(sample500).toBe(48_000_000);

    const roundtrip = core.sampleToBbt(sample500);
    expect(roundtrip).toEqual({
      tick: tick500,
      bar: 501,
      beat: 1,
      tickInBeat: 0,
    });
  });

  it("handles BPM and meter changes (4/4 -> 6/8 -> 2/4)", () => {
    // 4 bars of 4/4 at 120 BPM (tick 0..7680, 0..8s)
    // then 4 bars of 6/8 at 120 BPM (ticksPerBeat=240, ticksPerBar=1440 -> tick 7680..13440)
    // then 2/4 at 90 BPM starting at tick 13440
    const core = new TemporalCore(
      [
        { tick: 0, bpm: 120, timeSignature: [4, 4] },
        { tick: 7680, bpm: 120, timeSignature: [6, 8] },
        { tick: 13440, bpm: 90, timeSignature: [2, 4] },
      ],
      480,
      48000
    );

    expect(core.segments[1].startBar).toBe(5);
    expect(core.segments[1].ticksPerBar).toBe(1440);
    expect(core.segments[1].startSample).toBe(8 * 48000);

    expect(core.segments[2].startBar).toBe(9);
    expect(core.segments[2].ticksPerBar).toBe(960);

    const sampleBar9 = core.tickToSample(core.bbtToTick(9, 1, 0));
    const bbt9 = core.sampleToBbt(sampleBar9);
    expect(bbt9.bar).toBe(9);
    expect(bbt9.beat).toBe(1);
    expect(bbt9.tickInBeat).toBe(0);
  });

  it("converts groove microtiming tick offsets to exact seconds", () => {
    const core = new TemporalCore(
      [{ tick: 0, bpm: 120, timeSignature: [4, 4] }],
      480,
      48000
    );
    // At 120 BPM, 1 beat (480 ticks) = 500ms -> 24 ticks = 25ms = 0.025s
    expect(core.tickOffsetToSeconds(24, 0)).toBeCloseTo(0.025, 6);
  });

  it("rejects tempo maps not starting at tick 0", () => {
    expect(
      () => new TemporalCore([{ tick: 480, bpm: 120, timeSignature: [4, 4] }])
    ).toThrow();
  });
});
