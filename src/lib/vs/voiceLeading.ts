import type { CompingVoicingMode } from "@/lib/vs/types";

const MIN_MIDI = 48; // C3
const MAX_MIDI = 76; // E5
const DEFAULT_CENTER_MIDI = 60; // C4

function selectTargetPitchClasses(
  pitchClasses: number[],
  mode: CompingVoicingMode
): number[] {
  const unique = Array.from(new Set(pitchClasses.map((pc) => ((pc % 12) + 12) % 12)));
  if (unique.length === 0) return [];

  if (mode === "SHELL_AND_TENSIONS" && unique.length >= 4) {
    // Keep up to 4 richest notes (root, 3rd, 7th, extension/5th)
    return [unique[0], unique[1], unique[3], unique[2]].slice(0, 4);
  }

  // TRIAD or STRUM: up to 4 notes prioritizing root, 3rd, 5th, 7th
  return unique.slice(0, 4);
}

/**
 * Generates candidate close-position MIDI voicings within [MIN_MIDI, MAX_MIDI]
 * for a given set of pitch classes (including rotations/inversions).
 */
function generateCandidateVoicings(targetPcs: number[]): number[][] {
  if (targetPcs.length === 0) return [];
  const candidates: number[][] = [];
  const seen = new Set<string>();

  for (let rotation = 0; rotation < targetPcs.length; rotation++) {
    const ordered = [
      ...targetPcs.slice(rotation),
      ...targetPcs.slice(0, rotation),
    ];

    for (let baseOctave = 3; baseOctave <= 5; baseOctave++) {
      const notes: number[] = [];
      let cursor = baseOctave * 12 + ordered[0];
      notes.push(cursor);

      for (let i = 1; i < ordered.length; i++) {
        let next = cursor + (((ordered[i] - (cursor % 12)) + 12) % 12);
        if (next === cursor) next += 12;
        notes.push(next);
        cursor = next;
      }

      if (notes[0] >= MIN_MIDI && notes[notes.length - 1] <= MAX_MIDI) {
        const key = notes.join(",");
        if (!seen.has(key)) {
          seen.add(key);
          candidates.push(notes);
        }
      }
    }
  }

  // Fallback if chord spread exceeded strict bounds: clamp softly around C4
  if (candidates.length === 0) {
    const fallback = targetPcs.map((pc, idx) => {
      const base = 48 + pc + (idx > 1 ? 12 : 0);
      return Math.max(MIN_MIDI, Math.min(MAX_MIDI, base));
    });
    candidates.push(fallback.sort((a, b) => a - b));
  }

  return candidates;
}

/**
 * Measures the total voice-leading movement cost between two voicings
 * (sum of absolute semitone distances from each note to its nearest neighbor).
 */
export function computeVoicingDistance(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  let total = 0;
  for (const noteB of b) {
    let best = Infinity;
    for (const noteA of a) {
      const diff = Math.abs(noteB - noteA);
      if (diff < best) best = diff;
    }
    total += best;
  }
  return total;
}

/**
 * Computes the next voicing with smooth voice leading (minimal semitone jump
 * from `prevVoicing`) while keeping notes inside C3..E5 (MIDI 48..76).
 */
export function computeNextVoicing(
  pitchClasses: number[],
  voicingMode: CompingVoicingMode,
  prevVoicing: number[] | null
): number[] {
  const targetPcs = selectTargetPitchClasses(pitchClasses, voicingMode);
  const candidates = generateCandidateVoicings(targetPcs);
  if (candidates.length === 0) return [];

  let bestVoicing = candidates[0];
  let bestScore = Infinity;

  for (const candidate of candidates) {
    let score: number;
    if (prevVoicing && prevVoicing.length > 0) {
      const avg =
        candidate.reduce((sum, n) => sum + n, 0) / candidate.length;
      const centerBias = Math.abs(avg - DEFAULT_CENTER_MIDI) * 0.08;
      score = computeVoicingDistance(prevVoicing, candidate) + centerBias;
    } else {
      const avg =
        candidate.reduce((sum, n) => sum + n, 0) / candidate.length;
      score = Math.abs(avg - DEFAULT_CENTER_MIDI);
    }

    if (score < bestScore) {
      bestScore = score;
      bestVoicing = candidate;
    }
  }

  return bestVoicing;
}
