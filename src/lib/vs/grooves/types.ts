import type { BassDegree, CompingVoicingMode, VsTimeSignature } from "@/lib/vs/types";

export type DrumPieceId =
  | "zabumba_pele"
  | "zabumba_bacalhau"
  | "triangulo_aberto"
  | "triangulo_abafado"
  | "kick_acoustic"
  | "snare_acoustic"
  | "rimshot"
  | "hihat_closed"
  | "hihat_open"
  | "crash";

export type CompingArticulation =
  | "staccato"
  | "down_full"
  | "up_muted"
  | "down_accent"
  | "sustain";

export interface GrooveDrumEvent {
  piece: DrumPieceId;
  /** Straight grid position in integer ticks within 1 bar (e.g. 0..1919 for 4/4 at PPQ=480). */
  gridTick: number;
  /** Microtiming offset in ticks (can be positive = laid-back, or negative = pushed). */
  tickOffset: number;
  /** Normalized base velocity (0..1). */
  velocity: number;
  accent?: boolean;
  /** Optional: trigger only when section energy >= minEnergy (e.g. crash on chorus). */
  minEnergy?: number;
}

export interface GrooveBassEvent {
  gridTick: number;
  durationTicks: number;
  tickOffset: number;
  degree: BassDegree;
  velocity: number;
}

export interface GrooveCompingEvent {
  gridTick: number;
  durationTicks: number;
  tickOffset: number;
  voicing: CompingVoicingMode;
  articulation: CompingArticulation;
  velocity: number;
}

export interface GrooveTemplate {
  id: string;
  label: string;
  ppq: 480;
  timeSignature: VsTimeSignature;
  ticksPerBar: number;
  roundRobinCount: number;
  drumsPerc: GrooveDrumEvent[];
  drumsFill: GrooveDrumEvent[];
  bass: GrooveBassEvent[];
  comping: GrooveCompingEvent[];
}
