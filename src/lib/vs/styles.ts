import type {
  SongVsConfig,
  SongVsPreset,
  StyleSchema,
  VsChannelId,
  VsChannelMix,
} from "@/lib/vs/types";
import { normalizeGenre } from "@/lib/music/genres";

export const DEFAULT_MIXER: Record<VsChannelId, VsChannelMix> = {
  metronome: { volumeDb: -4, muted: false, solo: false },
  drums: { volumeDb: 2, muted: false, solo: false },
  bass: { volumeDb: 1, muted: false, solo: false },
  pad: { volumeDb: -6, muted: false, solo: false },
  comping: { volumeDb: -1, muted: false, solo: false },
};

const SIXTEENTHS = [
  0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 3.75,
];
const EIGHTHS_4 = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5];

export const VS_STYLES: StyleSchema[] = [
  {
    id: "pagode_romantico",
    name: "Pagode Romântico",
    description: "Pagode cadenciado com surdo macio, aro balançado e harmonia cheia.",
    defaultBpm: 88,
    defaultTimeSignature: [4, 4],
    defaultSwing: 0.06,
    defaultCompingInstrument: "acoustic_guitar",
    patterns: {
      drums: {
        kick: [0, 1.5, 2, 3.5],
        snare: [1, 2.75],
        rimshot: [0.5, 1.75, 2.5, 3.25],
        hihat: EIGHTHS_4,
        hihatOpen: [3.5],
      },
      fill: {
        kick: [0, 2],
        snare: [2.75, 3, 3.25, 3.5, 3.75],
        rimshot: [0.5, 1.5],
        hihat: [0, 0.5, 1, 1.5],
        crash: [0],
      },
      bass: [
        { beat: 0, duration: 1.2, degree: "ROOT", velocity: 0.9 },
        { beat: 1.5, duration: 0.45, degree: "FIFTH_LOW", velocity: 0.72 },
        { beat: 2, duration: 1.2, degree: "ROOT", velocity: 0.86 },
        { beat: 3.5, duration: 0.45, degree: "APPROACH", velocity: 0.7 },
      ],
      comping: [
        { beat: 0, duration: 0.85, voicing: "SHELL_AND_TENSIONS", velocity: 0.62 },
        { beat: 1.25, duration: 0.6, voicing: "STRUM", velocity: 0.56 },
        { beat: 2, duration: 0.85, voicing: "SHELL_AND_TENSIONS", velocity: 0.6 },
        { beat: 3.25, duration: 0.65, voicing: "STRUM", velocity: 0.58 },
      ],
    },
  },
  {
    id: "samba_raiz",
    name: "Samba de Raiz",
    description: "Surdo pulsando forte com tamborim/aro sincopado e pandeiro em semicolcheia.",
    defaultBpm: 102,
    defaultTimeSignature: [4, 4],
    defaultSwing: 0.08,
    defaultCompingInstrument: "acoustic_guitar",
    patterns: {
      drums: {
        kick: [0, 1, 2, 3, 3.5],
        snare: [0.75, 2.75],
        rimshot: [0.5, 1.25, 1.75, 2.25, 3, 3.75],
        hihat: SIXTEENTHS,
      },
      fill: {
        kick: [0, 1, 2],
        snare: [2.5, 2.75, 3, 3.25, 3.5, 3.75],
        rimshot: [0.5, 1.5],
        hihat: EIGHTHS_4.slice(0, 4),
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
    id: "samba_enredo",
    name: "Samba-Enredo / Partido Alto",
    description: "Alta densidade percussiva para sambas rápidos e animados.",
    defaultBpm: 128,
    defaultTimeSignature: [4, 4],
    defaultSwing: 0.05,
    defaultCompingInstrument: "acoustic_guitar",
    patterns: {
      drums: {
        kick: [0, 1, 2, 2.5, 3, 3.5],
        snare: [0.5, 1.5, 2.75, 3.75],
        rimshot: [0.25, 0.75, 1.25, 2.25, 3.25],
        hihat: SIXTEENTHS,
        crash: [0],
      },
      fill: {
        kick: [0, 1, 2],
        snare: [2, 2.25, 2.5, 2.75, 3, 3.25, 3.5, 3.75],
        rimshot: [0.5, 1.5],
        hihat: EIGHTHS_4.slice(0, 4),
        crash: [0],
      },
      bass: [
        { beat: 0, duration: 0.7, degree: "ROOT", velocity: 0.94 },
        { beat: 0.75, duration: 0.45, degree: "THIRD", velocity: 0.74 },
        { beat: 1.5, duration: 0.45, degree: "FIFTH_LOW", velocity: 0.8 },
        { beat: 2, duration: 0.7, degree: "ROOT", velocity: 0.9 },
        { beat: 3, duration: 0.45, degree: "FIFTH_LOW", velocity: 0.76 },
        { beat: 3.5, duration: 0.45, degree: "APPROACH", velocity: 0.8 },
      ],
      comping: [
        { beat: 0, duration: 0.45, voicing: "STRUM", velocity: 0.72 },
        { beat: 0.5, duration: 0.4, voicing: "STRUM", velocity: 0.6 },
        { beat: 1.5, duration: 0.45, voicing: "STRUM", velocity: 0.68 },
        { beat: 2, duration: 0.4, voicing: "STRUM", velocity: 0.62 },
        { beat: 2.75, duration: 0.45, voicing: "STRUM", velocity: 0.66 },
        { beat: 3.5, duration: 0.4, voicing: "STRUM", velocity: 0.64 },
      ],
    },
  },
  {
    id: "bossa_nova",
    name: "Bossa Nova",
    description: "Clavado sincopado com aro suave, baixo em tônica/quinta e acordes com tensões.",
    defaultBpm: 122,
    defaultTimeSignature: [4, 4],
    defaultSwing: 0,
    defaultCompingInstrument: "acoustic_guitar",
    patterns: {
      drums: {
        kick: [0, 1.5, 2, 3.5],
        snare: [],
        rimshot: [0, 1.5, 3],
        hihat: EIGHTHS_4,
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
    id: "mpb_groove",
    name: "MPB Groove",
    description: "Levada brasileira versátil com aro leve e condução orgânica.",
    defaultBpm: 100,
    defaultTimeSignature: [4, 4],
    defaultSwing: 0.04,
    defaultCompingInstrument: "acoustic_guitar",
    patterns: {
      drums: {
        kick: [0, 1.5, 2.5],
        snare: [3],
        rimshot: [1, 2.25],
        hihat: EIGHTHS_4,
        hihatOpen: [3.5],
      },
      fill: {
        kick: [0, 2],
        snare: [2.5, 3, 3.5, 3.75],
        rimshot: [1],
        hihat: [0, 0.5, 1, 1.5],
      },
      bass: [
        { beat: 0, duration: 1.2, degree: "BASS", velocity: 0.88 },
        { beat: 1.5, duration: 0.8, degree: "FIFTH_LOW", velocity: 0.74 },
        { beat: 2.5, duration: 0.9, degree: "ROOT", velocity: 0.82 },
        { beat: 3.5, duration: 0.45, degree: "APPROACH", velocity: 0.66 },
      ],
      comping: [
        { beat: 0, duration: 1.1, voicing: "SHELL_AND_TENSIONS", velocity: 0.66 },
        { beat: 1.5, duration: 0.9, voicing: "SHELL_AND_TENSIONS", velocity: 0.56 },
        { beat: 2.75, duration: 0.9, voicing: "SHELL_AND_TENSIONS", velocity: 0.6 },
      ],
    },
  },
  {
    id: "sertanejo_balada",
    name: "Sertanejo / Balada",
    description: "Condução quente e cadenciada com baixo marcante e violão cheio.",
    defaultBpm: 94,
    defaultTimeSignature: [4, 4],
    defaultSwing: 0,
    defaultCompingInstrument: "acoustic_guitar",
    patterns: {
      drums: {
        kick: [0, 1.75, 2],
        snare: [1, 3],
        rimshot: [],
        hihat: EIGHTHS_4,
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
    id: "sertanejo_universitario",
    name: "Sertanejo Universitário",
    description: "Batida pra cima com bumbo firme e violão/sanfona marcando contratempo.",
    defaultBpm: 126,
    defaultTimeSignature: [4, 4],
    defaultSwing: 0,
    defaultCompingInstrument: "acoustic_guitar",
    patterns: {
      drums: {
        kick: [0, 1, 2, 2.5, 3],
        snare: [1, 3],
        rimshot: [],
        hihat: EIGHTHS_4,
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
        { beat: 0, duration: 0.9, degree: "ROOT", velocity: 0.94 },
        { beat: 1, duration: 0.9, degree: "FIFTH_LOW", velocity: 0.8 },
        { beat: 2, duration: 0.9, degree: "ROOT", velocity: 0.92 },
        { beat: 3, duration: 0.45, degree: "FIFTH_LOW", velocity: 0.8 },
        { beat: 3.5, duration: 0.45, degree: "APPROACH", velocity: 0.78 },
      ],
      comping: [
        { beat: 0, duration: 0.65, voicing: "STRUM", velocity: 0.74 },
        { beat: 0.75, duration: 0.45, voicing: "STRUM", velocity: 0.6 },
        { beat: 1.5, duration: 0.45, voicing: "STRUM", velocity: 0.68 },
        { beat: 2, duration: 0.65, voicing: "STRUM", velocity: 0.72 },
        { beat: 3, duration: 0.65, voicing: "STRUM", velocity: 0.7 },
      ],
    },
  },
  {
    id: "guarania_modao",
    name: "Guarânia / Modão (3/4)",
    description: "Valsa sertaneja em 3/4 com baixo alternado e violão tradicional.",
    defaultBpm: 108,
    defaultTimeSignature: [3, 4],
    defaultSwing: 0,
    defaultCompingInstrument: "acoustic_guitar",
    patterns: {
      drums: {
        kick: [0],
        snare: [1, 2],
        rimshot: [],
        hihat: [0, 0.5, 1, 1.5, 2, 2.5],
      },
      fill: {
        kick: [0],
        snare: [1, 2, 2.5, 2.75],
        rimshot: [],
        hihat: [0, 0.5, 1, 1.5],
      },
      bass: [
        { beat: 0, duration: 0.95, degree: "ROOT", velocity: 0.92 },
        { beat: 1, duration: 0.9, degree: "FIFTH_LOW", velocity: 0.72 },
        { beat: 2, duration: 0.9, degree: "THIRD", velocity: 0.74 },
      ],
      comping: [
        { beat: 0, duration: 0.8, voicing: "STRUM", velocity: 0.72 },
        { beat: 1, duration: 0.65, voicing: "STRUM", velocity: 0.6 },
        { beat: 2, duration: 0.65, voicing: "STRUM", velocity: 0.6 },
      ],
    },
  },
  {
    id: "forro_xote",
    name: "Forró / Xote",
    description: "Zabumba e triângulo pulsando com balanço característico nordestino.",
    defaultBpm: 112,
    defaultTimeSignature: [4, 4],
    defaultSwing: 0.08,
    defaultCompingInstrument: "acoustic_guitar",
    patterns: {
      drums: {
        kick: [0, 1.5, 2],
        snare: [1, 3],
        rimshot: [0.75, 2.75],
        hihat: SIXTEENTHS,
      },
      fill: {
        kick: [0, 1.5, 2],
        snare: [1, 2.5, 3, 3.25, 3.5, 3.75],
        rimshot: [0.75],
        hihat: EIGHTHS_4.slice(0, 4),
        crash: [0],
      },
      bass: [
        { beat: 0, duration: 1.2, degree: "ROOT", velocity: 0.94 },
        { beat: 1.5, duration: 0.45, degree: "FIFTH_LOW", velocity: 0.78 },
        { beat: 2, duration: 1.2, degree: "ROOT", velocity: 0.9 },
        { beat: 3.5, duration: 0.45, degree: "APPROACH", velocity: 0.76 },
      ],
      comping: [
        { beat: 0, duration: 0.7, voicing: "STRUM", velocity: 0.7 },
        { beat: 1, duration: 0.45, voicing: "STRUM", velocity: 0.62 },
        { beat: 1.75, duration: 0.45, voicing: "STRUM", velocity: 0.58 },
        { beat: 2.5, duration: 0.5, voicing: "STRUM", velocity: 0.66 },
        { beat: 3.25, duration: 0.55, voicing: "STRUM", velocity: 0.64 },
      ],
    },
  },
  {
    id: "axe_swingueira",
    name: "Axé / Swingueira",
    description: "Percussão pra cima inspirada em surdo baiano e caixa agitada.",
    defaultBpm: 126,
    defaultTimeSignature: [4, 4],
    defaultSwing: 0.03,
    defaultCompingInstrument: "acoustic_guitar",
    patterns: {
      drums: {
        kick: [0, 1, 2, 3, 3.5],
        snare: [0.75, 1.5, 2.75, 3.25],
        rimshot: [0.5, 2.5],
        hihat: SIXTEENTHS,
        crash: [0],
      },
      fill: {
        kick: [0, 1, 2],
        snare: [2.25, 2.5, 2.75, 3, 3.25, 3.5, 3.75],
        rimshot: [0.5, 1.5],
        hihat: EIGHTHS_4.slice(0, 4),
        crash: [0],
      },
      bass: [
        { beat: 0, duration: 0.7, degree: "ROOT", velocity: 0.94 },
        { beat: 0.75, duration: 0.5, degree: "FIFTH_LOW", velocity: 0.8 },
        { beat: 1.5, duration: 0.45, degree: "OCTAVE", velocity: 0.82 },
        { beat: 2, duration: 0.75, degree: "ROOT", velocity: 0.92 },
        { beat: 3, duration: 0.45, degree: "THIRD", velocity: 0.78 },
        { beat: 3.5, duration: 0.45, degree: "APPROACH", velocity: 0.82 },
      ],
      comping: [
        { beat: 0, duration: 0.45, voicing: "STRUM", velocity: 0.74 },
        { beat: 0.75, duration: 0.4, voicing: "STRUM", velocity: 0.64 },
        { beat: 1.5, duration: 0.45, voicing: "STRUM", velocity: 0.72 },
        { beat: 2.5, duration: 0.45, voicing: "STRUM", velocity: 0.7 },
        { beat: 3.25, duration: 0.45, voicing: "STRUM", velocity: 0.68 },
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
        hihat: EIGHTHS_4,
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
        hihat: EIGHTHS_4,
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
    id: "balada_6_8",
    name: "Balada 6/8",
    description: "Compasso composto lento com acento no 1 e caixa no 4.",
    defaultBpm: 72,
    defaultTimeSignature: [6, 8],
    defaultSwing: 0,
    defaultCompingInstrument: "piano",
    patterns: {
      drums: {
        kick: [0, 2],
        snare: [3],
        rimshot: [],
        hihat: [0, 1, 2, 3, 4, 5],
        crash: [0],
      },
      fill: {
        kick: [0, 2],
        snare: [3, 4, 4.5, 5, 5.5],
        rimshot: [],
        hihat: [0, 1, 2],
        crash: [0],
      },
      bass: [
        { beat: 0, duration: 2.8, degree: "BASS", velocity: 0.9 },
        { beat: 3, duration: 2.4, degree: "FIFTH_LOW", velocity: 0.78 },
        { beat: 5.5, duration: 0.45, degree: "APPROACH", velocity: 0.68 },
      ],
      comping: [
        { beat: 0, duration: 2.7, voicing: "SHELL_AND_TENSIONS", velocity: 0.68 },
        { beat: 3, duration: 2.7, voicing: "SHELL_AND_TENSIONS", velocity: 0.62 },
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
        hihat: EIGHTHS_4,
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
  {
    id: "folk_dedilhado",
    name: "Folk Dedilhado",
    description: "Bateria suave e violão leve para canções acústicas e intimistas.",
    defaultBpm: 98,
    defaultTimeSignature: [4, 4],
    defaultSwing: 0,
    defaultCompingInstrument: "acoustic_guitar",
    patterns: {
      drums: {
        kick: [0, 2.5],
        snare: [],
        rimshot: [1, 3],
        hihat: [0, 1, 2, 3],
      },
      fill: {
        kick: [0, 2],
        snare: [3, 3.5],
        rimshot: [1],
        hihat: [0, 0.5, 1, 1.5],
      },
      bass: [
        { beat: 0, duration: 1.8, degree: "BASS", velocity: 0.82 },
        { beat: 2, duration: 1.4, degree: "FIFTH_LOW", velocity: 0.72 },
        { beat: 3.5, duration: 0.45, degree: "THIRD", velocity: 0.64 },
      ],
      comping: [
        { beat: 0, duration: 1.0, voicing: "STRUM", velocity: 0.56 },
        { beat: 1, duration: 0.85, voicing: "TRIAD", velocity: 0.48 },
        { beat: 2, duration: 1.0, voicing: "STRUM", velocity: 0.54 },
        { beat: 3, duration: 0.85, voicing: "TRIAD", velocity: 0.48 },
      ],
    },
  },
];

// Legacy ID aliases for backwards compatibility with older saved presets
const STYLE_ALIASES: Record<string, string> = {
  samba_pagode: "samba_raiz",
};

const GENRE_BPM_RANGE: Record<string, [number, number]> = {
  Samba: [78, 145],
  Pagode: [74, 130],
  "Bossa Nova": [82, 148],
  MPB: [66, 136],
  Sertanejo: [68, 142],
  Forró: [86, 148],
  Axé: [96, 152],
  Reggae: [64, 108],
  Gospel: [58, 128],
  Folk: [68, 130],
  "Pop Rock": [72, 156],
  Rock: [78, 168],
  Pop: [74, 146],
};

/**
 * Normalizes a BPM returned by an external audio analysis API (e.g. Deezer),
 * folding half-time or double-time readings into the genre's natural range.
 */
export function normalizeDetectedBpm(
  rawBpm: number,
  genre: string
): number | null {
  if (!Number.isFinite(rawBpm) || rawBpm <= 0) return null;
  let bpm = rawBpm;
  const normalized = normalizeGenre(genre);
  const [minBpm, maxBpm] = GENRE_BPM_RANGE[normalized] ?? [60, 165];

  while (bpm > maxBpm && bpm / 2 >= minBpm) {
    bpm = bpm / 2;
  }
  while (bpm < minBpm && bpm * 2 <= maxBpm) {
    bpm = bpm * 2;
  }

  const rounded = Math.round(bpm);
  if (rounded < 40 || rounded > 220) return null;
  return rounded;
}

/**
 * Selects the best-fitting Brazilian/international procedural substyle
 * combining normalized genre and BPM range.
 */
export function selectStyleForGenreAndBpm(
  genre: string,
  bpm?: number | null
): StyleSchema {
  const normalized = normalizeGenre(genre);
  const hasBpm = typeof bpm === "number" && Number.isFinite(bpm) && bpm > 0;

  if (normalized === "Samba" || normalized === "Pagode") {
    if (hasBpm && bpm < 94) return getStyleById("pagode_romantico");
    if (hasBpm && bpm > 114) return getStyleById("samba_enredo");
    return getStyleById("samba_raiz");
  }

  if (normalized === "Sertanejo") {
    if (hasBpm && bpm >= 112) return getStyleById("sertanejo_universitario");
    if (hasBpm && bpm <= 74) return getStyleById("balada_6_8");
    return getStyleById("sertanejo_balada");
  }

  if (normalized === "Forró") return getStyleById("forro_xote");
  if (normalized === "Axé") return getStyleById("axe_swingueira");
  if (normalized === "Reggae") return getStyleById("reggae");
  if (normalized === "Bossa Nova") return getStyleById("bossa_nova");
  if (normalized === "MPB") {
    if (hasBpm && bpm >= 116) return getStyleById("bossa_nova");
    if (hasBpm && bpm <= 74) return getStyleById("balada_6_8");
    return getStyleById("mpb_groove");
  }
  if (normalized === "Gospel") {
    if (hasBpm && bpm <= 70) return getStyleById("balada_6_8");
    return getStyleById("gospel_worship");
  }
  if (normalized === "Folk") return getStyleById("folk_dedilhado");

  if (
    normalized === "Pop Rock" ||
    normalized === "Rock" ||
    normalized === "Pop" ||
    normalized === "Internacional"
  ) {
    if (hasBpm && bpm <= 74) return getStyleById("balada_6_8");
    return getStyleById("pop_rock");
  }

  return getStyleById("pop_rock");
}

export function getStyleById(styleId: string): StyleSchema {
  const resolvedId = STYLE_ALIASES[styleId] ?? styleId;
  return VS_STYLES.find((s) => s.id === resolvedId) ?? getStyleByIdFallback();
}

function getStyleByIdFallback(): StyleSchema {
  return VS_STYLES.find((s) => s.id === "pop_rock") ?? VS_STYLES[0];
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
  const style = selectStyleForGenreAndBpm(genre, null);

  return {
    bpm: style.defaultBpm,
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
    voiceGuideEnabled: true,
  };
}

/**
 * Builds a ready-to-persist `SongVsPreset` from a song's genre and optional
 * detected BPM (used by batch enrichment scripts).
 */
export function buildEnrichedVsPreset(
  genre: string,
  detectedBpm?: number | null
): SongVsPreset {
  const normalizedBpm =
    typeof detectedBpm === "number"
      ? normalizeDetectedBpm(detectedBpm, genre)
      : null;
  const style = selectStyleForGenreAndBpm(genre, normalizedBpm);

  return {
    bpm: normalizedBpm ?? style.defaultBpm,
    timeSignature: [...style.defaultTimeSignature] as SongVsConfig["timeSignature"],
    styleId: style.id,
    level: 3,
    countInBars: 1,
    subdivision: style.defaultTimeSignature[1] === 8 ? "triplet" : "eighth",
    swing: style.defaultSwing,
    defaultBeatsPerChord: 4,
    compingInstrument: style.defaultCompingInstrument,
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
    seed: typeof preset.seed === "number" ? preset.seed : base.seed,
    voiceGuideEnabled:
      typeof preset.voiceGuideEnabled === "boolean"
        ? preset.voiceGuideEnabled
        : base.voiceGuideEnabled ?? true,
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
    ...(typeof config.seed === "number" ? { seed: config.seed } : {}),
    voiceGuideEnabled: config.voiceGuideEnabled ?? true,
  };
}
