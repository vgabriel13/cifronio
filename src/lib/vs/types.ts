export type VsAssistanceLevel = 1 | 2 | 3 | 4;

export type VsChannelId = "metronome" | "drums" | "bass" | "pad" | "comping";

export type VsBusType =
  | "percussao_sem_tom"
  | "harmonia_midi"
  | "audio_melodico"
  | "click_guia";

export type VsSubdivision = "quarter" | "eighth" | "triplet";

export type VsCompingInstrument = "piano" | "acoustic_guitar";

export type VsTimeSignature = [4, 4] | [3, 4] | [2, 4] | [6, 8];

export interface VsChannelMix {
  volumeDb: number;
  muted: boolean;
  solo: boolean;
}

export interface SongVsConfig {
  bpm: number;
  timeSignature: VsTimeSignature;
  styleId: string;
  level: VsAssistanceLevel;
  countInBars: 0 | 1 | 2;
  subdivision: VsSubdivision;
  swing: number;
  defaultBeatsPerChord: 2 | 4;
  chordDurationOverrides: Record<number, number>;
  compingInstrument: VsCompingInstrument;
  mixer: Record<VsChannelId, VsChannelMix>;
  seed?: number;
  voiceGuideEnabled?: boolean;
}

/**
 * Partial, persistable preset stored in Supabase (`songs.vs_config`)
 * or locally per-song (`localUserStore.songMemory.vsConfig`).
 */
export interface SongVsPreset {
  bpm?: number;
  timeSignature?: VsTimeSignature;
  styleId?: string;
  level?: VsAssistanceLevel;
  countInBars?: 0 | 1 | 2;
  subdivision?: VsSubdivision;
  swing?: number;
  defaultBeatsPerChord?: 2 | 4;
  chordDurationOverrides?: Record<number, number>;
  compingInstrument?: VsCompingInstrument;
  mixer?: Partial<Record<VsChannelId, Partial<VsChannelMix>>>;
  seed?: number;
  voiceGuideEnabled?: boolean;
}

export type BassDegree =
  | "ROOT"
  | "BASS"
  | "FIFTH_LOW"
  | "FIFTH"
  | "THIRD"
  | "OCTAVE"
  | "APPROACH";

export type CompingVoicingMode = "TRIAD" | "SHELL_AND_TENSIONS" | "STRUM";

export interface DrumStepPattern {
  kick: number[];
  snare: number[];
  rimshot: number[];
  hihat: number[];
  hihatOpen?: number[];
  crash?: number[];
}

export interface BassStepEvent {
  beat: number;
  duration: number;
  degree: BassDegree;
  velocity: number;
}

export interface CompingStepEvent {
  beat: number;
  duration: number;
  voicing: CompingVoicingMode;
  velocity: number;
}

export interface StyleSchema {
  id: string;
  name: string;
  description: string;
  defaultBpm: number;
  defaultTimeSignature: VsTimeSignature;
  defaultSwing: number;
  defaultCompingInstrument: VsCompingInstrument;
  patterns: {
    drums: DrumStepPattern;
    fill: DrumStepPattern;
    bass: BassStepEvent[];
    comping: CompingStepEvent[];
  };
}

export interface VsChordEvent {
  seqIndex: number;
  blockIndex: number;
  chordIndex: number;
  symbol: string;
  startBeat: number;
  durationBeats: number;
  sectionId: string;
  sectionLabel: string;
  energy: number;
}

export interface VsSectionSpan {
  id: string;
  label: string;
  startBeat: number;
  endBeat: number;
  energy: number;
}

export interface VsTimeline {
  events: VsChordEvent[];
  sections: VsSectionSpan[];
  totalBeats: number;
  beatsPerBar: number;
}

export interface VsPlaybackState {
  isPlaying: boolean;
  isCountingIn: boolean;
  countInBeat: number;
  currentBeat: number;
  currentBar: number;
  activeChordIndex: number;
}

export const VS_CHANNEL_IDS: readonly VsChannelId[] = [
  "metronome",
  "drums",
  "bass",
  "pad",
  "comping",
] as const;

export const VS_CHANNEL_LABELS: Record<VsChannelId, string> = {
  metronome: "Click",
  drums: "Bateria",
  bass: "Baixo",
  pad: "Pad",
  comping: "Harmonia",
};
