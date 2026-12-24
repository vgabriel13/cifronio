import { describe, expect, it } from "vitest";
import { createSeededRng, deriveSongSeed } from "@/lib/vs/core/prng";
import {
  CHANNEL_BUS_TYPE,
  resolveChannelSemitones,
  shouldTransposeBus,
} from "@/lib/vs/core/busPolicy";
import {
  buildArrangementGraph,
  buildVoiceGuideCues,
} from "@/lib/vs/core/arrangementGraph";
import {
  GROOVE_TEMPLATES,
  getGrooveTemplateForStyle,
} from "@/lib/vs/grooves";
import { validateVsConfig } from "@/lib/security/validation";
import type { VsTimeline } from "@/lib/vs/types";

describe("Phase A & B — PRNG, BusPolicy, ArrangementGraph & Brazilian Grooves", () => {
  it("produces strictly deterministic sequences for the same song seed", () => {
    const seedA = deriveSongSeed("song-123");
    const seedB = deriveSongSeed("song-123");
    const seedC = deriveSongSeed("song-456");

    expect(seedA).toBe(seedB);
    expect(seedA).not.toBe(seedC);

    const rng1 = createSeededRng(seedA);
    const rng2 = createSeededRng(seedB);
    const seq1 = Array.from({ length: 8 }, () => rng1());
    const seq2 = Array.from({ length: 8 }, () => rng2());
    expect(seq1).toEqual(seq2);
  });

  it("locks percussion, click, and guide buses against key transposition", () => {
    expect(CHANNEL_BUS_TYPE.metronome).toBe("click_guia");
    expect(CHANNEL_BUS_TYPE.drums).toBe("percussao_sem_tom");
    expect(shouldTransposeBus("click_guia")).toBe(false);
    expect(shouldTransposeBus("percussao_sem_tom")).toBe(false);
    expect(shouldTransposeBus("harmonia_midi")).toBe(true);
    expect(shouldTransposeBus("audio_melodico")).toBe(true);

    expect(resolveChannelSemitones("metronome", 5)).toBe(0);
    expect(resolveChannelSemitones("drums", 5)).toBe(0);
    expect(resolveChannelSemitones("bass", 5)).toBe(5);
    expect(resolveChannelSemitones("pad", -2)).toBe(-2);
    expect(resolveChannelSemitones("comping", 3)).toBe(3);
  });

  it("builds arrangement graph and voice guide cues 1 bar before transitions", () => {
    const timeline: VsTimeline = {
      events: [],
      beatsPerBar: 4,
      totalBeats: 32,
      sections: [
        { id: "sec_1", label: "Intro", startBeat: 0, endBeat: 8, energy: 0.45 },
        { id: "sec_2", label: "Verso", startBeat: 8, endBeat: 16, energy: 0.5 },
        { id: "sec_3", label: "Refrão", startBeat: 16, endBeat: 24, energy: 0.92 },
        { id: "sec_4", label: "Final", startBeat: 24, endBeat: 32, energy: 0.45 },
      ],
    };

    const nodes = buildArrangementGraph(timeline, 480);
    expect(nodes[2]).toMatchObject({
      id: "sec_3",
      type: "refrao",
      loopable: true,
      exitQuantize: "bar",
      nextSectionId: "sec_4",
    });

    const cues = buildVoiceGuideCues(nodes, 1920, 1);
    const chorusCue = cues.find((c) => c.targetSectionId === "sec_3");
    expect(chorusCue).toBeDefined();
    expect(chorusCue!.triggerTick).toBe(16 * 480 - 1920);
    expect(chorusCue!.text).toBe("Refrão em 1, 2, 3, 4");
  });

  it("defines valid PPQ=480 groove templates for Forró and Sertanejo", () => {
    const forro = getGrooveTemplateForStyle("forro_xote");
    expect(forro).not.toBeNull();
    expect(forro!.drumsPerc.some((d) => d.piece === "zabumba_pele")).toBe(true);
    expect(forro!.drumsPerc.some((d) => d.piece === "zabumba_bacalhau")).toBe(true);
    expect(forro!.drumsPerc.some((d) => d.piece === "triangulo_aberto")).toBe(true);
    expect(forro!.drumsPerc.some((d) => d.piece === "triangulo_abafado")).toBe(true);

    const guarania = getGrooveTemplateForStyle("guarania_modao");
    expect(guarania?.timeSignature).toEqual([3, 4]);
    expect(guarania?.ticksPerBar).toBe(1440);

    for (const template of Object.values(GROOVE_TEMPLATES)) {
      expect(template.ppq).toBe(480);
      for (const ev of template.drumsPerc) {
        expect(ev.gridTick).toBeGreaterThanOrEqual(0);
        expect(ev.gridTick).toBeLessThan(template.ticksPerBar);
        expect(ev.velocity).toBeGreaterThan(0);
        expect(ev.velocity).toBeLessThanOrEqual(1);
      }
    }
  });

  it("validates seed and voiceGuideEnabled in validateVsConfig", () => {
    expect(validateVsConfig({ seed: 19840721, voiceGuideEnabled: true }).ok).toBe(true);
    expect(validateVsConfig({ seed: -1 }).ok).toBe(false);
    expect(validateVsConfig({ voiceGuideEnabled: "yes" }).ok).toBe(false);
  });
});
