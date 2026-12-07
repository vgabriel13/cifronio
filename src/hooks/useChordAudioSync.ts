"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AccidentalPreference, ContentBlock } from "@/lib/types";
import { transposeBlocks } from "@/lib/music/transpose";
import {
  computeRms,
  detectPitchYIN,
  getTopChromaNotes,
  type DetectedPitch,
} from "@/lib/audio/pitch";
import {
  AmbientNoiseTracker,
  computeMedianBandDb,
} from "@/lib/audio/ambientNoise";
import { extractChordFeaturesFromDbSpectrum } from "@/lib/audio/chordFeatures";
import { BeatTempoDetector } from "@/lib/audio/beatDetector";
import {
  flattenSongChords,
  SequentialChordFollower,
  type ChordOccurrence,
  type FollowerSensitivity,
} from "@/lib/audio/chordFollower";
import {
  getAudioCalibration,
  getGlobalViewerPrefs,
  saveGlobalViewerPrefs,
  type AudioExecutionProfile,
} from "@/lib/storage/localUserStore";

export interface UseChordAudioSyncOptions {
  blocks: ContentBlock[];
  semitones: number;
  capo: number;
  accidentalPreference: AccidentalPreference;
}

export interface ChordAudioSyncState {
  isSupported: boolean;
  isListening: boolean;
  isStarting: boolean;
  isCalibrating: boolean;
  hasSavedCalibration: boolean;
  error: string | null;
  sensitivity: FollowerSensitivity;
  executionProfile: AudioExecutionProfile;
  applyCapoOffset: boolean;
  autoFollowScroll: boolean;
  // Live DSP & ML telemetry
  detectedPitch: DetectedPitch | null;
  detectedChordLabel: string | null;
  detectedChordConfidence: number;
  rejectionReason: "single_note" | "noise" | null;
  activeNotes: string[];
  rmsLevel: number;
  matchConfidence: number;
  // Live rhythm telemetry (shared with dynamic scroll)
  detectedBpm: number | null;
  beatConfidence: number;
  isAudioPlaying: boolean;
  // Sequential follower state
  timeline: ChordOccurrence[];
  activeChordIndex: number;
  matchedIndices: Set<number>;
  accuracyPercent: number;
  expectedChord: string | null;
  // Actions
  startListening: () => Promise<void>;
  stopListening: () => void;
  toggleListening: () => Promise<void>;
  setSensitivity: (s: FollowerSensitivity) => void;
  setExecutionProfile: (p: AudioExecutionProfile) => void;
  setApplyCapoOffset: (v: boolean) => void;
  setAutoFollowScroll: (v: boolean) => void;
  jumpToChord: (seqIndex: number) => void;
  resetProgress: () => void;
}

export function useChordAudioSync({
  blocks,
  semitones,
  capo,
  accidentalPreference,
}: UseChordAudioSyncOptions): ChordAudioSyncState {
  const [isSupported, setIsSupported] = useState(true);
  const [isListening, setIsListening] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [isCalibrating, setIsCalibrating] = useState(false);
  const [hasSavedCalibration, setHasSavedCalibration] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sensitivity, setSensitivityState] =
    useState<FollowerSensitivity>("medium");
  const [executionProfile, setExecutionProfileState] =
    useState<AudioExecutionProfile>("strum");
  const [applyCapoOffset, setApplyCapoOffset] = useState<boolean>(capo > 0);
  const [autoFollowScroll, setAutoFollowScroll] = useState<boolean>(true);

  const [detectedPitch, setDetectedPitch] = useState<DetectedPitch | null>(
    null
  );
  const [detectedChordLabel, setDetectedChordLabel] = useState<string | null>(
    null
  );
  const [detectedChordConfidence, setDetectedChordConfidence] =
    useState<number>(0);
  const [rejectionReason, setRejectionReason] = useState<
    "single_note" | "noise" | null
  >(null);
  const [activeNotes, setActiveNotes] = useState<string[]>([]);
  const [rmsLevel, setRmsLevel] = useState<number>(0);
  const [matchConfidence, setMatchConfidence] = useState<number>(0);

  const [detectedBpm, setDetectedBpm] = useState<number | null>(null);
  const [beatConfidence, setBeatConfidence] = useState<number>(0);
  const [isAudioPlaying, setIsAudioPlaying] = useState<boolean>(false);

  const [activeChordIndex, setActiveChordIndex] = useState<number>(0);
  const [matchedIndices, setMatchedIndices] = useState<Set<number>>(
    () => new Set()
  );
  const [accuracyPercent, setAccuracyPercent] = useState<number>(0);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const followerRef = useRef<SequentialChordFollower | null>(null);
  const beatDetectorRef = useRef<BeatTempoDetector>(new BeatTempoDetector());
  const noiseTrackerRef = useRef<AmbientNoiseTracker>(new AmbientNoiseTracker());
  const prevChromaRef = useRef<Float32Array | null>(null);
  const accidentalPrefRef = useRef<AccidentalPreference>(accidentalPreference);
  const autoFollowRef = useRef<boolean>(autoFollowScroll);
  const executionProfileRef = useRef<AudioExecutionProfile>(executionProfile);
  const lastUiPaintRef = useRef<number>(0);

  accidentalPrefRef.current = accidentalPreference;
  autoFollowRef.current = autoFollowScroll;
  executionProfileRef.current = executionProfile;

  useEffect(() => {
    const supported =
      typeof window !== "undefined" &&
      Boolean(navigator?.mediaDevices?.getUserMedia) &&
      Boolean(
        window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext
      );
    setIsSupported(supported);

    const cal = getAudioCalibration();
    setHasSavedCalibration(Boolean(cal));
    const prefs = getGlobalViewerPrefs();
    const initialProfile =
      prefs.executionProfile ?? cal?.executionProfile ?? "strum";
    setExecutionProfileState(initialProfile);
  }, []);

  useEffect(() => {
    setApplyCapoOffset(capo > 0);
  }, [capo]);

  const transposedBlocks = useMemo(
    () => transposeBlocks(blocks, semitones, accidentalPreference),
    [blocks, semitones, accidentalPreference]
  );

  const acousticOffset = applyCapoOffset ? capo : 0;

  const timeline = useMemo(
    () => flattenSongChords(transposedBlocks, acousticOffset),
    [transposedBlocks, acousticOffset]
  );

  useEffect(() => {
    const follower = new SequentialChordFollower(timeline, {
      sensitivity,
      executionProfile: executionProfileRef.current,
    });
    followerRef.current = follower;
    setActiveChordIndex(0);
    setMatchedIndices(new Set());
    setAccuracyPercent(0);
    setMatchConfidence(0);
  }, [timeline]); // eslint-disable-line react-hooks/exhaustive-deps

  const setSensitivity = useCallback((next: FollowerSensitivity) => {
    setSensitivityState(next);
    followerRef.current?.setSensitivity(next);
  }, []);

  const setExecutionProfile = useCallback((next: AudioExecutionProfile) => {
    setExecutionProfileState(next);
    followerRef.current?.setExecutionProfile(next);
    noiseTrackerRef.current.setSnrMultiplier(next === "noisy" ? 3.2 : 2.5);
    saveGlobalViewerPrefs({ executionProfile: next });
  }, []);

  const scrollToChordElement = useCallback((seqIndex: number) => {
    if (!autoFollowRef.current || typeof document === "undefined") return;
    const el = document.querySelector<HTMLElement>(
      `[data-chord-seq="${seqIndex}"]`
    );
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const viewportH = window.innerHeight;
    if (rect.top < 120 || rect.bottom > viewportH - 130) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, []);

  const stopListening = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }

    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }

    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }

    analyserRef.current = null;
    prevChromaRef.current = null;
    beatDetectorRef.current.reset();
    setIsListening(false);
    setIsStarting(false);
    setIsCalibrating(false);
    setRmsLevel(0);
    setDetectedPitch(null);
    setDetectedChordLabel(null);
    setDetectedChordConfidence(0);
    setRejectionReason(null);
    setActiveNotes([]);
    setMatchConfidence(0);
    setDetectedBpm(null);
    setBeatConfidence(0);
    setIsAudioPlaying(false);
  }, []);

  useEffect(() => {
    return () => {
      stopListening();
    };
  }, [stopListening]);

  const startListening = useCallback(async () => {
    if (isListening || isStarting) return;
    setError(null);

    if (!isSupported) {
      setError(
        "Seu navegador não suporta captura de áudio via Web Audio API (ou a página não está em HTTPS/localhost)."
      );
      return;
    }

    setIsStarting(true);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        video: false,
      });

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;

      const audioCtx = new AudioCtx();
      if (audioCtx.state === "suspended") {
        await audioCtx.resume();
      }

      // Bandpass front-end: removes 50/60Hz mains hum & high-frequency mic hiss before FFT
      const source = audioCtx.createMediaStreamSource(stream);
      const highpass = audioCtx.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.value = 68;
      highpass.Q.value = 0.7;

      const lowpass = audioCtx.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.value = 2400;
      lowpass.Q.value = 0.7;

      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 8192;
      analyser.smoothingTimeConstant = 0.18;

      source.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(analyser);

      const savedCal = getAudioCalibration();
      setHasSavedCalibration(Boolean(savedCal));
      noiseTrackerRef.current = new AmbientNoiseTracker({
        calibration: savedCal,
        snrMultiplier: executionProfileRef.current === "noisy" ? 3.2 : 2.5,
      });
      beatDetectorRef.current = new BeatTempoDetector({
        noiseFloorRms: savedCal?.noiseFloorRms ?? 0.012,
        snrMultiplier: executionProfileRef.current === "noisy" ? 3.2 : 2.6,
      });
      prevChromaRef.current = null;

      streamRef.current = stream;
      audioCtxRef.current = audioCtx;
      analyserRef.current = analyser;

      // 4096-sample time window enables sharp Goertzel CQT bass resolution (E2 vs F2!)
      const timeBuf = new Float32Array(4096);
      const freqBuf = new Float32Array(analyser.frequencyBinCount);
      const sampleRate = audioCtx.sampleRate;
      const fftSize = analyser.fftSize;

      setIsListening(true);
      setIsStarting(false);

      const loop = (now: number) => {
        const activeAnalyser = analyserRef.current;
        const follower = followerRef.current;
        if (!activeAnalyser || !follower) return;

        activeAnalyser.getFloatTimeDomainData(timeBuf);
        activeAnalyser.getFloatFrequencyData(freqBuf);

        const recentTime = timeBuf.subarray(timeBuf.length - 2048);
        const rms = computeRms(recentTime);
        const medianDb = computeMedianBandDb(freqBuf, sampleRate, fftSize);
        const noiseSnap = noiseTrackerRef.current.observe(rms, medianDb, now);
        const dynamicRmsGate = noiseTrackerRef.current.getEffectiveRmsGate(
          executionProfileRef.current === "noisy" ? 0.026 : 0.018
        );

        const beat = beatDetectorRef.current.processFrame(
          freqBuf,
          sampleRate,
          fftSize,
          rms,
          now,
          {
            noiseFloorRms: noiseSnap.noiseFloorRms,
            isCalibrating: noiseSnap.isCalibrating,
          }
        );

        const pitch = noiseSnap.isCalibrating
          ? null
          : detectPitchYIN(recentTime, sampleRate, {
              minRms: dynamicRmsGate,
              preference: accidentalPrefRef.current,
            });

        const features = extractChordFeaturesFromDbSpectrum(
          freqBuf,
          sampleRate,
          fftSize,
          {
            timeBuffer: timeBuf,
            prevChroma: prevChromaRef.current,
            bassCompensation: noiseSnap.bassCompensation,
            tuningOffsetCents: noiseSnap.tuningOffsetCents,
            ambientNoiseFloorDb: noiseSnap.noiseFloorDb,
            ambientChromaFloor: noiseSnap.ambientChromaFloor,
          }
        );

        if (rms >= dynamicRmsGate) {
          prevChromaRef.current = features.chroma;
        }

        const step = noiseSnap.isCalibrating
          ? {
              activeIndex: follower.getActiveIndex(),
              matchedIndices: follower.getMatchedIndices(),
              justMatchedIndex: null,
              currentScore: 0,
              isCurrentMatching: false,
              accuracyPercent: 0,
              mlPrediction: {
                chordLabel: null,
                rootPc: null,
                qualityClass: "non_chord" as const,
                confidence: 0,
                singleNoteProb: 0,
                nonChordProb: 1,
                rejectionReason: "noise" as const,
                probsByRoot: new Float32Array(12 * 8),
              },
            }
          : follower.processFrame({
              features,
              pitch,
              rms,
              timestampMs: now,
              preference: accidentalPrefRef.current,
              dynamicRmsGate,
            });

        const shouldPaint =
          step.justMatchedIndex !== null || now - lastUiPaintRef.current >= 70;

        if (shouldPaint) {
          lastUiPaintRef.current = now;
          setIsCalibrating(noiseSnap.isCalibrating);
          setRmsLevel(Math.min(1, rms * 10));
          setDetectedPitch(pitch);
          setDetectedChordLabel(step.mlPrediction.chordLabel);
          setDetectedChordConfidence(step.mlPrediction.confidence);
          setRejectionReason(step.mlPrediction.rejectionReason);
          setActiveNotes(
            !noiseSnap.isCalibrating && rms >= dynamicRmsGate
              ? getTopChromaNotes(
                  features.chroma,
                  accidentalPrefRef.current,
                  4,
                  0.26
                )
              : []
          );
          setMatchConfidence(step.currentScore);
          setDetectedBpm(beat.bpm);
          setBeatConfidence(beat.confidence);
          setIsAudioPlaying(beat.isPlaying);

          if (step.justMatchedIndex !== null) {
            setActiveChordIndex(step.activeIndex);
            setMatchedIndices(step.matchedIndices);
            setAccuracyPercent(step.accuracyPercent);
            scrollToChordElement(step.activeIndex);
          }
        }

        rafIdRef.current = requestAnimationFrame(loop);
      };

      rafIdRef.current = requestAnimationFrame(loop);
    } catch (err) {
      stopListening();
      const domErr = err as DOMException;
      if (
        domErr?.name === "NotAllowedError" ||
        domErr?.name === "PermissionDeniedError"
      ) {
        setError(
          "Permissão de microfone negada. Autorize o microfone nas configurações do navegador para ativar o reconhecimento."
        );
      } else if (domErr?.name === "NotFoundError") {
        setError("Nenhum microfone foi encontrado neste dispositivo.");
      } else {
        setError(
          "Não foi possível iniciar o microfone. Verifique se a página está em HTTPS ou localhost."
        );
      }
    }
  }, [isListening, isStarting, isSupported, scrollToChordElement, stopListening]);

  const toggleListening = useCallback(async () => {
    if (isListening || isStarting) {
      stopListening();
    } else {
      await startListening();
    }
  }, [isListening, isStarting, startListening, stopListening]);

  const jumpToChord = useCallback((seqIndex: number) => {
    const follower = followerRef.current;
    if (!follower) return;
    follower.jumpTo(seqIndex);
    setActiveChordIndex(follower.getActiveIndex());
    setMatchConfidence(0);
  }, []);

  const resetProgress = useCallback(() => {
    const follower = followerRef.current;
    if (!follower) return;
    follower.reset();
    prevChromaRef.current = null;
    setActiveChordIndex(0);
    setMatchedIndices(new Set());
    setAccuracyPercent(0);
    setMatchConfidence(0);
  }, []);

  const expectedChord =
    activeChordIndex < timeline.length
      ? timeline[activeChordIndex].chord
      : null;

  return {
    isSupported,
    isListening,
    isStarting,
    isCalibrating,
    hasSavedCalibration,
    error,
    sensitivity,
    executionProfile,
    applyCapoOffset,
    autoFollowScroll,
    detectedPitch,
    detectedChordLabel,
    detectedChordConfidence,
    rejectionReason,
    activeNotes,
    rmsLevel,
    matchConfidence,
    detectedBpm,
    beatConfidence,
    isAudioPlaying,
    timeline,
    activeChordIndex,
    matchedIndices,
    accuracyPercent,
    expectedChord,
    startListening,
    stopListening,
    toggleListening,
    setSensitivity,
    setExecutionProfile,
    setApplyCapoOffset,
    setAutoFollowScroll,
    jumpToChord,
    resetProgress,
  };
}
