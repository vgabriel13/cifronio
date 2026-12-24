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

const EPS = 0.001;

function matchesStep(targetBeats: number[], barBeat: number, tolerance = 0.02): boolean {
  for (let i = 0; i < targetBeats.length; i++) {
    if (Math.abs(targetBeats[i] - barBeat) <= tolerance) return true;
  }
  return false;
}

/**
 * Pure client-side procedural backing track engine powered by Tone.js.
 * Uses dynamic `import("tone")` so Next.js SSR never imports Web Audio modules.
 * All instruments are 100% synthesized (0 KB external audio samples).
 */
export class VsEngine {
  private Tone: ToneModule | null = null;
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  private masterGain: import("tone").Gain | null = null;
  private compressor: import("tone").Compressor | null = null;
  private limiter: import("tone").Limiter | null = null;
  private buses: Partial<Record<VsChannelId, ChannelBus>> = {};

  // Level 1: Metronome
  private clickHigh: import("tone").MembraneSynth | null = null;
  private clickLow: import("tone").MembraneSynth | null = null;
  private clickSub: import("tone").MembraneSynth | null = null;

  // Level 2: Drums
  private kick: import("tone").MembraneSynth | null = null;
  private snare: import("tone").NoiseSynth | null = null;
  private snareBody: import("tone").MembraneSynth | null = null;
  private snareFilter: import("tone").Filter | null = null;
  private rimshot: import("tone").MembraneSynth | null = null;
  private hihatClosed: import("tone").MetalSynth | null = null;
  private hihatOpen: import("tone").MetalSynth | null = null;
  private crash: import("tone").MetalSynth | null = null;

  // Level 3: Bass + Pad
  private bassSynth: import("tone").MonoSynth | null = null;
  private padSynth: import("tone").PolySynth | null = null;
  private padFilter: import("tone").Filter | null = null;

  // Level 4: Comping (Piano / Acoustic Guitar)
  private compingSynth: import("tone").PolySynth | null = null;
  private compingFilter: import("tone").Filter | null = null;
  private currentCompingInstrument: SongVsConfig["compingInstrument"] | null = null;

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
  private scheduledSubdivision: SongVsConfig["subdivision"] | null = null;

  private onStateChange: (state: VsPlaybackState) => void;

  constructor(
    initialConfig: SongVsConfig,
    initialTimeline: VsTimeline,
    onStateChange: (state: VsPlaybackState) => void
  ) {
    this.config = initialConfig;
    this.timeline = initialTimeline;
    this.onStateChange = onStateChange;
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

      // Level 1: Metronome (accented beat 1, regular beats, clear subdivisions)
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

      // Level 2: Synthesized Drum Kit (tuned for clarity on mobile & laptop speakers)
      this.kick = new Tone.MembraneSynth({
        pitchDecay: 0.045,
        octaves: 5,
        oscillator: { type: "sine" },
        envelope: { attack: 0.001, decay: 0.3, sustain: 0.01, release: 0.14 },
      }).connect(this.buses.drums!.volume);

      this.snareFilter = new Tone.Filter({
        type: "highpass",
        frequency: 850,
        Q: 0.6,
      }).connect(this.buses.drums!.volume);

      this.snare = new Tone.NoiseSynth({
        noise: { type: "white" },
        envelope: { attack: 0.001, decay: 0.15, sustain: 0, release: 0.07 },
      }).connect(this.snareFilter);

      this.snareBody = new Tone.MembraneSynth({
        pitchDecay: 0.02,
        octaves: 2,
        oscillator: { type: "triangle" },
        envelope: { attack: 0.001, decay: 0.11, sustain: 0, release: 0.05 },
      }).connect(this.buses.drums!.volume);

      this.rimshot = new Tone.MembraneSynth({
        pitchDecay: 0.012,
        octaves: 2.2,
        oscillator: { type: "triangle" },
        envelope: { attack: 0.001, decay: 0.055, sustain: 0, release: 0.025 },
      }).connect(this.buses.drums!.volume);

      this.hihatClosed = new Tone.MetalSynth({
        envelope: { attack: 0.001, decay: 0.05, release: 0.015 },
        harmonicity: 5.1,
        modulationIndex: 32,
        resonance: 4200,
        octaves: 1.4,
      }).connect(this.buses.drums!.volume);
      this.hihatClosed.frequency.value = 320;

      this.hihatOpen = new Tone.MetalSynth({
        envelope: { attack: 0.001, decay: 0.25, release: 0.09 },
        harmonicity: 5.1,
        modulationIndex: 32,
        resonance: 3800,
        octaves: 1.4,
      }).connect(this.buses.drums!.volume);
      this.hihatOpen.frequency.value = 280;

      this.crash = new Tone.MetalSynth({
        envelope: { attack: 0.002, decay: 0.95, release: 0.35 },
        harmonicity: 5.4,
        modulationIndex: 28,
        resonance: 3200,
        octaves: 1.6,
      }).connect(this.buses.drums!.volume);
      this.crash.frequency.value = 240;

      // Level 3: Bass (sawtooth with warm lowpass for audible mid harmonics on small speakers) + Pad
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

      // Level 4: Comping Synth
      this.compingFilter = new Tone.Filter({
        type: "lowpass",
        frequency: 3200,
        Q: 0.5,
      }).connect(this.buses.comping!.volume);

      this.compingSynth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: "triangle" },
        envelope: { attack: 0.008, decay: 0.35, sustain: 0.2, release: 0.45 },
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
    if (!this.Tone || !this.initialized) return;
    this.Tone.getTransport().bpm.rampTo(Math.max(40, Math.min(220, bpm)), 0.05);
  }

  public setSemitones(semitones: number): void {
    this.semitones = semitones;
    // Force pad refresh on next chord boundary without interrupting playback
    this.lastChordSeqIndex = -1;
  }

  public setTimeline(timeline: VsTimeline): void {
    this.timeline = timeline;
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
    this.scheduledSubdivision = subdivision;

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

  private onTick(time: number): void {
    if (!this.Tone || !this.isPlaying) return;

    const stepsPerBeat = this.getStepsPerBeat();
    const beatsPerBar = this.getBeatsPerBar();
    const stepDurationSec = 60 / Math.max(40, this.config.bpm) / stepsPerBeat;
    const beatDurationSec = 60 / Math.max(40, this.config.bpm);

    // 1. Handle Count-In phase before music starts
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

    // 2. Main Timeline Loop
    const { startBeat, endBeat } = this.getLoopBounds();
    const loopLengthBeats = Math.max(beatsPerBar, endBeat - startBeat);
    const totalLoopSteps = Math.max(1, Math.round(loopLengthBeats * stepsPerBeat));

    const wrappedStep = this.stepCursor % totalLoopSteps;
    const relativeBeat = wrappedStep / stepsPerBeat;
    const absBeat = startBeat + relativeBeat;
    const barIndex = Math.floor(absBeat / beatsPerBar);
    const barBeat = absBeat % beatsPerBar;
    const stepInBeat = wrappedStep % stepsPerBeat;
    const isWholeBeat = stepInBeat === 0;

    // Normalize style pattern beat to 4-beat style grid when in 2/4, 3/4, or 6/8
    const style = getStyleById(this.config.styleId);
    const isFillBar =
      (barIndex + 1) % 4 === 0 || this.isTransitionToHigherEnergy(barIndex, beatsPerBar);
    const drumPattern = isFillBar ? style.patterns.fill : style.patterns.drums;

    const event = findChordEventAtBeat(this.timeline, absBeat);
    const energy = event?.energy ?? 0.6;

    // Level 1: Metronome Click & Subdivisions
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

    // Only trigger style instruments on 16th-aligned beats (or whole beats in triplet mode)
    const patternBeat =
      this.config.subdivision === "triplet"
        ? isWholeBeat
          ? barBeat
          : -1
        : barBeat;

    if (patternBeat >= 0) {
      const isSectionStart =
        event && Math.abs(event.startBeat - absBeat) < 0.03 && barBeat < 0.03;

      // Level 2: Drums
      if (this.config.level >= 2) {
        try {
          if (matchesStep(drumPattern.kick, patternBeat)) {
            const h = humanizeNote(0.95, energy, 0.004);
            this.kick?.triggerAttackRelease("A1", "8n", time + Math.max(0, h.timingOffsetSec), h.velocity);
          }
          if (matchesStep(drumPattern.snare, patternBeat)) {
            const h = humanizeNote(0.9, energy, 0.006);
            const t = time + Math.max(0, h.timingOffsetSec);
            this.snare?.triggerAttackRelease("16n", t, h.velocity);
            this.snareBody?.triggerAttackRelease("D3", "16n", t, Math.min(1, h.velocity * 0.85));
          }
          if (matchesStep(drumPattern.rimshot, patternBeat)) {
            const h = humanizeNote(0.78, energy, 0.005);
            this.rimshot?.triggerAttackRelease("A4", "32n", time + Math.max(0, h.timingOffsetSec), h.velocity);
          }
          if (drumPattern.hihatOpen && matchesStep(drumPattern.hihatOpen, patternBeat)) {
            const h = humanizeNote(0.7, energy, 0.005);
            this.hihatOpen?.triggerAttackRelease(280, "8n", time + Math.max(0, h.timingOffsetSec), h.velocity);
          } else if (matchesStep(drumPattern.hihat, patternBeat)) {
            const accent = isWholeBeat ? 0.8 : 0.55;
            const h = humanizeNote(accent, energy, 0.005);
            this.hihatClosed?.triggerAttackRelease(320, "32n", time + Math.max(0, h.timingOffsetSec), h.velocity);
          }
          if (
            drumPattern.crash &&
            (isSectionStart || (barIndex === 0 && patternBeat < 0.02)) &&
            energy >= 0.78 &&
            matchesStep(drumPattern.crash, patternBeat)
          ) {
            this.crash?.triggerAttackRelease(240, "2n", time, 0.6);
          }
        } catch (err) {
          console.error("[VsEngine] Drum tick error:", err);
        }
      }

      // Resolve current & next chord notes for Levels 3 and 4
      if (this.config.level >= 3 && event) {
        try {
          const resolved = resolveChordNotes(event.symbol, this.semitones);
          if (resolved) {
            const nextEv = this.timeline.events[event.seqIndex + 1];
            const nextResolved: ResolvedChordNotes | null = nextEv
              ? resolveChordNotes(nextEv.symbol, this.semitones)
              : null;

            // Pad: sustains smoothly on chord change
            if (event.seqIndex !== this.lastChordSeqIndex) {
              this.lastChordSeqIndex = event.seqIndex;
              this.triggerPadChord(resolved, event.durationBeats * beatDurationSec, energy, time);
            }

            // Bass: follows style pattern degrees
            const bassHit = style.patterns.bass.find(
              (b) => Math.abs(b.beat - patternBeat) <= 0.02
            );
            if (bassHit) {
              const midi = resolveBassDegreeMidi(resolved, bassHit.degree, nextResolved);
              const freq = this.Tone.Frequency(midi, "midi").toFrequency();
              const dur = Math.max(stepDurationSec, bassHit.duration * beatDurationSec * 0.92);
              const h = humanizeNote(bassHit.velocity, energy, 0.005);
              this.bassSynth?.triggerAttackRelease(
                freq,
                dur,
                time + Math.max(0, h.timingOffsetSec),
                h.velocity
              );
            }

            // Level 4: Comping with voice leading & micro-strumming
            if (this.config.level >= 4) {
              const compHit = style.patterns.comping.find(
                (c) => Math.abs(c.beat - patternBeat) <= 0.02
              );
              if (compHit) {
                const voicing = computeNextVoicing(
                  resolved.pitchClasses,
                  compHit.voicing,
                  this.prevCompingVoicing
                );
                this.prevCompingVoicing = voicing;

                const dur = Math.max(0.08, compHit.duration * beatDurationSec * 0.9);
                const isStrum =
                  this.config.compingInstrument === "acoustic_guitar" ||
                  compHit.voicing === "STRUM";
                const strumStepSec = isStrum ? 0.014 : 0;

                voicing.forEach((midi, idx) => {
                  const freq = this.Tone!.Frequency(midi, "midi").toFrequency();
                  const h = humanizeNote(compHit.velocity * 0.85, energy, 0.004);
                  const noteTime = time + idx * strumStepSec + Math.max(0, h.timingOffsetSec);
                  this.compingSynth?.triggerAttackRelease(freq, dur, noteTime, h.velocity);
                });
              }
            }
          }
        } catch (err) {
          console.error("[VsEngine] Harmony tick error:", err);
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

    // Release previous chord softly to avoid voice piling on mobile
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

    const disposables = [
      this.clickHigh,
      this.clickLow,
      this.clickSub,
      this.kick,
      this.snare,
      this.snareBody,
      this.snareFilter,
      this.rimshot,
      this.hihatClosed,
      this.hihatOpen,
      this.crash,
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
