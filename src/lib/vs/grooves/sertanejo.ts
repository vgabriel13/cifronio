import type { GrooveTemplate } from "@/lib/vs/grooves/types";

/**
 * Sertanejo Universitário / Vaneira groove (PPQ = 480, 4/4 = 1920 ticks/bar).
 */
export const SERTANEJO_UNIVERSITARIO_GROOVE: GrooveTemplate = {
  id: "sertanejo_universitario_vaneira",
  label: "Sertanejo Universitário (Vaneira)",
  ppq: 480,
  timeSignature: [4, 4],
  ticksPerBar: 1920,
  roundRobinCount: 4,
  drumsPerc: [
    { piece: "kick_acoustic", gridTick: 0, tickOffset: 0, velocity: 0.96, accent: true },
    { piece: "snare_acoustic", gridTick: 480, tickOffset: 6, velocity: 0.88, accent: true },
    { piece: "kick_acoustic", gridTick: 960, tickOffset: 0, velocity: 0.94 },
    { piece: "kick_acoustic", gridTick: 1200, tickOffset: 8, velocity: 0.8 },
    { piece: "snare_acoustic", gridTick: 1440, tickOffset: 6, velocity: 0.92, accent: true },

    { piece: "hihat_closed", gridTick: 0, tickOffset: 2, velocity: 0.72 },
    { piece: "hihat_closed", gridTick: 240, tickOffset: 8, velocity: 0.48 },
    { piece: "hihat_closed", gridTick: 480, tickOffset: 2, velocity: 0.68 },
    { piece: "hihat_closed", gridTick: 720, tickOffset: 8, velocity: 0.5 },
    { piece: "hihat_closed", gridTick: 960, tickOffset: 2, velocity: 0.72 },
    { piece: "hihat_closed", gridTick: 1200, tickOffset: 8, velocity: 0.5 },
    { piece: "hihat_closed", gridTick: 1440, tickOffset: 2, velocity: 0.68 },
    { piece: "hihat_open", gridTick: 1680, tickOffset: 6, velocity: 0.76 },

    { piece: "crash", gridTick: 0, tickOffset: 0, velocity: 0.6, minEnergy: 0.78 },
  ],
  drumsFill: [
    { piece: "kick_acoustic", gridTick: 0, tickOffset: 0, velocity: 0.95 },
    { piece: "snare_acoustic", gridTick: 480, tickOffset: 4, velocity: 0.88 },
    { piece: "kick_acoustic", gridTick: 960, tickOffset: 0, velocity: 0.92 },
    { piece: "snare_acoustic", gridTick: 1200, tickOffset: 4, velocity: 0.76 },
    { piece: "snare_acoustic", gridTick: 1440, tickOffset: 2, velocity: 0.86 },
    { piece: "snare_acoustic", gridTick: 1560, tickOffset: 2, velocity: 0.82 },
    { piece: "snare_acoustic", gridTick: 1680, tickOffset: 0, velocity: 0.9 },
    { piece: "snare_acoustic", gridTick: 1800, tickOffset: 0, velocity: 0.94 },
  ],
  bass: [
    { gridTick: 0, durationTicks: 420, tickOffset: 2, degree: "ROOT", velocity: 0.95 },
    { gridTick: 480, durationTicks: 420, tickOffset: 4, degree: "FIFTH_LOW", velocity: 0.8 },
    { gridTick: 960, durationTicks: 420, tickOffset: 2, degree: "ROOT", velocity: 0.92 },
    { gridTick: 1440, durationTicks: 210, tickOffset: 4, degree: "FIFTH_LOW", velocity: 0.8 },
    { gridTick: 1680, durationTicks: 210, tickOffset: 8, degree: "APPROACH", velocity: 0.78 },
  ],
  comping: [
    { gridTick: 0, durationTicks: 300, tickOffset: 0, voicing: "STRUM", articulation: "down_full", velocity: 0.84 },
    { gridTick: 360, durationTicks: 120, tickOffset: 10, voicing: "STRUM", articulation: "up_muted", velocity: 0.56 },
    { gridTick: 720, durationTicks: 200, tickOffset: 6, voicing: "STRUM", articulation: "down_accent", velocity: 0.78 },
    { gridTick: 960, durationTicks: 300, tickOffset: 0, voicing: "STRUM", articulation: "down_full", velocity: 0.82 },
    { gridTick: 1440, durationTicks: 300, tickOffset: 6, voicing: "STRUM", articulation: "down_accent", velocity: 0.8 },
  ],
};

/**
 * Sertanejo Balada groove (PPQ = 480, 4/4 = 1920 ticks/bar).
 */
export const SERTANEJO_BALADA_GROOVE: GrooveTemplate = {
  id: "sertanejo_balada_acustica",
  label: "Sertanejo Balada Acústica",
  ppq: 480,
  timeSignature: [4, 4],
  ticksPerBar: 1920,
  roundRobinCount: 4,
  drumsPerc: [
    { piece: "kick_acoustic", gridTick: 0, tickOffset: 0, velocity: 0.94, accent: true },
    { piece: "kick_acoustic", gridTick: 840, tickOffset: 8, velocity: 0.72 },
    { piece: "kick_acoustic", gridTick: 960, tickOffset: 0, velocity: 0.88 },
    { piece: "snare_acoustic", gridTick: 480, tickOffset: 6, velocity: 0.82 },
    { piece: "snare_acoustic", gridTick: 1440, tickOffset: 6, velocity: 0.86 },

    { piece: "hihat_closed", gridTick: 0, tickOffset: 2, velocity: 0.68 },
    { piece: "hihat_closed", gridTick: 240, tickOffset: 8, velocity: 0.44 },
    { piece: "hihat_closed", gridTick: 480, tickOffset: 2, velocity: 0.64 },
    { piece: "hihat_closed", gridTick: 720, tickOffset: 8, velocity: 0.46 },
    { piece: "hihat_closed", gridTick: 960, tickOffset: 2, velocity: 0.68 },
    { piece: "hihat_closed", gridTick: 1200, tickOffset: 8, velocity: 0.46 },
    { piece: "hihat_closed", gridTick: 1440, tickOffset: 2, velocity: 0.64 },
    { piece: "hihat_open", gridTick: 1680, tickOffset: 8, velocity: 0.7 },

    { piece: "crash", gridTick: 0, tickOffset: 0, velocity: 0.52, minEnergy: 0.78 },
  ],
  drumsFill: [
    { piece: "kick_acoustic", gridTick: 0, tickOffset: 0, velocity: 0.92 },
    { piece: "snare_acoustic", gridTick: 480, tickOffset: 6, velocity: 0.84 },
    { piece: "kick_acoustic", gridTick: 960, tickOffset: 0, velocity: 0.88 },
    { piece: "snare_acoustic", gridTick: 1320, tickOffset: 4, velocity: 0.74 },
    { piece: "snare_acoustic", gridTick: 1440, tickOffset: 2, velocity: 0.84 },
    { piece: "snare_acoustic", gridTick: 1680, tickOffset: 2, velocity: 0.88 },
    { piece: "snare_acoustic", gridTick: 1800, tickOffset: 0, velocity: 0.92 },
  ],
  bass: [
    { gridTick: 0, durationTicks: 720, tickOffset: 2, degree: "ROOT", velocity: 0.92 },
    { gridTick: 840, durationTicks: 120, tickOffset: 8, degree: "FIFTH_LOW", velocity: 0.74 },
    { gridTick: 960, durationTicks: 600, tickOffset: 2, degree: "ROOT", velocity: 0.88 },
    { gridTick: 1680, durationTicks: 220, tickOffset: 8, degree: "APPROACH", velocity: 0.72 },
  ],
  comping: [
    { gridTick: 0, durationTicks: 440, tickOffset: 0, voicing: "STRUM", articulation: "down_full", velocity: 0.8 },
    { gridTick: 480, durationTicks: 220, tickOffset: 6, voicing: "STRUM", articulation: "up_muted", velocity: 0.52 },
    { gridTick: 720, durationTicks: 220, tickOffset: 6, voicing: "STRUM", articulation: "down_accent", velocity: 0.7 },
    { gridTick: 1200, durationTicks: 220, tickOffset: 6, voicing: "STRUM", articulation: "up_muted", velocity: 0.54 },
    { gridTick: 1440, durationTicks: 420, tickOffset: 4, voicing: "STRUM", articulation: "down_full", velocity: 0.76 },
  ],
};

/**
 * Guarânia / Modão Sertanejo groove (PPQ = 480, 3/4 = 1440 ticks/bar).
 */
export const SERTANEJO_GUARANIA_GROOVE: GrooveTemplate = {
  id: "guarania_modao_3_4",
  label: "Guarânia / Modão (3/4)",
  ppq: 480,
  timeSignature: [3, 4],
  ticksPerBar: 1440,
  roundRobinCount: 4,
  drumsPerc: [
    { piece: "kick_acoustic", gridTick: 0, tickOffset: 0, velocity: 0.94, accent: true },
    { piece: "rimshot", gridTick: 480, tickOffset: 8, velocity: 0.76 },
    { piece: "rimshot", gridTick: 960, tickOffset: 8, velocity: 0.8 },
    { piece: "hihat_closed", gridTick: 0, tickOffset: 2, velocity: 0.62 },
    { piece: "hihat_closed", gridTick: 240, tickOffset: 10, velocity: 0.42 },
    { piece: "hihat_closed", gridTick: 480, tickOffset: 2, velocity: 0.6 },
    { piece: "hihat_closed", gridTick: 720, tickOffset: 10, velocity: 0.42 },
    { piece: "hihat_closed", gridTick: 960, tickOffset: 2, velocity: 0.6 },
    { piece: "hihat_open", gridTick: 1200, tickOffset: 10, velocity: 0.64 },
  ],
  drumsFill: [
    { piece: "kick_acoustic", gridTick: 0, tickOffset: 0, velocity: 0.92 },
    { piece: "snare_acoustic", gridTick: 480, tickOffset: 6, velocity: 0.8 },
    { piece: "snare_acoustic", gridTick: 960, tickOffset: 4, velocity: 0.86 },
    { piece: "snare_acoustic", gridTick: 1200, tickOffset: 2, velocity: 0.88 },
    { piece: "snare_acoustic", gridTick: 1320, tickOffset: 0, velocity: 0.92 },
  ],
  bass: [
    { gridTick: 0, durationTicks: 440, tickOffset: 2, degree: "ROOT", velocity: 0.94 },
    { gridTick: 480, durationTicks: 440, tickOffset: 6, degree: "FIFTH_LOW", velocity: 0.76 },
    { gridTick: 960, durationTicks: 440, tickOffset: 6, degree: "THIRD", velocity: 0.76 },
  ],
  comping: [
    { gridTick: 0, durationTicks: 400, tickOffset: 0, voicing: "STRUM", articulation: "down_full", velocity: 0.78 },
    { gridTick: 480, durationTicks: 300, tickOffset: 6, voicing: "STRUM", articulation: "up_muted", velocity: 0.56 },
    { gridTick: 960, durationTicks: 300, tickOffset: 6, voicing: "STRUM", articulation: "down_accent", velocity: 0.68 },
  ],
};
