import type {
  SongVsConfig,
  SongVsPreset,
  StyleSchema,
  VsChannelId,
  VsChannelMix,
} from "@/lib/vs/types";
import { normalizeGenre } from "@/lib/music/genres";

export const DEFAULT_MIXER: Record<VsChannelId, VsChannelMix> = {
  metronome: { volumeDb: -10, muted: false, solo: false },
  drums: { volumeDb: -3, muted: false, solo: false },
  bass: { volumeDb: -2, muted: false, solo: false },
  pad: { volumeDb: -12, muted: false, solo: false },
  comping: { volumeDb: -7, muted: false, solo: false },
};

export const VS_STYLES: StyleSchema[] = [
  {
    id: "pop_rock",
    name: "Pop / Rock",
    description: "Groove reto de 4/4 com chimbal constante e caixa no 2 e 4.",
    defaultBpm: 118,
    defaultTimeSignature: [4, 4],
    defaultSwing: 0,
    defaultCompingInstrument: "piano",
    patterns: {
      drums: {
        kick: [0, 2, 2.5],
        snare: [1, 3],
        rimshot: [],
        hihat: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5],
        hihatOpen: [3.5],
        crash: [0],
      },
      fill: {
        kick: [0, 2],
        snare: [1, 2.5, 3, 3.25, 3.5, 3.75],
        rimshot: [],
        hihat: [0, 0.5, 1, 1.5],
        crash: [0],
      },
      bass: [
        { beat: 0, duration: 1.4, degree: "ROOT", velocity: 0.92 },
        { beat: 1.5, duration: 0.5, degree: "ROOT", velocity: 0.72 },
        { beat: 2, duration: 0.9, degree: "FIFTH_LOW", velocity: 0.85 },
        { beat: 3, duration: 0.7, degree: "ROOT", velocity: 0.8 },
        { beat: 3.75, duration: 0.25, degree: "APPROACH", velocity: 0.65 },
      ],
      comping: [
        { beat: 0, duration: 1.5, voicing: "TRIAD", velocity: 0.72 },
        { beat: 1.5, duration: 1.0, voicing: "TRIAD", velocity: 0.58 },
        { beat: 2.5, duration: 1.0, voicing: "TRIAD", velocity: 0.65 },
        { beat: 3.5, duration: 0.5, voicing: "TRIAD", velocity: 0.52 },
      ],
    },
  },
  {
    id: "bossa_nova",
    name: "Bossa Nova",
    description: "Clavado sincopado com aro suave, baixo em tônica/quinta e acordes com tensões.",
    defaultBpm: 124,
    defaultTimeSignature: [4, 4],
    defaultSwing: 0,
    defaultCompingInstrument: "acoustic_guitar",
    patterns: {
      drums: {
        kick: [0, 1.5, 2, 3.5],
        snare: [],
        rimshot: [0, 1.5, 3],
        hihat: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5],
      },
      fill: {
        kick: [0, 1.5, 2],
        snare: [3.25, 3.75],
        rimshot: [0, 1.5, 2.5, 3],
        hihat: [0, 0.5, 1, 1.5, 2, 2.5],
      },
      bass: [
        { beat: 0, duration: 1.4, degree: "ROOT", velocity: 0.88 },
        { beat: 1.5, duration: 0.45, degree: "FIFTH_LOW", velocity: 0.7 },
        { beat: 2, duration: 1.4, degree: "ROOT", velocity: 0.84 },
        { beat: 3.5, duration: 0.45, degree: "APPROACH", velocity: 0.66 },
      ],
      comping: [
        { beat: 0, duration: 1.0, voicing: "SHELL_AND_TENSIONS", velocity: 0.62 },
        { beat: 1.5, duration: 0.9, voicing: "SHELL_AND_TENSIONS", velocity: 0.54 },
        { beat: 3, duration: 0.9, voicing: "SHELL_AND_TENSIONS", velocity: 0.58 },
      ],
    },
  },
  {
    id: "samba_pagode",
    name: "Samba / Pagode",
    description: "Surdo pulsando no tempo forte com síncope brasileira de aro e harmonia balançada.",
    defaultBpm: 98,
    defaultTimeSignature: [4, 4],
    defaultSwing: 0.08,
    defaultCompingInstrument: "acoustic_guitar",
    patterns: {
      drums: {
        kick: [0, 1, 2, 3, 3.5],
        snare: [0.75, 2.75],
        rimshot: [0.5, 1.5, 2.25, 3, 3.75],
        hihat: [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 3.75],
      },
      fill: {
        kick: [0, 1, 2],
        snare: [2.5, 2.75, 3, 3.25, 3.5, 3.75],
        rimshot: [0.5, 1.5],
        hihat: [0, 0.5, 1, 1.5],
        crash: [0],
      },
      bass: [
        { beat: 0, duration: 0.75, degree: "ROOT", velocity: 0.9 },
        { beat: 0.75, duration: 0.75, degree: "FIFTH_LOW", velocity: 0.74 },
        { beat: 1.5, duration: 0.5, degree: "THIRD", velocity: 0.72 },
        { beat: 2, duration: 1.0, degree: "ROOT", velocity: 0.88 },
        { beat: 3, duration: 0.5, degree: "FIFTH_LOW", velocity: 0.7 },
        { beat: 3.5, duration: 0.5, degree: "APPROACH", velocity: 0.76 },
      ],
      comping: [
        { beat: 0, duration: 0.65, voicing: "STRUM", velocity: 0.65 },
        { beat: 0.75, duration: 0.5, voicing: "STRUM", velocity: 0.55 },
        { beat: 1.5, duration: 0.6, voicing: "STRUM", velocity: 0.62 },
        { beat: 2.5, duration: 0.5, voicing: "STRUM", velocity: 0.58 },
        { beat: 3.25, duration: 0.6, voicing: "STRUM", velocity: 0.6 },
      ],
    },
  },
  {
    id: "sertanejo_balada",
    name: "Sertanejo / Balada",
    description: "Condução quente e cadenciada com baixo marcante e violão/piano cheio.",
    defaultBpm: 96,
    defaultTimeSignature: [4, 4],
    defaultSwing: 0,
    defaultCompingInstrument: "acoustic_guitar",
    patterns: {
      drums: {
        kick: [0, 1.75, 2],
        snare: [1, 3],
        rimshot: [],
        hihat: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5],
        hihatOpen: [3.5],
      },
      fill: {
        kick: [0, 2],
        snare: [1, 2.75, 3, 3.5, 3.75],
        rimshot: [],
        hihat: [0, 0.5, 1, 1.5],
        crash: [0],
      },
      bass: [
        { beat: 0, duration: 1.5, degree: "ROOT", velocity: 0.92 },
        { beat: 1.75, duration: 0.25, degree: "FIFTH_LOW", velocity: 0.72 },
        { beat: 2, duration: 1.25, degree: "ROOT", velocity: 0.86 },
        { beat: 3.5, duration: 0.5, degree: "APPROACH", velocity: 0.7 },
      ],
      comping: [
        { beat: 0, duration: 1.0, voicing: "STRUM", velocity: 0.72 },
        { beat: 1, duration: 0.5, voicing: "STRUM", velocity: 0.56 },
        { beat: 1.5, duration: 0.5, voicing: "STRUM", velocity: 0.64 },
        { beat: 2.5, duration: 0.5, voicing: "STRUM", velocity: 0.58 },
        { beat: 3, duration: 0.9, voicing: "STRUM", velocity: 0.66 },
      ],
    },
  },
  {
    id: "reggae",
    name: "Reggae",
    description: "One-drop com bumbo/aro no tempo 3 e acordes curtos no contratempo (skank).",
    defaultBpm: 82,
    defaultTimeSignature: [4, 4],
    defaultSwing: 0.14,
    defaultCompingInstrument: "acoustic_guitar",
    patterns: {
      drums: {
        kick: [2],
        snare: [],
        rimshot: [2],
        hihat: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5],
        hihatOpen: [1.5],
      },
      fill: {
        kick: [2],
        snare: [3, 3.25, 3.5, 3.75],
        rimshot: [2],
        hihat: [0, 0.5, 1, 1.5, 2, 2.5],
      },
      bass: [
        { beat: 0, duration: 1.0, degree: "ROOT", velocity: 0.92 },
        { beat: 1.5, duration: 0.45, degree: "FIFTH_LOW", velocity: 0.8 },
        { beat: 2, duration: 0.9, degree: "ROOT", velocity: 0.88 },
        { beat: 3, duration: 0.45, degree: "THIRD", velocity: 0.72 },
        { beat: 3.5, duration: 0.45, degree: "OCTAVE", velocity: 0.76 },
      ],
      comping: [
        { beat: 0.5, duration: 0.3, voicing: "TRIAD", velocity: 0.7 },
        { beat: 1.5, duration: 0.3, voicing: "TRIAD", velocity: 0.74 },
        { beat: 2.5, duration: 0.3, voicing: "TRIAD", velocity: 0.68 },
        { beat: 3.5, duration: 0.3, voicing: "TRIAD", velocity: 0.72 },
      ],
    },
  },
  {
    id: "gospel_worship",
    name: "Gospel / Worship",
    description: "Atmosfera ampla com bumbo contido, pad envolvente e acordes abertos.",
    defaultBpm: 76,
    defaultTimeSignature: [4, 4],
    defaultSwing: 0,
    defaultCompingInstrument: "piano",
    patterns: {
      drums: {
        kick: [0, 1.5, 2.5],
        snare: [1, 3],
        rimshot: [],
        hihat: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5],
        crash: [0],
      },
      fill: {
        kick: [0, 1.5, 2, 3],
        snare: [2.5, 3, 3.5, 3.75],
        rimshot: [],
        hihat: [0, 0.5, 1, 1.5],
        crash: [0],
      },
      bass: [
        { beat: 0, duration: 1.9, degree: "BASS", velocity: 0.9 },
        { beat: 2, duration: 1.5, degree: "BASS", velocity: 0.84 },
        { beat: 3.5, duration: 0.45, degree: "FIFTH", velocity: 0.66 },
      ],
      comping: [
        { beat: 0, duration: 1.85, voicing: "SHELL_AND_TENSIONS", velocity: 0.7 },
        { beat: 2, duration: 1.4, voicing: "SHELL_AND_TENSIONS", velocity: 0.62 },
        { beat: 3.5, duration: 0.45, voicing: "TRIAD", velocity: 0.5 },
      ],
    },
  },
];

const GENRE_STYLE_MAP: Record<string, { styleId: string; bpm?: number }> = {
  "Bossa Nova": { styleId: "bossa_nova", bpm: 124 },
  Samba: { styleId: "samba_pagode", bpm: 98 },
  Pagode: { styleId: "samba_pagode", bpm: 102 },
  Axé: { styleId: "samba_pagode", bpm: 118 },
  Forró: { styleId: "samba_pagode", bpm: 116 },
  MPB: { styleId: "bossa_nova", bpm: 104 },
  Sertanejo: { styleId: "sertanejo_balada", bpm: 96 },
  Folk: { styleId: "sertanejo_balada", bpm: 100 },
  Reggae: { styleId: "reggae", bpm: 82 },
  Gospel: { styleId: "gospel_worship", bpm: 76 },
  "Pop Rock": { styleId: "pop_rock", bpm: 118 },
  Rock: { styleId: "pop_rock", bpm: 124 },
  Pop: { styleId: "pop_rock", bpm: 116 },
  Internacional: { styleId: "pop_rock", bpm: 112 },
  Outros: { styleId: "pop_rock", bpm: 110 },
};

export function getStyleById(styleId: string): StyleSchema {
  return VS_STYLES.find((s) => s.id === styleId) ?? VS_STYLES[0];
}

export function cloneMixer(
  source: Record<VsChannelId, VsChannelMix> = DEFAULT_MIXER
): Record<VsChannelId, VsChannelMix> {
  return {
    metronome: { ...source.metronome },
    drums: { ...source.drums },
    bass: { ...source.bass },
    pad: { ...source.pad },
    comping: { ...source.comping },
  };
}

export function getDefaultVsConfigForGenre(genre: string): SongVsConfig {
  const normalized = normalizeGenre(genre);
  const mapped = GENRE_STYLE_MAP[normalized] ?? { styleId: "pop_rock", bpm: 112 };
  const style = getStyleById(mapped.styleId);

  return {
    bpm: mapped.bpm ?? style.defaultBpm,
    timeSignature: [...style.defaultTimeSignature] as SongVsConfig["timeSignature"],
    styleId: style.id,
    level: 3,
    countInBars: 1,
    subdivision: "eighth",
    swing: style.defaultSwing,
    defaultBeatsPerChord: 4,
    chordDurationOverrides: {},
    compingInstrument: style.defaultCompingInstrument,
    mixer: cloneMixer(DEFAULT_MIXER),
  };
}

function applyPreset(base: SongVsConfig, preset?: SongVsPreset | null): SongVsConfig {
  if (!preset) return base;
  const mixer = cloneMixer(base.mixer);
  if (preset.mixer) {
    for (const ch of Object.keys(mixer) as VsChannelId[]) {
      const patch = preset.mixer[ch];
      if (patch) {
        mixer[ch] = {
          volumeDb:
            typeof patch.volumeDb === "number" ? patch.volumeDb : mixer[ch].volumeDb,
          muted: typeof patch.muted === "boolean" ? patch.muted : mixer[ch].muted,
          solo: typeof patch.solo === "boolean" ? patch.solo : mixer[ch].solo,
        };
      }
    }
  }

  return {
    bpm: typeof preset.bpm === "number" ? preset.bpm : base.bpm,
    timeSignature: preset.timeSignature
      ? ([...preset.timeSignature] as SongVsConfig["timeSignature"])
      : base.timeSignature,
    styleId: preset.styleId ?? base.styleId,
    level: preset.level ?? base.level,
    countInBars: preset.countInBars ?? base.countInBars,
    subdivision: preset.subdivision ?? base.subdivision,
    swing: typeof preset.swing === "number" ? preset.swing : base.swing,
    defaultBeatsPerChord: preset.defaultBeatsPerChord ?? base.defaultBeatsPerChord,
    chordDurationOverrides: preset.chordDurationOverrides
      ? { ...preset.chordDurationOverrides }
      : { ...base.chordDurationOverrides },
    compingInstrument: preset.compingInstrument ?? base.compingInstrument,
    mixer,
  };
}

/**
 * Merges configuration layers with precedence: genre default <- DB preset <- local override.
 */
export function mergeVsConfig(
  base: SongVsConfig,
  dbPreset?: SongVsPreset | null,
  localPreset?: SongVsPreset | null
): SongVsConfig {
  const withDb = applyPreset(base, dbPreset);
  return applyPreset(withDb, localPreset);
}

/**
 * Converts a full SongVsConfig into a clean serializable SongVsPreset
 * suitable for storing in Supabase `songs.vs_config` or `localUserStore`.
 */
export function toSongVsPreset(config: SongVsConfig): SongVsPreset {
  return {
    bpm: Math.round(config.bpm),
    timeSignature: [...config.timeSignature] as SongVsConfig["timeSignature"],
    styleId: config.styleId,
    level: config.level,
    countInBars: config.countInBars,
    subdivision: config.subdivision,
    swing: Number(config.swing.toFixed(3)),
    defaultBeatsPerChord: config.defaultBeatsPerChord,
    chordDurationOverrides: { ...config.chordDurationOverrides },
    compingInstrument: config.compingInstrument,
    mixer: cloneMixer(config.mixer),
  };
}
