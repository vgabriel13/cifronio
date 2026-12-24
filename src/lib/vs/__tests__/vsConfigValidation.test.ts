import { describe, expect, it } from "vitest";
import { validateVsConfig } from "@/lib/security/validation";

describe("validateVsConfig", () => {
  it("accepts null to clear a preset", () => {
    expect(validateVsConfig(null)).toEqual({ ok: true, config: null });
  });

  it("accepts a complete valid preset", () => {
    const result = validateVsConfig({
      bpm: 124,
      timeSignature: [4, 4],
      styleId: "bossa_nova",
      level: 4,
      countInBars: 1,
      subdivision: "eighth",
      swing: 0.12,
      defaultBeatsPerChord: 4,
      compingInstrument: "acoustic_guitar",
      chordDurationOverrides: { 0: 2, 3: 8 },
      mixer: {
        drums: { volumeDb: -4, muted: false, solo: false },
        bass: { volumeDb: -1, muted: false, solo: true },
      },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.config?.bpm).toBe(124);
      expect(result.config?.chordDurationOverrides).toEqual({ 0: 2, 3: 8 });
      expect(result.config?.mixer?.bass?.solo).toBe(true);
    }
  });

  it("rejects out-of-range BPM, invalid level, and unknown mixer channels", () => {
    expect(validateVsConfig({ bpm: 300 }).ok).toBe(false);
    expect(validateVsConfig({ bpm: 20 }).ok).toBe(false);
    expect(validateVsConfig({ level: 5 }).ok).toBe(false);
    expect(validateVsConfig({ timeSignature: [7, 8] }).ok).toBe(false);
    expect(validateVsConfig({ mixer: { sax: { volumeDb: 0 } } }).ok).toBe(false);
    expect(validateVsConfig({ chordDurationOverrides: { 0: 32 } }).ok).toBe(false);
  });
});
