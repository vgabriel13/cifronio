import { describe, expect, it } from "vitest";
import {
  computeNextVoicing,
  computeVoicingDistance,
} from "@/lib/vs/voiceLeading";
import { resolveChordNotes } from "@/lib/vs/chordAdapter";

describe("voiceLeading", () => {
  it("keeps notes inside piano/guitar comping range (C3..E5 = MIDI 48..76)", () => {
    const progression = ["Cmaj7", "Fmaj7", "Dm7", "G7", "Cmaj7"];
    let prev: number[] | null = null;

    for (const symbol of progression) {
      const resolved = resolveChordNotes(symbol, 0)!;
      const voicing = computeNextVoicing(
        resolved.pitchClasses,
        "SHELL_AND_TENSIONS",
        prev
      );
      expect(voicing.length).toBeGreaterThanOrEqual(3);
      for (const midi of voicing) {
        expect(midi).toBeGreaterThanOrEqual(48);
        expect(midi).toBeLessThanOrEqual(76);
      }
      prev = voicing;
    }
  });

  it("minimizes semitone movement across ii-V-I-IV progression", () => {
    const progression = ["Cmaj7", "Fmaj7", "Dm7", "G7", "Cmaj7"];
    let prev: number[] | null = null;
    const distances: number[] = [];

    for (const symbol of progression) {
      const resolved = resolveChordNotes(symbol, 0)!;
      const voicing = computeNextVoicing(
        resolved.pitchClasses,
        "SHELL_AND_TENSIONS",
        prev
      );
      if (prev) {
        distances.push(computeVoicingDistance(prev, voicing));
      }
      prev = voicing;
    }

    const avgDistance =
      distances.reduce((sum, d) => sum + d, 0) / distances.length;
    // Smooth voice leading across diatonic 7th chords averages <= 8 total semitones across 4 voices
    expect(avgDistance).toBeLessThanOrEqual(8);
  });
});
