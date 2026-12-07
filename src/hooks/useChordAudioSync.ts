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
import { extractChordFeaturesFromDbSpectrum } from "@/lib/audio/chordFeatures";
import { BeatTempoDetector } from "@/lib/audio/beatDetector";
import {
  flattenSongChords,
  SequentialChordFollower,
  type ChordOccurrence,
  type FollowerSensitivity,
} from "@/lib/audio/chordFollower";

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
  error: string | null;
  sensitivity: FollowerSensitivity;
  applyCapoOffset: boolean;
  autoFollowScroll: boolean;
  // Live DSP & ML telemetry
  detectedPitch: DetectedPitch | null;
  detectedChordLabel: string | null;
  detectedChordConfidence: number;
  rejectionReason: "single_note" | "noise" | null;
  activeNotes: string[];
  rmsLevel: number; // 0 .. 1 scaled for visual meter
  matchConfidence: number; // 0 .. 1 against expected chord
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
  const [error, setError] = useState<string | null>(null);

  const [sensitivity, setSensitivityState] =
    useState<FollowerSensitivity>("medium");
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

  // Refs for Web Audio pipeline & animation loop
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const followerRef = useRef<SequentialChordFollower | null>(null);
  const beatDetectorRef = useRef<BeatTempoDetector>(new BeatTempoDetector());
  const accidentalPrefRef = useRef<AccidentalPreference>(accidentalPreference);
  const autoFollowRef = useRef<boolean>(autoFollowScroll);
  const lastUiPaintRef = useRef<number>(0);

  accidentalPrefRef.current = accidentalPreference;
  autoFollowRef.current = autoFollowScroll;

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

  // Rebuild follower when song, transposition, or capo acoustic offset changes
  useEffect(() => {
    const follower = new SequentialChordFollower(timeline, { sensitivity });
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
    beatDetectorRef.current.reset();
    setIsListening(false);
    setIsStarting(false);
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

      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 8192;
      analyser.smoothingTimeConstant = 0.22;
      source.connect(analyser);

      streamRef.current = stream;
      audioCtxRef.current = audioCtx;
      analyserRef.current = analyser;
      beatDetectorRef.current.reset();

      const timeBuf = new Float32Array(2048);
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

        const rms = computeRms(timeBuf);
        const pitch = detectPitchYIN(timeBuf, sampleRate, {
          minRms: 0.015,
          preference: accidentalPrefRef.current,
        });
        const features = extractChordFeaturesFromDbSpectrum(
          freqBuf,
          sampleRate,
          fftSize
        );
        const beat = beatDetectorRef.current.processFrame(
          freqBuf,
          sampleRate,
          fftSize,
          rms,
          now
        );

        const step = follower.processFrame({
          features,
          pitch,
          rms,
          timestampMs: now,
          preference: accidentalPrefRef.current,
        });

        const shouldPaint =
          step.justMatchedIndex !== null || now - lastUiPaintRef.current >= 70;

        if (shouldPaint) {
          lastUiPaintRef.current = now;
          setRmsLevel(Math.min(1, rms * 10));
          setDetectedPitch(pitch);
          setDetectedChordLabel(step.mlPrediction.chordLabel);
          setDetectedChordConfidence(step.mlPrediction.confidence);
          setRejectionReason(step.mlPrediction.rejectionReason);
          setActiveNotes(
            rms >= 0.015
              ? getTopChromaNotes(
                  features.chroma,
                  accidentalPrefRef.current,
                  4,
                  0.28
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
    error,
    sensitivity,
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
    setApplyCapoOffset,
    setAutoFollowScroll,
    jumpToChord,
    resetProgress,
  };
}
