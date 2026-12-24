import type { GrooveTemplate } from "@/lib/vs/grooves/types";

/**
 * Authentic Forró Pé-de-Serra / Xote groove template (PPQ = 480, 4/4 = 1920 ticks/bar).
 * Features separated zabumba pele (low head) & bacalhau (high stick slap),
 * opened/muted triangle pulse with laid-back Brazilian swing microtiming,
 * grounded bass, and staccato off-beat accordion/guitar comping.
 *
 * NOTE: The metronome click NEVER applies `tickOffset` — it stays locked at 0 ticks.
 */
export const FORRO_XOTE_GROOVE: GrooveTemplate = {
  id: "forro_xote_pe_de_serra",
  label: "Forró Pé-de-Serra / Xote",
  ppq: 480,
  timeSignature: [4, 4],
  ticksPerBar: 1920,
  roundRobinCount: 4,
  drumsPerc: [
    // Zabumba (pele grave + bacalhau sincopado)
    { piece: "zabumba_pele", gridTick: 0, tickOffset: 0, velocity: 0.96, accent: true },
    { piece: "zabumba_bacalhau", gridTick: 360, tickOffset: 14, velocity: 0.66 },
    { piece: "zabumba_pele", gridTick: 720, tickOffset: 10, velocity: 0.85 },
    { piece: "zabumba_bacalhau", gridTick: 960, tickOffset: 8, velocity: 0.78, accent: true },
    { piece: "zabumba_pele", gridTick: 1440, tickOffset: 6, velocity: 0.88 },
    { piece: "zabumba_bacalhau", gridTick: 1800, tickOffset: 16, velocity: 0.68 },

    // Triângulo (abafado nos tempos + aberto no contratempo)
    { piece: "triangulo_abafado", gridTick: 0, tickOffset: 4, velocity: 0.54 },
    { piece: "triangulo_abafado", gridTick: 240, tickOffset: 18, velocity: 0.44 },
    { piece: "triangulo_aberto", gridTick: 480, tickOffset: 6, velocity: 0.86, accent: true },
    { piece: "triangulo_abafado", gridTick: 720, tickOffset: 20, velocity: 0.48 },
    { piece: "triangulo_abafado", gridTick: 960, tickOffset: 4, velocity: 0.58 },
    { piece: "triangulo_abafado", gridTick: 1200, tickOffset: 18, velocity: 0.44 },
    { piece: "triangulo_aberto", gridTick: 1440, tickOffset: 6, velocity: 0.88, accent: true },
    { piece: "triangulo_abafado", gridTick: 1680, tickOffset: 20, velocity: 0.5 },

    // Crash apenas em seções de alta energia (Refrão / Solo)
    { piece: "crash", gridTick: 0, tickOffset: 0, velocity: 0.55, minEnergy: 0.78 },
  ],
  drumsFill: [
    { piece: "zabumba_pele", gridTick: 0, tickOffset: 0, velocity: 0.96, accent: true },
    { piece: "triangulo_aberto", gridTick: 480, tickOffset: 6, velocity: 0.84 },
    { piece: "zabumba_pele", gridTick: 960, tickOffset: 4, velocity: 0.9 },
    { piece: "zabumba_bacalhau", gridTick: 1200, tickOffset: 10, velocity: 0.74 },
    { piece: "zabumba_bacalhau", gridTick: 1440, tickOffset: 8, velocity: 0.84 },
    { piece: "zabumba_pele", gridTick: 1560, tickOffset: 6, velocity: 0.9 },
    { piece: "zabumba_bacalhau", gridTick: 1680, tickOffset: 4, velocity: 0.88 },
    { piece: "zabumba_pele", gridTick: 1800, tickOffset: 2, velocity: 0.94 },
    { piece: "triangulo_aberto", gridTick: 1800, tickOffset: 6, velocity: 0.9 },
  ],
  bass: [
    { gridTick: 0, durationTicks: 660, tickOffset: 4, degree: "ROOT", velocity: 0.94 },
    { gridTick: 720, durationTicks: 210, tickOffset: 10, degree: "FIFTH_LOW", velocity: 0.78 },
    { gridTick: 960, durationTicks: 660, tickOffset: 4, degree: "ROOT", velocity: 0.92 },
    { gridTick: 1680, durationTicks: 210, tickOffset: 12, degree: "APPROACH", velocity: 0.76 },
  ],
  comping: [
    { gridTick: 480, durationTicks: 220, tickOffset: 8, voicing: "TRIAD", articulation: "staccato", velocity: 0.8 },
    { gridTick: 1440, durationTicks: 220, tickOffset: 8, voicing: "TRIAD", articulation: "staccato", velocity: 0.82 },
  ],
};
