import type { VsBusType, VsChannelId } from "@/lib/vs/types";

export const CHANNEL_BUS_TYPE: Record<VsChannelId, VsBusType> = {
  metronome: "click_guia",
  drums: "percussao_sem_tom",
  bass: "harmonia_midi",
  pad: "harmonia_midi",
  comping: "harmonia_midi",
};

/**
 * Only melodic/harmonic buses follow key transposition.
 * Percussion, click, and voice guide are strictly locked to 0 semitones.
 */
export function shouldTransposeBus(busType: VsBusType): boolean {
  return busType === "harmonia_midi" || busType === "audio_melodico";
}

export function resolveChannelSemitones(
  channel: VsChannelId,
  requestedSemitones: number
): number {
  const busType = CHANNEL_BUS_TYPE[channel];
  return shouldTransposeBus(busType) ? requestedSemitones : 0;
}
