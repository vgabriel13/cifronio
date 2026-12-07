"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Mic,
  X,
  CheckCircle2,
  Volume2,
  Sliders,
  RotateCcw,
  ArrowRight,
  AlertCircle,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { computeRms, detectPitchYIN } from "@/lib/audio/pitch";
import { computeMedianBandDb } from "@/lib/audio/ambientNoise";
import { extractChordFeaturesFromDbSpectrum } from "@/lib/audio/chordFeatures";
import { buildChordTemplate } from "@/lib/audio/chordTemplates";
import {
  clearAudioCalibration,
  getAudioCalibration,
  saveAudioCalibration,
  type AudioCalibrationProfile,
  type AudioExecutionProfile,
} from "@/lib/storage/localUserStore";

interface AudioCalibrationModalProps {
  open: boolean;
  onClose: () => void;
  onSaved?: (profile: AudioCalibrationProfile | null) => void;
}

type WizardStep = "intro" | "silence" | "chords" | "summary";

const CALIBRATION_CHORDS = [
  {
    symbol: "Am",
    name: "Lá menor (Am)",
    tip: "Toque um rasgueado ou dedilhado natural de Am por ~2 segundos.",
  },
  {
    symbol: "E7",
    name: "Mi com sétima (E7)",
    tip: "Toque E7 naturalmente — isso calibra os graves (corda Mi) e a terça G# do seu microfone.",
  },
  {
    symbol: "C",
    name: "Dó maior (C)",
    tip: "Toque C normalmente para fechar o equilíbrio médio-agudo do seu instrumento.",
  },
] as const;

const PROFILE_OPTIONS: Array<{
  id: AudioExecutionProfile;
  label: string;
  desc: string;
}> = [
  {
    id: "strum",
    label: "Batida (Padrão)",
    desc: "Ideal para violão e cavaquinho com levada/palhetada.",
  },
  {
    id: "fingerstyle",
    label: "Dedilhado / Arpejo",
    desc: "Acumula notas tocadas em sequência (380ms) para formar o acorde.",
  },
  {
    id: "noisy",
    label: "Roda / Ambiente Ruidoso",
    desc: "Filtro mais rigoroso contra conversa e ruído de fundo.",
  },
];

export function AudioCalibrationModal({
  open,
  onClose,
  onSaved,
}: AudioCalibrationModalProps) {
  const [step, setStep] = useState<WizardStep>("intro");
  const [error, setError] = useState<string | null>(null);
  const [rmsMeter, setRmsMeter] = useState(0);
  const [progress, setProgress] = useState(0);
  const [chordStepIdx, setChordStepIdx] = useState(0);
  const [capturedChords, setCapturedChords] = useState<string[]>([]);
  const [executionProfile, setExecutionProfile] =
    useState<AudioExecutionProfile>("strum");
  const [existingCal, setExistingCal] = useState<AudioCalibrationProfile | null>(
    null
  );

  // Accumulated measurements during wizard
  const measuredRef = useRef({
    noiseFloorRms: 0.012,
    noiseFloorDb: -62,
    ambientChromaFloor: Array(12).fill(0) as number[],
    instrumentRmsSamples: [] as number[],
    bassRatios: [] as number[],
    centsOffsets: [] as number[],
  });

  // Web Audio refs
  const streamRef = useRef<MediaStream | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);

  const stopMic = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (ctxRef.current) {
      ctxRef.current.close().catch(() => {});
      ctxRef.current = null;
    }
    analyserRef.current = null;
    setRmsMeter(0);
  }, []);

  useEffect(() => {
    if (open) {
      const saved = getAudioCalibration();
      setExistingCal(saved);
      setExecutionProfile(saved?.executionProfile ?? "strum");
      setStep("intro");
      setError(null);
      setProgress(0);
      setChordStepIdx(0);
      setCapturedChords([]);
    } else {
      stopMic();
    }
    return () => stopMic();
  }, [open, stopMic]);

  const ensureMicReady = useCallback(async () => {
    if (analyserRef.current && ctxRef.current) {
      if (ctxRef.current.state === "suspended") {
        await ctxRef.current.resume();
      }
      return { ctx: ctxRef.current, analyser: analyserRef.current };
    }

    if (
      typeof window === "undefined" ||
      !navigator?.mediaDevices?.getUserMedia
    ) {
      throw new Error(
        "Seu navegador não suporta captura de microfone (verifique se está em HTTPS ou localhost)."
      );
    }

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

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 2400;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 8192;
    analyser.smoothingTimeConstant = 0.2;

    source.connect(highpass);
    highpass.connect(lowpass);
    lowpass.connect(analyser);

    streamRef.current = stream;
    ctxRef.current = ctx;
    analyserRef.current = analyser;
    return { ctx, analyser };
  }, []);

  // Step 1: Measure 3 seconds of ambient room silence
  const startSilenceCapture = useCallback(async () => {
    setError(null);
    setProgress(0);
    setStep("silence");

    try {
      const { ctx, analyser } = await ensureMicReady();
      const timeBuf = new Float32Array(4096);
      const freqBuf = new Float32Array(analyser.frequencyBinCount);
      const sampleRate = ctx.sampleRate;
      const fftSize = analyser.fftSize;

      const rmsList: number[] = [];
      const dbList: number[] = [];
      const chromaSum = new Float32Array(12);
      let frames = 0;

      const durationMs = 3000;
      const startedAt = performance.now();

      const loop = (now: number) => {
        if (!analyserRef.current) return;
        const elapsed = now - startedAt;
        analyser.getFloatTimeDomainData(timeBuf);
        analyser.getFloatFrequencyData(freqBuf);

        const rms = computeRms(timeBuf.subarray(timeBuf.length - 2048));
        const medDb = computeMedianBandDb(freqBuf, sampleRate, fftSize);
        const feat = extractChordFeaturesFromDbSpectrum(
          freqBuf,
          sampleRate,
          fftSize,
          { timeBuffer: timeBuf }
        );

        rmsList.push(rms);
        dbList.push(medDb);
        for (let i = 0; i < 12; i++) chromaSum[i] += feat.chroma[i];
        frames++;

        setRmsMeter(Math.min(1, rms * 12));
        setProgress(Math.min(100, Math.round((elapsed / durationMs) * 100)));

        if (elapsed >= durationMs) {
          rmsList.sort((a, b) => a - b);
          dbList.sort((a, b) => a - b);
          const p80Rms = rmsList[Math.floor(rmsList.length * 0.8)] ?? 0.012;
          const p75Db = dbList[Math.floor(dbList.length * 0.75)] ?? -62;

          measuredRef.current.noiseFloorRms = Math.max(
            0.004,
            Math.min(0.075, p80Rms)
          );
          measuredRef.current.noiseFloorDb = Math.max(-78, Math.min(-35, p75Db));
          measuredRef.current.ambientChromaFloor = Array.from(
            chromaSum,
            (v) => Number((v / Math.max(1, frames)).toFixed(4))
          );
          measuredRef.current.instrumentRmsSamples = [];
          measuredRef.current.bassRatios = [];
          measuredRef.current.centsOffsets = [];

          setChordStepIdx(0);
          setCapturedChords([]);
          setProgress(0);
          setStep("chords");
          return;
        }

        rafRef.current = requestAnimationFrame(loop);
      };

      rafRef.current = requestAnimationFrame(loop);
    } catch (err) {
      stopMic();
      setStep("intro");
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível acessar o microfone. Verifique a permissão no navegador."
      );
    }
  }, [ensureMicReady, stopMic]);

  // Step 2: Listen for each reference chord (Am, E7, C) to calibrate bass & tuning
  useEffect(() => {
    if (step !== "chords") return;
    if (chordStepIdx >= CALIBRATION_CHORDS.length) {
      stopMic();
      setStep("summary");
      return;
    }

    const analyser = analyserRef.current;
    const ctx = ctxRef.current;
    if (!analyser || !ctx) return;

    const target = CALIBRATION_CHORDS[chordStepIdx];
    const tpl = buildChordTemplate(target.symbol)!;
    const timeBuf = new Float32Array(4096);
    const freqBuf = new Float32Array(analyser.frequencyBinCount);
    const sampleRate = ctx.sampleRate;
    const fftSize = analyser.fftSize;

    const rmsGate = Math.max(0.022, measuredRef.current.noiseFloorRms * 2.5);
    let goodFrames = 0;
    const neededFrames = 14; // ~0.5–0.8s of clean strumming
    let cancelled = false;

    const loop = () => {
      if (cancelled || !analyserRef.current) return;
      analyser.getFloatTimeDomainData(timeBuf);
      analyser.getFloatFrequencyData(freqBuf);

      const recent = timeBuf.subarray(timeBuf.length - 2048);
      const rms = computeRms(recent);
      setRmsMeter(Math.min(1, rms * 10));

      if (rms >= rmsGate) {
        const feat = extractChordFeaturesFromDbSpectrum(
          freqBuf,
          sampleRate,
          fftSize,
          {
            timeBuffer: timeBuf,
            ambientNoiseFloorDb: measuredRef.current.noiseFloorDb,
          }
        );

        if (feat.activePitchCount >= 2 && feat.spectralFlatness < 0.42) {
          goodFrames++;
          measuredRef.current.instrumentRmsSamples.push(rms);

          // Measure how strongly the chord root appears in low bass vs overall chroma
          const rootBass = feat.bassChroma[tpl.rootPc] ?? 0;
          const rootChroma = feat.chroma[tpl.rootPc] ?? 0;
          if (rootChroma > 0.15) {
            measuredRef.current.bassRatios.push(rootBass / (rootChroma + 0.01));
          }

          const pitch = detectPitchYIN(recent, sampleRate, { minRms: rmsGate });
          if (pitch && pitch.clarity >= 0.78 && Math.abs(pitch.cents) <= 38) {
            measuredRef.current.centsOffsets.push(pitch.cents);
          }

          setProgress(Math.min(100, Math.round((goodFrames / neededFrames) * 100)));

          if (goodFrames >= neededFrames) {
            setCapturedChords((prev) => [...prev, target.symbol]);
            setProgress(0);
            setChordStepIdx((i) => i + 1);
            return;
          }
        }
      }

      rafRef.current = requestAnimationFrame(loop);
    };

    rafRef.current = requestAnimationFrame(loop);
    return () => {
      cancelled = true;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [step, chordStepIdx, stopMic]);

  const computeFinalProfile = (): AudioCalibrationProfile => {
    const m = measuredRef.current;
    const avgInstrumentRms =
      m.instrumentRmsSamples.length > 0
        ? m.instrumentRmsSamples.reduce((a, b) => a + b, 0) /
          m.instrumentRmsSamples.length
        : Math.max(0.08, m.noiseFloorRms * 5);

    // If bass energy came in weaker than mid chroma (common on smartphone MEMS mics), compensate gently
    const avgBassRatio =
      m.bassRatios.length > 0
        ? m.bassRatios.reduce((a, b) => a + b, 0) / m.bassRatios.length
        : 0.85;
    const bassCompensation = Number(
      Math.max(1.0, Math.min(1.75, 1.15 + Math.max(0, 0.9 - avgBassRatio) * 0.85)).toFixed(2)
    );

    const sortedCents = [...m.centsOffsets].sort((a, b) => a - b);
    const medianCents =
      sortedCents.length >= 4
        ? sortedCents[Math.floor(sortedCents.length / 2)]
        : 0;
    const tuningOffsetCents =
      Math.abs(medianCents) >= 6 ? Math.round(medianCents) : 0;

    return {
      noiseFloorRms: Number(m.noiseFloorRms.toFixed(4)),
      noiseFloorDb: Math.round(m.noiseFloorDb),
      ambientChromaFloor: m.ambientChromaFloor,
      instrumentRms: Number(avgInstrumentRms.toFixed(4)),
      bassCompensation,
      tuningOffsetCents,
      executionProfile,
      calibratedAt: new Date().toISOString(),
    };
  };

  const handleSaveProfile = () => {
    const profile = computeFinalProfile();
    saveAudioCalibration(profile);
    onSaved?.(profile);
    onClose();
  };

  const handleResetCalibration = () => {
    clearAudioCalibration();
    setExistingCal(null);
    onSaved?.(null);
    onClose();
  };

  if (!open) return null;

  const previewProfile = step === "summary" ? computeFinalProfile() : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-zinc-200 bg-white p-5 pb-7 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 sm:rounded-2xl sm:pb-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <Sliders className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-base font-bold">
                Calibração de Áudio (Opcional)
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Ajuste fino para o seu ambiente e instrumento
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar calibração"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-700 dark:text-red-300">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* STEP 0: INTRO */}
        {step === "intro" && (
          <div className="mt-4 space-y-4">
            <div className="space-y-2.5 rounded-2xl border border-zinc-200 bg-stone-50 p-3.5 text-xs text-zinc-700 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-300">
              <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                Como funciona (leva cerca de 15 segundos):
              </p>
              <ol className="list-decimal space-y-1.5 pl-4">
                <li>
                  <strong>3 segundos de silêncio:</strong> o app mede o ruído de
                  fundo do local (ventilador, ar-condicionado ou chiado do
                  microfone) para <strong>nunca marcar BPM ou acordes falsos</strong>.
                </li>
                <li>
                  <strong>3 acordes simples (Am, E7, C):</strong> ajusta o ganho
                  de graves do celular e a sensibilidade do seu instrumento (você
                  pode pular qualquer acorde se quiser).
                </li>
              </ol>
              <div className="flex items-center gap-1.5 pt-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>
                  100% local: nenhum áudio sai do seu aparelho. Você pode usar o
                  app normalmente mesmo sem calibrar.
                </span>
              </div>
            </div>

            {existingCal && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">
                <span className="flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  Dispositivo já calibrado (ruído {existingCal.noiseFloorDb} dB)
                </span>
                <button
                  type="button"
                  onClick={handleResetCalibration}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-600/30 px-2 py-1 text-[11px] font-bold hover:bg-emerald-500/15"
                >
                  <RotateCcw className="h-3 w-3" />
                  Resetar
                </button>
              </div>
            )}

            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={startSilenceCapture}
                className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white shadow-xs transition hover:bg-emerald-500 active:scale-[0.99]"
              >
                <Mic className="h-4 w-4" />
                {existingCal ? "Recalibrar agora" : "Iniciar calibração"}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="flex h-12 items-center justify-center rounded-xl border border-zinc-300 px-4 text-sm font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Agora não
              </button>
            </div>
          </div>
        )}

        {/* STEP 1: SILENCE */}
        {step === "silence" && (
          <div className="mt-5 space-y-4 text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
              <Volume2 className="h-8 w-8 animate-pulse" />
            </div>
            <div>
              <p className="text-xs font-bold tracking-wider uppercase text-emerald-600 dark:text-emerald-400">
                Passo 1 de 2 · Silêncio do ambiente
              </p>
              <h3 className="mt-1 text-lg font-bold">
                Fique em silêncio por 3 segundos
              </h3>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Não toque ainda — estamos medindo o piso de ruído natural da
                sala e do microfone.
              </p>
            </div>

            <div className="space-y-2">
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-100"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <p className="font-mono text-xs font-semibold text-zinc-500">
                Captando ruído ambiente... {progress}%
              </p>
            </div>

            {/* Live meter */}
            <div className="mx-auto flex h-8 w-36 items-end justify-center gap-1 rounded-xl bg-zinc-100 px-3 py-1.5 dark:bg-zinc-950">
              {[0.12, 0.24, 0.38, 0.54, 0.72, 0.9].map((th, i) => (
                <span
                  key={i}
                  className={`flex-1 rounded-xs transition-all ${
                    rmsMeter >= th ? "bg-emerald-500" : "bg-zinc-300 dark:bg-zinc-800"
                  }`}
                  style={{ height: `${25 + i * 15}%` }}
                />
              ))}
            </div>
          </div>
        )}

        {/* STEP 2: 3 REFERENCE CHORDS */}
        {step === "chords" && chordStepIdx < CALIBRATION_CHORDS.length && (
          <div className="mt-5 space-y-4 text-center">
            <p className="text-xs font-bold tracking-wider uppercase text-orange-600 dark:text-orange-400">
              Passo 2 de 2 · Acorde {chordStepIdx + 1} de{" "}
              {CALIBRATION_CHORDS.length}
            </p>

            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-2xl bg-orange-500/15 font-mono text-3xl font-extrabold text-orange-600 dark:text-orange-400">
              {CALIBRATION_CHORDS[chordStepIdx].symbol}
            </div>

            <div>
              <h3 className="text-lg font-bold">
                Toque {CALIBRATION_CHORDS[chordStepIdx].name}
              </h3>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                {CALIBRATION_CHORDS[chordStepIdx].tip}
              </p>
            </div>

            {/* Capture progress bar */}
            <div className="space-y-1.5">
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                <div
                  className="h-full rounded-full bg-orange-500 transition-all duration-75"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <p className="font-mono text-xs font-semibold text-zinc-500">
                {progress > 0
                  ? `Captando instrumento... ${progress}%`
                  : "Aguardando som do acorde..."}
              </p>
            </div>

            {/* Live meter */}
            <div className="mx-auto flex h-7 w-36 items-end justify-center gap-1 rounded-xl bg-zinc-100 px-3 py-1.5 dark:bg-zinc-950">
              {[0.15, 0.3, 0.45, 0.6, 0.78, 0.95].map((th, i) => (
                <span
                  key={i}
                  className={`flex-1 rounded-xs transition-all ${
                    rmsMeter >= th ? "bg-orange-500" : "bg-zinc-300 dark:bg-zinc-800"
                  }`}
                  style={{ height: `${25 + i * 15}%` }}
                />
              ))}
            </div>

            <div className="flex justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setProgress(0);
                  setChordStepIdx((i) => i + 1);
                }}
                className="inline-flex h-10 items-center gap-1 rounded-xl border border-zinc-300 px-3.5 text-xs font-semibold text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                Pular este acorde
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  stopMic();
                  setStep("summary");
                }}
                className="inline-flex h-10 items-center gap-1 rounded-xl px-3 text-xs font-semibold text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
              >
                Usar só silêncio
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: SUMMARY & EXECUTION PROFILE */}
        {step === "summary" && previewProfile && (
          <div className="mt-4 space-y-4">
            <div className="flex items-center gap-2 rounded-xl bg-emerald-500/12 px-3.5 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <Sparkles className="h-4 w-4 shrink-0" />
              <span>
                Calibração pronta!{" "}
                {capturedChords.length > 0
                  ? `Acordes medidos: ${capturedChords.join(", ")}.`
                  : "Piso de ruído ambiente calibrado."}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl border border-zinc-200 bg-stone-50 p-2.5 dark:border-zinc-800 dark:bg-zinc-950">
                <p className="text-[10px] font-semibold uppercase text-zinc-500">
                  Ruído sala
                </p>
                <p className="mt-0.5 font-mono text-sm font-extrabold">
                  {previewProfile.noiseFloorDb} dB
                </p>
              </div>
              <div className="rounded-xl border border-zinc-200 bg-stone-50 p-2.5 dark:border-zinc-800 dark:bg-zinc-950">
                <p className="text-[10px] font-semibold uppercase text-zinc-500">
                  Graves Mic
                </p>
                <p className="mt-0.5 font-mono text-sm font-extrabold text-orange-600 dark:text-orange-400">
                  {previewProfile.bassCompensation}x
                </p>
              </div>
              <div className="rounded-xl border border-zinc-200 bg-stone-50 p-2.5 dark:border-zinc-800 dark:bg-zinc-950">
                <p className="text-[10px] font-semibold uppercase text-zinc-500">
                  Afinação
                </p>
                <p className="mt-0.5 font-mono text-sm font-extrabold">
                  {previewProfile.tuningOffsetCents === 0
                    ? "440 Hz"
                    : `${previewProfile.tuningOffsetCents > 0 ? "+" : ""}${previewProfile.tuningOffsetCents}c`}
                </p>
              </div>
            </div>

            {/* Preferred execution style */}
            <div className="space-y-1.5">
              <p className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                Como você costuma tocar?
              </p>
              <div className="space-y-1.5">
                {PROFILE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setExecutionProfile(opt.id)}
                    className={`flex w-full items-start justify-between gap-2 rounded-xl border p-2.5 text-left transition ${
                      executionProfile === opt.id
                        ? "border-emerald-500 bg-emerald-500/10"
                        : "border-zinc-200 hover:border-zinc-300 dark:border-zinc-800"
                    }`}
                  >
                    <div>
                      <p className="text-xs font-bold">{opt.label}</p>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {opt.desc}
                      </p>
                    </div>
                    {executionProfile === opt.id && (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    )}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleSaveProfile}
                className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white shadow-xs transition hover:bg-emerald-500"
              >
                <CheckCircle2 className="h-4 w-4" />
                Salvar neste dispositivo
              </button>
              <button
                type="button"
                onClick={() => setStep("intro")}
                className="flex h-12 items-center justify-center rounded-xl border border-zinc-300 px-3.5 text-xs font-bold text-zinc-600 dark:border-zinc-700 dark:text-zinc-300"
              >
                Refazer
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
