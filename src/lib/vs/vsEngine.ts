import type {
  SongVsConfig,
  VsChannelId,
  VsPlaybackState,
  VsTimeline,
} from "@/lib/vs/types";
import { VS_CHANNEL_IDS } from "@/lib/vs/types";
import { getStyleById } from "@/lib/vs/styles";
import {
  resolveBassDegreeMidi,
  resolveChordNotes,
  type ResolvedChordNotes,
} from "@/lib/vs/chordAdapter";
import { computeNextVoicing } from "@/lib/vs/voiceLeading";
import { humanizeNote } from "@/lib/vs/humanizer";
import { findChordEventAtBeat } from "@/lib/vs/timelineBuilder";
import { DEFAULT_PPQ, TemporalCore } from "@/lib/vs/core/temporalCore";
import { createSeededRng, deriveSongSeed } from "@/lib/vs/core/prng";
import { resolveChannelSemitones } from "@/lib/vs/core/busPolicy";
import {
  buildArrangementGraph,
  buildVoiceGuideCues,
  type VoiceGuideCue,
} from "@/lib/vs/core/arrangementGraph";
import { getGrooveTemplateForStyle } from "@/lib/vs/grooves";
import type { CompingArticulation, DrumPieceId } from "@/lib/vs/grooves/types";
import { RoundRobinDrumKit } from "@/lib/vs/audio/roundRobinKit";
import { VoiceGuidePlayer } from "@/lib/vs/audio/voiceGuidePlayer";

type ToneModule = typeof import("tone");

let cachedToneModule: ToneModule | null = null;
let cachedTonePromise: Promise<ToneModule> | null = null;

/**
 * Preloads the Tone.js bundle into memory without creating/resuming AudioContext
 * until a user gesture calls `Tone.start()`. Calling this when the user enables VS
 * ensures `Tone.start()` runs directly inside the subsequent Play button gesture
 * on iOS/Safari and mobile Chrome.
 */
export function preloadTone(): Promise<ToneModule> {
  if (cachedToneModule) return Promise.resolve(cachedToneModule);
  if (!cachedTonePromise) {
    cachedTonePromise = import("tone").then((mod) => {
      cachedToneModule = mod;
      return mod;
    });
  }
  return cachedTonePromise;
}

interface ChannelBus {
  gain: import("tone").Gain;
  volume: import("tone").Volume;
}

function matchesStep(targetBeats: number[], barBeat: number, tolerance = 0.02): boolean {
  for (let i = 0; i < targetBeats.length; i++) {
    if (Math.abs(targetBeats[i] - barBeat) <= tolerance) return true;
  }
  return false;
}

function inTickWindow(gridTick: number, windowStart: number, windowSize: number): boolean {
  return gridTick >= windowStart && gridTick < windowStart + windowSize;
}

/**
 * Procedural backing track engine powered by Tone.js (v2):
 * - Integer-tick TemporalCore (PPQ = 480) with zero floating-point drift
 * - Deterministic PRNG seeded per song
 * - Safe bus transposition policy (percussion/click/guide locked to 0 semitones)
 * - Groove templates with microtiming in ticks for Forró & Sertanejo
 * - 4-variation round-robin drum & Brazilian percussion kit
 * - ArrangementGraph + pt-BR Voice Guide cues ("Refrão em 1, 2, 3, 4", "Sobe meio tom")
 */
export class VsEngine {
  private Tone: ToneModule | null = null;
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  private masterGain: import("tone").Gain | null = null;
  private compressor: import("tone").Compressor | null = null;
  private limiter: import("tone").Limiter | null = null;
  private buses: Partial<Record<VsChannelId, ChannelBus>> = {};

  // Level 1: Metronome (locked to tickOffset = 0)
  private clickHigh: import("tone").MembraneSynth | null = null;
  private clickLow: import("tone").MembraneSynth | null = null;
  private clickSub: import("tone").MembraneSynth | null = null;

  // Level 2: Round-Robin Acoustic & Brazilian Percussion Kit
  private drumKit: RoundRobinDrumKit | null = null;

  // Level 3: Bass + Pad
  private bassSynth: import("tone").MonoSynth | null = null;
  private padSynth: import("tone").PolySynth | null = null;
  private padFilter: import("tone").Filter | null = null;

  // Level 4: Comping (Piano / Acoustic Guitar / Accordion)
  private compingSynth: import("tone").PolySynth | null = null;
  private compingFilter: import("tone").Filter | null = null;
  private currentCompingInstrument: SongVsConfig["compingInstrument"] | null = null;

  // Core v2 modules
  private rng: () => number;
  private seed: number;
  private temporalCore: TemporalCore;
  private voiceGuide = new VoiceGuidePlayer();
  private guideCues: VoiceGuideCue[] = [];

  // Scheduling & runtime state
  private repeatEventId: number | null = null;
  private config: SongVsConfig;
  private timeline: VsTimeline;
  private semitones = 0;
  private loopSectionId: string | null = null;
  private isPlaying = false;
  private isCountingIn = false;
  private countInStepCursor = 0;
  private stepCursor = 0;
  private lastChordSeqIndex = -1;
  private prevCompingVoicing: number[] | null = null;
  private prevPadVoicing: number[] | null = null;
  private onStateChange: (state: VsPlaybackState) => void;

  constructor(
    initialConfig: SongVsConfig,
    initialTimeline: VsTimeline,
    onStateChange: (state: VsPlaybackState) => void,
    songId = "cifronio-default"
  ) {
    this.config = initialConfig;
    this.timeline = initialTimeline;
    this.onStateChange = onStateChange;
    this.seed =
      typeof initialConfig.seed === "number"
        ? initialConfig.seed
        : deriveSongSeed(songId);
    this.rng = createSeededRng(this.seed);
    this.temporalCore = new TemporalCore(
      [
        {
          tick: 0,
          bpm: initialConfig.bpm,
          timeSignature: [...initialConfig.timeSignature],
        },
      ],
      DEFAULT_PPQ
    );
    this.voiceGuide.setEnabled(initialConfig.voiceGuideEnabled ?? true);
    this.rebuildArrangementCues();
  }

  private rebuildTemporalCore(): void {
    this.temporalCore = new TemporalCore(
      [
        {
          tick: 0,
          bpm: Math.max(40, Math.min(220, this.config.bpm)),
          timeSignature: [...this.config.timeSignature],
        },
      ],
      DEFAULT_PPQ
    );
  }

  private rebuildArrangementCues(): void {
    const nodes = buildArrangementGraph(this.timeline, DEFAULT_PPQ);
    const ticksPerBar = this.temporalCore.segments[0]?.ticksPerBar ?? DEFAULT_PPQ * 4;
    this.guideCues = buildVoiceGuideCues(nodes, ticksPerBar, 1);
  }

  public async init(): Promise<void> {
    if (this.initialized) {
      if (this.Tone) {
        await this.Tone.start();
      }
      return;
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = (async () => {
      const Tone = await preloadTone();
      await Tone.start();
      if (Tone.getContext().state !== "running") {
        await Tone.getContext().resume();
      }
      this.Tone = Tone;

      const limiter = new Tone.Limiter(-1).toDestination();
      const compressor = new Tone.Compressor({
        threshold: -14,
        ratio: 3.5,
        attack: 0.005,
        release: 0.12,
      }).connect(limiter);
      const masterGain = new Tone.Gain(1.25).connect(compressor);
      this.limiter = limiter;
      this.compressor = compressor;
      this.masterGain = masterGain;

      // Create 5 isolated channel buses with smooth gain + dB volume control
      for (const ch of VS_CHANNEL_IDS) {
        const gain = new Tone.Gain(1).connect(masterGain);
        const volume = new Tone.Volume(this.config.mixer[ch].volumeDb).connect(gain);
        this.buses[ch] = { gain, volume };
      }

      // Level 1: Metronome (crisp, strictly locked on grid tick 0)
      this.clickHigh = new Tone.MembraneSynth({
        pitchDecay: 0.008,
        octaves: 2,
        envelope: { attack: 0.001, decay: 0.06, sustain: 0, release: 0.03 },
      }).connect(this.buses.metronome!.volume);

      this.clickLow = new Tone.MembraneSynth({
        pitchDecay: 0.008,
        octaves: 1.6,
        envelope: { attack: 0.001, decay: 0.06, sustain: 0, release: 0.03 },
      }).connect(this.buses.metronome!.volume);

      this.clickSub = new Tone.MembraneSynth({
        pitchDecay: 0.005,
        octaves: 1.2,
        envelope: { attack: 0.001, decay: 0.04, sustain: 0, release: 0.02 },
      }).connect(this.buses.metronome!.volume);

      // Level 2: Deterministic 4-variation round-robin drum & Brazilian percussion kit
      this.drumKit = new RoundRobinDrumKit(
        Tone,
        this.buses.drums!.volume,
        this.rng
      );

      // Level 3: Bass (sawtooth with warm lowpass for small speakers) + Pad
      this.bassSynth = new Tone.MonoSynth({
        oscillator: { type: "sawtooth" },
        filter: { Q: 1.6, type: "lowpass", rolloff: -12 },
        envelope: { attack: 0.01, decay: 0.2, sustain: 0.72, release: 0.16 },
        filterEnvelope: {
          attack: 0.01,
          decay: 0.16,
          sustain: 0.48,
          release: 0.16,
          baseFrequency: 360,
          octaves: 2.5,
        },
      }).connect(this.buses.bass!.volume);

      this.padFilter = new Tone.Filter({
        type: "lowpass",
        frequency: 1850,
        Q: 0.6,
      }).connect(this.buses.pad!.volume);

      this.padSynth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: "sawtooth" },
        envelope: { attack: 0.28, decay: 0.4, sustain: 0.78, release: 1.1 },
      }).connect(this.padFilter);
      this.padSynth.maxPolyphony = 6;

      // Level 4: Comping Synth (Piano / Acoustic Guitar / Accordion)
      this.compingFilter = new Tone.Filter({
        type: "lowpass",
        frequency: 3200,
        Q: 0.5,
      }).connect(this.buses.comping!.volume);

      this.compingSynth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: "triangle" },
        envelope: { attack: 0.008, decay: 0.45, sustain: 0.28, release: 0.55 },
      }).connect(this.compingFilter);
      this.compingSynth.maxPolyphony = 6;
      this.applyCompingInstrument(this.config.compingInstrument);

      this.applyTransportParams();
      this.initialized = true;
      this.applyMixerAndLevel(true);
    })();

    return this.initPromise;
  }

  private applyCompingInstrument(inst: SongVsConfig["compingInstrument"]): void {
    if (!this.compingSynth || !this.compingFilter) return;
    if (this.currentCompingInstrument === inst) return;
    this.currentCompingInstrument = inst;

    if (inst === "acoustic_guitar") {
      this.compingFilter.frequency.value = 4200;
      this.compingSynth.set({
        oscillator: { type: "sawtooth" },
        envelope: { attack: 0.004, decay: 0.28, sustain: 0.18, release: 0.4 },
      });
    } else {
      this.compingFilter.frequency.value = 3200;
      this.compingSynth.set({
        oscillator: { type: "triangle" },
        envelope: { attack: 0.008, decay: 0.45, sustain: 0.28, release: 0.55 },
      });
    }
  }

  private applyTransportParams(): void {
    if (!this.Tone) return;
    const transport = this.Tone.getTransport();
    transport.bpm.rampTo(Math.max(40, Math.min(220, this.config.bpm)), 0.06);
    transport.timeSignature = [...this.config.timeSignature];
    transport.swing = this.config.swing;
    transport.swingSubdivision = "8n";
  }

  private isChannelActiveByLevel(ch: VsChannelId, level: SongVsConfig["level"]): boolean {
    if (ch === "metronome") return true;
    if (ch === "drums") return level >= 2;
    if (ch === "bass" || ch === "pad") return level >= 3;
    if (ch === "comping") return level >= 4;
    return false;
  }

  private applyMixerAndLevel(immediate = false): void {
    if (!this.initialized) return;
    const anySolo = VS_CHANNEL_IDS.some((id) => this.config.mixer[id].solo);
    const rampSec = immediate ? 0.005 : 0.04;

    for (const ch of VS_CHANNEL_IDS) {
      const bus = this.buses[ch];
      if (!bus) continue;
      const mix = this.config.mixer[ch];
      bus.volume.volume.rampTo(mix.volumeDb, rampSec);

      const levelEnabled = this.isChannelActiveByLevel(ch, this.config.level);
      const audible = levelEnabled && !mix.muted && (!anySolo || mix.solo);
      bus.gain.gain.rampTo(audible ? 1 : 0, rampSec);
    }
  }

  public setConfig(config: SongVsConfig): void {
    const prevSubdivision = this.config.subdivision;
    this.config = config;
    this.voiceGuide.setEnabled(config.voiceGuideEnabled ?? true);
    this.rebuildTemporalCore();
    this.rebuildArrangementCues();
    if (!this.initialized) return;

    this.applyTransportParams();
    this.applyMixerAndLevel(false);
    this.applyCompingInstrument(config.compingInstrument);

    if (this.isPlaying && prevSubdivision !== config.subdivision) {
      this.rescheduleLoop();
    }
  }

  public setBpm(bpm: number): void {
    this.config = { ...this.config, bpm };
    this.rebuildTemporalCore();
    if (!this.Tone || !this.initialized) return;
    this.Tone.getTransport().bpm.rampTo(Math.max(40, Math.min(220, bpm)), 0.05);
  }

  public setSemitones(semitones: number): void {
    const delta = semitones - this.semitones;
    this.semitones = semitones;
    // Force pad refresh on next chord boundary without interrupting playback
    this.lastChordSeqIndex = -1;
    if (this.isPlaying && delta !== 0) {
      this.voiceGuide.announceKeyChange(delta);
    }
  }

  public setTimeline(timeline: VsTimeline): void {
    this.timeline = timeline;
    this.rebuildArrangementCues();
  }

  public setLoopSection(sectionId: string | null): void {
    this.loopSectionId = sectionId;
  }

  private getStepsPerBeat(): number {
    return this.config.subdivision === "triplet" ? 3 : 4;
  }

  private getLoopBounds(): { startBeat: number; endBeat: number } {
    if (this.loopSectionId) {
      const sec = this.timeline.sections.find((s) => s.id === this.loopSectionId);
      if (sec && sec.endBeat > sec.startBeat) {
        return { startBeat: sec.startBeat, endBeat: sec.endBeat };
      }
    }
    return {
      startBeat: 0,
      endBeat: Math.max(this.timeline.beatsPerBar, this.timeline.totalBeats),
    };
  }

  private getBeatsPerBar(): number {
    return this.timeline.beatsPerBar || this.config.timeSignature[0] || 4;
  }

  private rescheduleLoop(): void {
    if (!this.Tone) return;
    const transport = this.Tone.getTransport();
    if (this.repeatEventId !== null) {
      transport.clear(this.repeatEventId);
      this.repeatEventId = null;
    }

    const subdivision = this.config.subdivision;
    const interval = subdivision === "triplet" ? "8t" : "16n";

    this.repeatEventId = transport.scheduleRepeat((time) => {
      this.onTick(time);
    }, interval);
  }

  private emitState(time: number, partial: Partial<VsPlaybackState>): void {
    if (!this.Tone) return;
    const state: VsPlaybackState = {
      isPlaying: this.isPlaying,
      isCountingIn: this.isCountingIn,
      countInBeat: 0,
      currentBeat: 0,
      currentBar: 0,
      activeChordIndex: -1,
      ...partial,
    };
    this.Tone.getDraw().schedule(() => {
      this.onStateChange(state);
    }, time);
  }

  private triggerCompingWithArticulation(
    voicing: number[],
    articulation: CompingArticulation,
    durationSec: number,
    baseVelocity: number,
    energy: number,
    time: number
  ): void {
    if (!this.compingSynth || !this.Tone || voicing.length === 0) return;

    let dur = durationSec;
    let velScale = 0.85;
    let strumStepSec = this.config.compingInstrument === "acoustic_guitar" ? 0.014 : 0;
    let order = voicing;

    switch (articulation) {
      case "staccato":
        dur = Math.min(durationSec, 0.16);
        velScale = 0.92;
        strumStepSec = 0.008;
        break;
      case "up_muted":
        dur = Math.min(durationSec, 0.09);
        velScale = 0.62;
        order = [...voicing].reverse();
        strumStepSec = 0.01;
        break;
      case "down_accent":
        velScale = 0.96;
        strumStepSec = 0.012;
        break;
      case "down_full":
        velScale = 0.9;
        strumStepSec = 0.016;
        break;
      case "sustain":
        dur = Math.max(durationSec, 0.4);
        velScale = 0.78;
        strumStepSec = 0;
        break;
    }

    order.forEach((midi, idx) => {
      const freq = this.Tone!.Frequency(midi, "midi").toFrequency();
      const h = humanizeNote(baseVelocity * velScale, energy, 0.004, this.rng);
      const noteTime = time + idx * strumStepSec + Math.max(0, h.timingOffsetSec);
      this.compingSynth?.triggerAttackRelease(freq, Math.max(0.05, dur), noteTime, h.velocity);
    });
  }

  private onTick(time: number): void {
    if (!this.Tone || !this.isPlaying) return;

    const stepsPerBeat = this.getStepsPerBeat();
    const beatsPerBar = this.getBeatsPerBar();
    const stepDurationSec = 60 / Math.max(40, this.config.bpm) / stepsPerBeat;
    const beatDurationSec = 60 / Math.max(40, this.config.bpm);
    const stepTicks = Math.round(DEFAULT_PPQ / stepsPerBeat);

    // 1. Count-In phase (always strictly on grid tick 0)
    if (this.isCountingIn) {
      const totalCountInBeats = this.config.countInBars * beatsPerBar;
      const totalCountInSteps = totalCountInBeats * stepsPerBeat;

      if (this.countInStepCursor < totalCountInSteps) {
        const beatIndex = Math.floor(this.countInStepCursor / stepsPerBeat);
        const stepInBeat = this.countInStepCursor % stepsPerBeat;
        if (stepInBeat === 0) {
          const isBarStart = beatIndex % beatsPerBar === 0;
          if (isBarStart) {
            this.clickHigh?.triggerAttackRelease("C6", "32n", time, 0.95);
          } else {
            this.clickLow?.triggerAttackRelease("G5", "32n", time, 0.8);
          }
          this.emitState(time, {
            isPlaying: true,
            isCountingIn: true,
            countInBeat: (beatIndex % beatsPerBar) + 1,
            currentBeat: beatIndex % beatsPerBar,
            currentBar: 0,
            activeChordIndex: this.timeline.events[0]?.seqIndex ?? -1,
          });
        }
        this.countInStepCursor += 1;
        return;
      }

      this.isCountingIn = false;
      this.countInStepCursor = 0;
    }

    // 2. Main Integer-Tick Timeline Loop
    const { startBeat, endBeat } = this.getLoopBounds();
    const loopLengthBeats = Math.max(beatsPerBar, endBeat - startBeat);
    const totalLoopSteps = Math.max(1, Math.round(loopLengthBeats * stepsPerBeat));

    const wrappedStep = this.stepCursor % totalLoopSteps;
    const relativeBeat = wrappedStep / stepsPerBeat;
    const absBeat = startBeat + relativeBeat;
    const absTick = Math.round(absBeat * DEFAULT_PPQ);
    const barIndex = Math.floor(absBeat / beatsPerBar);
    const barBeat = absBeat % beatsPerBar;
    const stepInBeat = wrappedStep % stepsPerBeat;
    const isWholeBeat = stepInBeat === 0;

    const event = findChordEventAtBeat(this.timeline, absBeat);
    const energy = event?.energy ?? 0.6;

    // Voice Guide announcements (triggered 1 bar before transition)
    if (this.config.voiceGuideEnabled !== false && isWholeBeat && !this.loopSectionId) {
      const cue = this.guideCues.find(
        (c) => Math.abs(c.triggerTick - absTick) < Math.max(10, stepTicks / 2)
      );
      if (cue) {
        this.Tone.getDraw().schedule(() => {
          this.voiceGuide.speak(cue.text, `${cue.targetSectionId}:${barIndex}`);
        }, time);
      }
    }

    // Level 1: Metronome Click & Subdivisions (NEVER microtimed — always 0 tickOffset)
    try {
      if (isWholeBeat) {
        const beatInBar = Math.floor(barBeat);
        if (beatInBar === 0) {
          this.clickHigh?.triggerAttackRelease("C6", "32n", time, 0.95);
        } else {
          this.clickLow?.triggerAttackRelease("G5", "32n", time, 0.78);
        }
        this.emitState(time, {
          isPlaying: true,
          isCountingIn: false,
          countInBeat: 0,
          currentBeat: beatInBar,
          currentBar: barIndex,
          activeChordIndex: event?.seqIndex ?? -1,
        });
      } else if (this.config.subdivision === "eighth" && stepInBeat === 2) {
        this.clickSub?.triggerAttackRelease("D5", "64n", time, 0.42);
      } else if (this.config.subdivision === "triplet") {
        this.clickSub?.triggerAttackRelease("D5", "64n", time, 0.42);
      }
    } catch (err) {
      console.error("[VsEngine] Metronome tick error:", err);
    }

    const isFillBar =
      (barIndex + 1) % 4 === 0 || this.isTransitionToHigherEnergy(barIndex, beatsPerBar);

    const groove = getGrooveTemplateForStyle(this.config.styleId);
    const bassSemitones = resolveChannelSemitones("bass", this.semitones);
    const padSemitones = resolveChannelSemitones("pad", this.semitones);
    const compSemitones = resolveChannelSemitones("comping", this.semitones);

    if (groove && this.config.subdivision !== "triplet") {
      // === GROOVE TEMPLATE PATH (PPQ = 480 with authentic Brazilian microtiming!) ===
      const barTick = absTick % groove.ticksPerBar;

      // Level 2: Drums & Brazilian Percussion (locked to 0 semitones via busPolicy)
      if (this.config.level >= 2 && this.drumKit) {
        try {
          const drumEvents = isFillBar ? groove.drumsFill : groove.drumsPerc;
          for (const ev of drumEvents) {
            if (ev.minEnergy !== undefined && energy < ev.minEnergy) continue;
            if (!inTickWindow(ev.gridTick, barTick, stepTicks)) continue;
            const offsetSec = this.temporalCore.tickOffsetToSeconds(ev.tickOffset, absTick);
            const h = humanizeNote(ev.velocity, energy, 0.002, this.rng);
            this.drumKit.trigger(ev.piece, time + Math.max(0, offsetSec + h.timingOffsetSec), h.velocity);
          }
        } catch (err) {
          console.error("[VsEngine] Groove drum tick error:", err);
        }
      }

      // Level 3 & 4: Harmony (transposed safely via busPolicy)
      if (this.config.level >= 3 && event) {
        try {
          const bassResolved = resolveChordNotes(event.symbol, bassSemitones);
          const padResolved = resolveChordNotes(event.symbol, padSemitones);
          const compResolved = resolveChordNotes(event.symbol, compSemitones);
          const nextEv = this.timeline.events[event.seqIndex + 1];
          const nextBassResolved: ResolvedChordNotes | null = nextEv
            ? resolveChordNotes(nextEv.symbol, bassSemitones)
            : null;

          if (padResolved && event.seqIndex !== this.lastChordSeqIndex) {
            this.lastChordSeqIndex = event.seqIndex;
            this.triggerPadChord(padResolved, event.durationBeats * beatDurationSec, energy, time);
          }

          if (bassResolved) {
            for (const b of groove.bass) {
              if (!inTickWindow(b.gridTick, barTick, stepTicks)) continue;
              const midi = resolveBassDegreeMidi(bassResolved, b.degree, nextBassResolved);
              const freq = this.Tone.Frequency(midi, "midi").toFrequency();
              const dur = Math.max(stepDurationSec, (b.durationTicks / DEFAULT_PPQ) * beatDurationSec);
              const offsetSec = this.temporalCore.tickOffsetToSeconds(b.tickOffset, absTick);
              const h = humanizeNote(b.velocity, energy, 0.002, this.rng);
              this.bassSynth?.triggerAttackRelease(
                freq,
                dur,
                time + Math.max(0, offsetSec + h.timingOffsetSec),
                h.velocity
              );
            }
          }

          if (this.config.level >= 4 && compResolved) {
            for (const c of groove.comping) {
              if (!inTickWindow(c.gridTick, barTick, stepTicks)) continue;
              const voicing = computeNextVoicing(
                compResolved.pitchClasses,
                c.voicing,
                this.prevCompingVoicing
              );
              this.prevCompingVoicing = voicing;
              const dur = Math.max(0.06, (c.durationTicks / DEFAULT_PPQ) * beatDurationSec);
              const offsetSec = this.temporalCore.tickOffsetToSeconds(c.tickOffset, absTick);
              this.triggerCompingWithArticulation(
                voicing,
                c.articulation,
                dur,
                c.velocity,
                energy,
                time + Math.max(0, offsetSec)
              );
            }
          }
        } catch (err) {
          console.error("[VsEngine] Groove harmony tick error:", err);
        }
      }
    } else {
      // === CLASSIC STYLE FALLBACK PATH (still uses RoundRobinDrumKit + seeded RNG + busPolicy!) ===
      const style = getStyleById(this.config.styleId);
      const drumPattern = isFillBar ? style.patterns.fill : style.patterns.drums;
      const patternBeat =
        this.config.subdivision === "triplet"
          ? isWholeBeat
            ? barBeat
            : -1
          : barBeat;

      if (patternBeat >= 0) {
        const isSectionStart =
          event && Math.abs(event.startBeat - absBeat) < 0.03 && barBeat < 0.03;

        if (this.config.level >= 2 && this.drumKit) {
          try {
            const fireDrum = (piece: DrumPieceId, vel: number, jitter = 0.005) => {
              const h = humanizeNote(vel, energy, jitter, this.rng);
              this.drumKit?.trigger(piece, time + Math.max(0, h.timingOffsetSec), h.velocity);
            };
            if (matchesStep(drumPattern.kick, patternBeat)) fireDrum("kick_acoustic", 0.95, 0.004);
            if (matchesStep(drumPattern.snare, patternBeat)) fireDrum("snare_acoustic", 0.9, 0.006);
            if (matchesStep(drumPattern.rimshot, patternBeat)) fireDrum("rimshot", 0.78, 0.005);
            if (drumPattern.hihatOpen && matchesStep(drumPattern.hihatOpen, patternBeat)) {
              fireDrum("hihat_open", 0.7, 0.005);
            } else if (matchesStep(drumPattern.hihat, patternBeat)) {
              fireDrum("hihat_closed", isWholeBeat ? 0.8 : 0.55, 0.005);
            }
            if (
              drumPattern.crash &&
              (isSectionStart || (barIndex === 0 && patternBeat < 0.02)) &&
              energy >= 0.78 &&
              matchesStep(drumPattern.crash, patternBeat)
            ) {
              fireDrum("crash", 0.6, 0.002);
            }
          } catch (err) {
            console.error("[VsEngine] Drum tick error:", err);
          }
        }

        if (this.config.level >= 3 && event) {
          try {
            const bassResolved = resolveChordNotes(event.symbol, bassSemitones);
            const padResolved = resolveChordNotes(event.symbol, padSemitones);
            const compResolved = resolveChordNotes(event.symbol, compSemitones);
            const nextEv = this.timeline.events[event.seqIndex + 1];
            const nextBassResolved: ResolvedChordNotes | null = nextEv
              ? resolveChordNotes(nextEv.symbol, bassSemitones)
              : null;

            if (padResolved && event.seqIndex !== this.lastChordSeqIndex) {
              this.lastChordSeqIndex = event.seqIndex;
              this.triggerPadChord(padResolved, event.durationBeats * beatDurationSec, energy, time);
            }

            if (bassResolved) {
              const bassHit = style.patterns.bass.find(
                (b) => Math.abs(b.beat - patternBeat) <= 0.02
              );
              if (bassHit) {
                const midi = resolveBassDegreeMidi(bassResolved, bassHit.degree, nextBassResolved);
                const freq = this.Tone.Frequency(midi, "midi").toFrequency();
                const dur = Math.max(stepDurationSec, bassHit.duration * beatDurationSec * 0.92);
                const h = humanizeNote(bassHit.velocity, energy, 0.005, this.rng);
                this.bassSynth?.triggerAttackRelease(
                  freq,
                  dur,
                  time + Math.max(0, h.timingOffsetSec),
                  h.velocity
                );
              }
            }

            if (this.config.level >= 4 && compResolved) {
              const compHit = style.patterns.comping.find(
                (c) => Math.abs(c.beat - patternBeat) <= 0.02
              );
              if (compHit) {
                const voicing = computeNextVoicing(
                  compResolved.pitchClasses,
                  compHit.voicing,
                  this.prevCompingVoicing
                );
                this.prevCompingVoicing = voicing;
                const dur = Math.max(0.08, compHit.duration * beatDurationSec * 0.9);
                this.triggerCompingWithArticulation(
                  voicing,
                  compHit.voicing === "STRUM" ? "down_full" : "sustain",
                  dur,
                  compHit.velocity,
                  energy,
                  time
                );
              }
            }
          } catch (err) {
            console.error("[VsEngine] Harmony tick error:", err);
          }
        }
      }
    }

    this.stepCursor += 1;
  }

  private isTransitionToHigherEnergy(barIndex: number, beatsPerBar: number): boolean {
    const currentBeat = barIndex * beatsPerBar;
    const nextBarBeat = (barIndex + 1) * beatsPerBar;
    const cur = findChordEventAtBeat(this.timeline, currentBeat);
    const nxt = findChordEventAtBeat(this.timeline, nextBarBeat);
    if (!cur || !nxt) return false;
    return cur.sectionId !== nxt.sectionId && nxt.energy - cur.energy >= 0.2;
  }

  private triggerPadChord(
    resolved: ResolvedChordNotes,
    durationSec: number,
    energy: number,
    time: number
  ): void {
    if (!this.padSynth || !this.Tone) return;
    const voicing = computeNextVoicing(
      resolved.pitchClasses,
      "SHELL_AND_TENSIONS",
      this.prevPadVoicing
    );
    this.prevPadVoicing = voicing;

    this.padSynth.releaseAll(time);

    const freqs = voicing.map((m) => this.Tone!.Frequency(m, "midi").toFrequency());
    const vel = Math.max(0.48, Math.min(0.72, 0.48 + energy * 0.24));
    this.padSynth.triggerAttackRelease(freqs, Math.max(0.25, durationSec * 0.98), time, vel);
  }

  public async play(startFromChordSeqIndex?: number): Promise<void> {
    await this.init();
    if (!this.Tone) return;
    await this.Tone.start();
    if (this.Tone.getContext().state !== "running") {
      await this.Tone.getContext().resume();
    }

    if (startFromChordSeqIndex !== undefined) {
      this.seekToChord(startFromChordSeqIndex, true);
    }

    if (this.isPlaying) return;

    this.isPlaying = true;
    const shouldCountIn =
      this.config.countInBars > 0 &&
      this.stepCursor === 0 &&
      startFromChordSeqIndex === undefined;
    this.isCountingIn = shouldCountIn;
    this.countInStepCursor = 0;
    this.lastChordSeqIndex = -1;
    this.voiceGuide.reset();

    this.rescheduleLoop();
    const transport = this.Tone.getTransport();
    if (transport.state !== "started") {
      transport.start("+0.05");
    }
  }

  public pause(): void {
    if (!this.Tone) return;
    this.isPlaying = false;
    this.isCountingIn = false;
    this.voiceGuide.cancel();
    this.Tone.getTransport().pause();
    this.padSynth?.releaseAll();
    this.compingSynth?.releaseAll();
    this.onStateChange({
      isPlaying: false,
      isCountingIn: false,
      countInBeat: 0,
      currentBeat: 0,
      currentBar: Math.floor(
        (this.stepCursor / this.getStepsPerBeat()) / this.getBeatsPerBar()
      ),
      activeChordIndex: this.lastChordSeqIndex,
    });
  }

  public stop(): void {
    if (!this.Tone) return;
    this.isPlaying = false;
    this.isCountingIn = false;
    this.stepCursor = 0;
    this.countInStepCursor = 0;
    this.lastChordSeqIndex = -1;
    this.prevCompingVoicing = null;
    this.prevPadVoicing = null;
    this.rng = createSeededRng(this.seed);
    this.voiceGuide.reset();

    const transport = this.Tone.getTransport();
    transport.stop();
    if (this.repeatEventId !== null) {
      transport.clear(this.repeatEventId);
      this.repeatEventId = null;
    }
    this.padSynth?.releaseAll();
    this.compingSynth?.releaseAll();

    this.onStateChange({
      isPlaying: false,
      isCountingIn: false,
      countInBeat: 0,
      currentBeat: 0,
      currentBar: 0,
      activeChordIndex: -1,
    });
  }

  public seekToChord(seqIndex: number, keepPlaying = false): void {
    const ev = this.timeline.events.find((e) => e.seqIndex === seqIndex);
    if (!ev) return;

    const { startBeat } = this.getLoopBounds();
    const relativeBeat = Math.max(0, ev.startBeat - startBeat);
    this.stepCursor = Math.round(relativeBeat * this.getStepsPerBeat());
    this.isCountingIn = false;
    this.lastChordSeqIndex = -1;
    this.voiceGuide.reset();

    if (!keepPlaying && !this.isPlaying) {
      this.onStateChange({
        isPlaying: false,
        isCountingIn: false,
        countInBeat: 0,
        currentBeat: ev.startBeat % this.getBeatsPerBar(),
        currentBar: Math.floor(ev.startBeat / this.getBeatsPerBar()),
        activeChordIndex: ev.seqIndex,
      });
    }
  }

  public dispose(): void {
    try {
      this.stop();
    } catch {
      // Ignore teardown errors
    }

    this.voiceGuide.cancel();
    this.drumKit?.dispose();
    this.drumKit = null;

    const disposables = [
      this.clickHigh,
      this.clickLow,
      this.clickSub,
      this.bassSynth,
      this.padSynth,
      this.padFilter,
      this.compingSynth,
      this.compingFilter,
      this.masterGain,
      this.compressor,
      this.limiter,
    ];

    for (const node of disposables) {
      try {
        node?.dispose();
      } catch {
        // Ignore already-disposed nodes
      }
    }

    for (const ch of VS_CHANNEL_IDS) {
      const bus = this.buses[ch];
      try {
        bus?.volume.dispose();
        bus?.gain.dispose();
      } catch {
        // Ignore
      }
    }

    this.buses = {};
    this.initialized = false;
    this.initPromise = null;
    this.Tone = null;
  }
}
