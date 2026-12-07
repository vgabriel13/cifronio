"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ContentBlock } from "@/lib/types";
import {
  getAudioCalibration,
  type ScrollSpeedSetting,
} from "@/lib/storage/localUserStore";
import { computeRms } from "@/lib/audio/pitch";
import {
  AmbientNoiseTracker,
  computeMedianBandDb,
} from "@/lib/audio/ambientNoise";
import { BeatTempoDetector } from "@/lib/audio/beatDetector";
import {
  computeAdaptiveScrollPxPerSec,
  estimateSongDurationSec,
} from "@/lib/scroll/adaptiveScroll";

export interface UseDynamicBeatScrollOptions {
  blocks: ContentBlock[];
  speed: ScrollSpeedSetting;
  externalMicActive: boolean;
  externalBpm: number | null;
  externalBeatConfidence: number;
  externalIsPlaying: boolean;
}

export interface DynamicBeatScrollState {
  isScrolling: boolean;
  liveBpm: number | null;
  isListeningTempo: boolean;
  isCalibratingTempo: boolean;
  onBeatPulse: boolean;
  effectivePxPerSec: number;
  startScrolling: () => void;
  stopScrolling: () => void;
  toggleScrolling: () => void;
}

export function useDynamicBeatScroll({
  blocks,
  speed,
  externalMicActive,
  externalBpm,
  externalBeatConfidence,
  externalIsPlaying,
}: UseDynamicBeatScrollOptions): DynamicBeatScrollState {
  const [isScrolling, setIsScrolling] = useState(false);
  const [internalBpm, setInternalBpm] = useState<number | null>(null);
  const [internalConfidence, setInternalConfidence] = useState(0);
  const [internalPlaying, setInternalPlaying] = useState(false);
  const [internalCalibrating, setInternalCalibrating] = useState(false);
  const [internalMicActive, setInternalMicActive] = useState(false);
  const [onBeatPulse, setOnBeatPulse] = useState(false);
  const [effectivePxPerSec, setEffectivePxPerSec] = useState(0);

  const estimatedDurationSec = estimateSongDurationSec(blocks);
  const scrollRemainderRef = useRef(0);
  const beatCtxRef = useRef<AudioContext | null>(null);
  const beatStreamRef = useRef<MediaStream | null>(null);
  const beatAnalyserRef = useRef<AnalyserNode | null>(null);
  const beatDetectorRef = useRef<BeatTempoDetector>(new BeatTempoDetector());
  const noiseTrackerRef = useRef<AmbientNoiseTracker>(new AmbientNoiseTracker());
  const beatRafRef = useRef<number | null>(null);

  const liveParamsRef = useRef({
    speed,
    estimatedDurationSec,
    detectedBpm: externalMicActive ? externalBpm : internalBpm,
    beatConfidence: externalMicActive ? externalBeatConfidence : internalConfidence,
    isAudioPlaying: externalMicActive ? externalIsPlaying : internalPlaying,
    micBeatActive: externalMicActive || internalMicActive,
  });

  liveParamsRef.current = {
    speed,
    estimatedDurationSec,
    detectedBpm: externalMicActive ? externalBpm : internalBpm,
    beatConfidence: externalMicActive ? externalBeatConfidence : internalConfidence,
    isAudioPlaying: externalMicActive ? externalIsPlaying : internalPlaying,
    micBeatActive: externalMicActive || internalMicActive,
  };

  const stopInternalBeatMic = useCallback(() => {
    if (beatRafRef.current !== null) {
      cancelAnimationFrame(beatRafRef.current);
      beatRafRef.current = null;
    }
    if (beatStreamRef.current) {
      for (const track of beatStreamRef.current.getTracks()) {
        track.stop();
      }
      beatStreamRef.current = null;
    }
    if (beatCtxRef.current) {
      beatCtxRef.current.close().catch(() => {});
      beatCtxRef.current = null;
    }
    beatAnalyserRef.current = null;
    beatDetectorRef.current.reset();
    setInternalMicActive(false);
    setInternalCalibrating(false);
    setInternalBpm(null);
    setInternalConfidence(0);
    setInternalPlaying(false);
    setOnBeatPulse(false);
  }, []);

  const startInternalBeatMic = useCallback(async () => {
    if (
      externalMicActive ||
      beatStreamRef.current ||
      typeof window === "undefined" ||
      !navigator?.mediaDevices?.getUserMedia
    ) {
      return;
    }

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
      const ctx = new AudioCtx();
      if (ctx.state === "suspended") await ctx.resume();

      const source = ctx.createMediaStreamSource(stream);
      const highpass = ctx.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.value = 68;
      highpass.Q.value = 0.7;

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.value = 2200;
      lowpass.Q.value = 0.7;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.15;

      source.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(analyser);

      const savedCal = getAudioCalibration();
      noiseTrackerRef.current = new AmbientNoiseTracker({
        calibration: savedCal,
        snrMultiplier: savedCal?.executionProfile === "noisy" ? 3.2 : 2.6,
      });
      beatDetectorRef.current = new BeatTempoDetector({
        noiseFloorRms: savedCal?.noiseFloorRms ?? 0.012,
        snrMultiplier: savedCal?.executionProfile === "noisy" ? 3.2 : 2.6,
      });

      beatStreamRef.current = stream;
      beatCtxRef.current = ctx;
      beatAnalyserRef.current = analyser;
      setInternalMicActive(true);

      const timeBuf = new Float32Array(1024);
      const freqBuf = new Float32Array(analyser.frequencyBinCount);
      const sampleRate = ctx.sampleRate;
      const fftSize = analyser.fftSize;
      let lastPaint = 0;

      const loop = (now: number) => {
        const an = beatAnalyserRef.current;
        if (!an) return;
        an.getFloatTimeDomainData(timeBuf);
        an.getFloatFrequencyData(freqBuf);
        const rms = computeRms(timeBuf);
        const medianDb = computeMedianBandDb(freqBuf, sampleRate, fftSize);
        const noiseSnap = noiseTrackerRef.current.observe(rms, medianDb, now);

        const est = beatDetectorRef.current.processFrame(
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

        if (est.onBeatPulse || now - lastPaint >= 120) {
          lastPaint = now;
          setInternalBpm(est.bpm);
          setInternalConfidence(est.confidence);
          setInternalPlaying(est.isPlaying);
          setInternalCalibrating(est.isCalibrating);
          setOnBeatPulse(est.onBeatPulse);
        }

        beatRafRef.current = requestAnimationFrame(loop);
      };

      beatRafRef.current = requestAnimationFrame(loop);
    } catch {
      setInternalMicActive(false);
    }
  }, [externalMicActive]);

  useEffect(() => {
    if (isScrolling && speed === "dynamic" && !externalMicActive) {
      void startInternalBeatMic();
    } else {
      stopInternalBeatMic();
    }
  }, [
    isScrolling,
    speed,
    externalMicActive,
    startInternalBeatMic,
    stopInternalBeatMic,
  ]);

  useEffect(() => {
    return () => {
      stopInternalBeatMic();
    };
  }, [stopInternalBeatMic]);

  useEffect(() => {
    if (!isScrolling) {
      setEffectivePxPerSec(0);
      return;
    }

    let rafId = 0;
    let lastTime = performance.now();
    let lastSpeedPaint = 0;
    scrollRemainderRef.current = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      const scrollableHeightPx = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight
      );
      const p = liveParamsRef.current;
      const pxPerSec = computeAdaptiveScrollPxPerSec({
        speed: p.speed,
        scrollableHeightPx,
        estimatedDurationSec: p.estimatedDurationSec,
        detectedBpm: p.detectedBpm,
        beatConfidence: p.beatConfidence,
        isAudioPlaying: p.isAudioPlaying,
        micBeatActive: p.micBeatActive,
      });

      if (now - lastSpeedPaint > 350) {
        lastSpeedPaint = now;
        setEffectivePxPerSec(Math.round(pxPerSec));
      }

      scrollRemainderRef.current += pxPerSec * dt;

      if (scrollRemainderRef.current >= 1) {
        const step = Math.floor(scrollRemainderRef.current);
        scrollRemainderRef.current -= step;
        window.scrollBy(0, step);

        const reachedBottom =
          window.innerHeight + window.scrollY >=
          document.documentElement.scrollHeight - 2;
        if (reachedBottom) {
          setIsScrolling(false);
          return;
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isScrolling]);

  const startScrolling = useCallback(() => setIsScrolling(true), []);
  const stopScrolling = useCallback(() => {
    setIsScrolling(false);
    stopInternalBeatMic();
  }, [stopInternalBeatMic]);
  const toggleScrolling = useCallback(() => {
    setIsScrolling((prev) => {
      if (prev) stopInternalBeatMic();
      return !prev;
    });
  }, [stopInternalBeatMic]);

  const liveBpm = externalMicActive ? externalBpm : internalBpm;
  const isListeningTempo =
    isScrolling && speed === "dynamic" && (externalMicActive || internalMicActive);

  return {
    isScrolling,
    liveBpm,
    isListeningTempo,
    isCalibratingTempo: internalCalibrating,
    onBeatPulse,
    effectivePxPerSec,
    startScrolling,
    stopScrolling,
    toggleScrolling,
  };
}
