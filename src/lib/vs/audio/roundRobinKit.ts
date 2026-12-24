import type { DrumPieceId } from "@/lib/vs/grooves/types";

type ToneModule = typeof import("tone");

interface VariationParams {
  pitchMul: number;
  decayMul: number;
  velMul: number;
}

const VARIATIONS: VariationParams[] = [
  { pitchMul: 1.0, decayMul: 1.0, velMul: 1.0 },
  { pitchMul: 1.018, decayMul: 0.94, velMul: 0.96 },
  { pitchMul: 0.985, decayMul: 1.05, velMul: 1.03 },
  { pitchMul: 1.008, decayMul: 0.97, velMul: 0.92 },
];

/**
 * Deterministic 4-variation round-robin drum & Brazilian percussion kit
 * (zabumba pele/bacalhau, triângulo aberto/abafado, acoustic kick/snare/hats/crash).
 * Synthesized with physically-inspired frequency/envelope sculpting so it works
 * offline with 0 KB download while eliminating the robotic "machine-gun" effect.
 */
export class RoundRobinDrumKit {
  private Tone: ToneModule;
  private rng: () => number;
  private rrCursor: Partial<Record<DrumPieceId, number>> = {};

  private zabumbaPele: import("tone").MembraneSynth;
  private zabumbaBacalhau: import("tone").MembraneSynth;
  private zabumbaBacalhauNoise: import("tone").NoiseSynth;
  private zabumbaBacalhauFilter: import("tone").Filter;
  private trianguloAberto: import("tone").MetalSynth;
  private trianguloAbafado: import("tone").MetalSynth;
  private kick: import("tone").MembraneSynth;
  private snareNoise: import("tone").NoiseSynth;
  private snareFilter: import("tone").Filter;
  private snareBody: import("tone").MembraneSynth;
  private rimshot: import("tone").MembraneSynth;
  private hihatClosed: import("tone").MetalSynth;
  private hihatOpen: import("tone").MetalSynth;
  private crash: import("tone").MetalSynth;

  constructor(
    Tone: ToneModule,
    outputNode: import("tone").ToneAudioNode,
    rng: () => number
  ) {
    this.Tone = Tone;
    this.rng = rng;

    // Zabumba pele (grave redondo com corpo em ~73Hz = D2, audível em falantes pequenos)
    this.zabumbaPele = new Tone.MembraneSynth({
      pitchDecay: 0.065,
      octaves: 3.4,
      oscillator: { type: "sine" },
      envelope: { attack: 0.002, decay: 0.28, sustain: 0.02, release: 0.14 },
    }).connect(outputNode);

    // Zabumba bacalhau (vareta seca por baixo: tapa agudo + leve ruído de madeira/pele)
    this.zabumbaBacalhau = new Tone.MembraneSynth({
      pitchDecay: 0.015,
      octaves: 2.6,
      oscillator: { type: "triangle" },
      envelope: { attack: 0.001, decay: 0.065, sustain: 0, release: 0.025 },
    }).connect(outputNode);

    this.zabumbaBacalhauFilter = new Tone.Filter({
      type: "bandpass",
      frequency: 2600,
      Q: 1.8,
    }).connect(outputNode);

    this.zabumbaBacalhauNoise = new Tone.NoiseSynth({
      noise: { type: "white" },
      envelope: { attack: 0.001, decay: 0.032, sustain: 0, release: 0.015 },
    }).connect(this.zabumbaBacalhauFilter);

    // Triângulo aberto (brilho metálico longo) e abafado (curtinho)
    this.trianguloAberto = new Tone.MetalSynth({
      envelope: { attack: 0.001, decay: 0.28, release: 0.1 },
      harmonicity: 6.2,
      modulationIndex: 18,
      resonance: 5600,
      octaves: 0.9,
    }).connect(outputNode);
    this.trianguloAberto.frequency.value = 1120;

    this.trianguloAbafado = new Tone.MetalSynth({
      envelope: { attack: 0.001, decay: 0.038, release: 0.012 },
      harmonicity: 6.2,
      modulationIndex: 18,
      resonance: 5400,
      octaves: 0.8,
    }).connect(outputNode);
    this.trianguloAbafado.frequency.value = 1040;

    // Acoustic Sertanejo/Pop Kit
    this.kick = new Tone.MembraneSynth({
      pitchDecay: 0.045,
      octaves: 5,
      oscillator: { type: "sine" },
      envelope: { attack: 0.001, decay: 0.3, sustain: 0.01, release: 0.14 },
    }).connect(outputNode);

    this.snareFilter = new Tone.Filter({
      type: "highpass",
      frequency: 850,
      Q: 0.6,
    }).connect(outputNode);

    this.snareNoise = new Tone.NoiseSynth({
      noise: { type: "white" },
      envelope: { attack: 0.001, decay: 0.15, sustain: 0, release: 0.07 },
    }).connect(this.snareFilter);

    this.snareBody = new Tone.MembraneSynth({
      pitchDecay: 0.02,
      octaves: 2,
      oscillator: { type: "triangle" },
      envelope: { attack: 0.001, decay: 0.11, sustain: 0, release: 0.05 },
    }).connect(outputNode);

    this.rimshot = new Tone.MembraneSynth({
      pitchDecay: 0.012,
      octaves: 2.2,
      oscillator: { type: "triangle" },
      envelope: { attack: 0.001, decay: 0.055, sustain: 0, release: 0.025 },
    }).connect(outputNode);

    this.hihatClosed = new Tone.MetalSynth({
      envelope: { attack: 0.001, decay: 0.05, release: 0.015 },
      harmonicity: 5.1,
      modulationIndex: 32,
      resonance: 4200,
      octaves: 1.4,
    }).connect(outputNode);
    this.hihatClosed.frequency.value = 320;

    this.hihatOpen = new Tone.MetalSynth({
      envelope: { attack: 0.001, decay: 0.25, release: 0.09 },
      harmonicity: 5.1,
      modulationIndex: 32,
      resonance: 3800,
      octaves: 1.4,
    }).connect(outputNode);
    this.hihatOpen.frequency.value = 280;

    this.crash = new Tone.MetalSynth({
      envelope: { attack: 0.002, decay: 0.95, release: 0.35 },
      harmonicity: 5.4,
      modulationIndex: 28,
      resonance: 3200,
      octaves: 1.6,
    }).connect(outputNode);
    this.crash.frequency.value = 240;
  }

  private nextVariation(piece: DrumPieceId): VariationParams {
    const prev = this.rrCursor[piece] ?? -1;
    // Rotate deterministically with occasional seeded skip
    const step = this.rng() > 0.72 ? 2 : 1;
    const idx = (prev + step) % VARIATIONS.length;
    this.rrCursor[piece] = idx;
    return VARIATIONS[idx];
  }

  public trigger(piece: DrumPieceId, time: number, velocity: number): void {
    const v = this.nextVariation(piece);
    const vel = Math.max(0.08, Math.min(1, velocity * v.velMul));
    const t = Math.max(0, time);

    switch (piece) {
      case "zabumba_pele":
        this.zabumbaPele.triggerAttackRelease(73.4 * v.pitchMul, 0.22 * v.decayMul, t, vel);
        break;
      case "zabumba_bacalhau":
        this.zabumbaBacalhau.triggerAttackRelease(340 * v.pitchMul, 0.05 * v.decayMul, t, vel);
        this.zabumbaBacalhauNoise.triggerAttackRelease("64n", t, Math.min(1, vel * 0.5));
        break;
      case "triangulo_aberto":
        this.trianguloAberto.triggerAttackRelease(1120 * v.pitchMul, 0.22 * v.decayMul, t, Math.min(1, vel * 0.8));
        break;
      case "triangulo_abafado":
        this.trianguloAbafado.triggerAttackRelease(1040 * v.pitchMul, 0.03 * v.decayMul, t, Math.min(1, vel * 0.68));
        break;
      case "kick_acoustic":
        this.kick.triggerAttackRelease(55 * v.pitchMul, 0.2 * v.decayMul, t, vel);
        break;
      case "snare_acoustic":
        this.snareNoise.triggerAttackRelease(0.11 * v.decayMul, t, vel);
        this.snareBody.triggerAttackRelease(146.8 * v.pitchMul, 0.09 * v.decayMul, t, Math.min(1, vel * 0.85));
        break;
      case "rimshot":
        this.rimshot.triggerAttackRelease(440 * v.pitchMul, 0.04 * v.decayMul, t, vel);
        break;
      case "hihat_closed":
        this.hihatClosed.triggerAttackRelease(320 * v.pitchMul, 0.035 * v.decayMul, t, vel);
        break;
      case "hihat_open":
        this.hihatOpen.triggerAttackRelease(280 * v.pitchMul, 0.18 * v.decayMul, t, vel);
        break;
      case "crash":
        this.crash.triggerAttackRelease(240 * v.pitchMul, 0.85 * v.decayMul, t, vel);
        break;
    }
  }

  public dispose(): void {
    const nodes = [
      this.zabumbaPele,
      this.zabumbaBacalhau,
      this.zabumbaBacalhauNoise,
      this.zabumbaBacalhauFilter,
      this.trianguloAberto,
      this.trianguloAbafado,
      this.kick,
      this.snareNoise,
      this.snareFilter,
      this.snareBody,
      this.rimshot,
      this.hihatClosed,
      this.hihatOpen,
      this.crash,
    ];
    for (const node of nodes) {
      try {
        node.dispose();
      } catch {
        // Ignore already-disposed nodes
      }
    }
  }
}
