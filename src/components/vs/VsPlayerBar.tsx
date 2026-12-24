"use client";

import React from "react";
import {
  Play,
  Pause,
  Square,
  Minus,
  Plus,
  SlidersHorizontal,
  X,
  Loader2,
  Repeat,
} from "lucide-react";
import type { VsPlayerState } from "@/hooks/useVsPlayer";
import type { VsAssistanceLevel } from "@/lib/vs/types";

interface VsPlayerBarProps {
  vs: VsPlayerState;
  activeChordLabel: string | null;
}

const LEVEL_TITLES: Record<VsAssistanceLevel, string> = {
  1: "Metrônomo",
  2: "Bateria",
  3: "Baixo+Pad",
  4: "Full VS",
};

export function VsPlayerBar({ vs, activeChordLabel }: VsPlayerBarProps) {
  if (!vs.isEnabled) return null;

  const beatsPerBar = vs.config.timeSignature[0] || 4;
  const activeBeat = vs.isPlaying ? vs.currentBeat % beatsPerBar : -1;

  return (
    <div className="border-t border-violet-500/30 bg-violet-50/95 px-2.5 py-2 backdrop-blur-md dark:bg-violet-950/85">
      <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2">
        {/* Left: Play/Pause + Stop + Beat LEDs */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={vs.togglePlay}
            disabled={vs.isStarting}
            aria-label={vs.isPlaying ? "Pausar VS" : "Tocar VS"}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-600 text-white shadow-xs transition hover:bg-violet-500 active:scale-95 disabled:opacity-60"
          >
            {vs.isStarting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : vs.isPlaying ? (
              <Pause className="h-4 w-4 fill-current" />
            ) : (
              <Play className="h-4 w-4 fill-current pl-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={vs.stop}
            aria-label="Parar e voltar ao início"
            className="flex h-9 w-8 shrink-0 items-center justify-center rounded-xl border border-violet-300/80 bg-white/80 text-violet-700 transition hover:bg-violet-100 active:scale-95 dark:border-violet-700 dark:bg-violet-900/60 dark:text-violet-200"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
          </button>

          {/* Beat LEDs / Count-in indicator */}
          <div className="flex items-center gap-1 px-1" aria-label="Tempos do compasso">
            {Array.from({ length: beatsPerBar }).map((_, idx) => {
              const isCurrent = activeBeat === idx;
              const isAccent = idx === 0;
              return (
                <span
                  key={idx}
                  className={`rounded-full transition-all ${
                    isCurrent
                      ? vs.isCountingIn
                        ? "h-2.5 w-2.5 bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.8)]"
                        : isAccent
                          ? "h-2.5 w-2.5 bg-violet-600 shadow-[0_0_8px_rgba(124,58,237,0.8)] dark:bg-violet-300"
                          : "h-2.5 w-2.5 bg-emerald-500"
                      : "h-2 w-2 bg-violet-300/70 dark:bg-violet-800"
                  }`}
                />
              );
            })}
          </div>

          {vs.isCountingIn ? (
            <span className="rounded-md bg-amber-500/20 px-1.5 py-0.5 font-mono text-[11px] font-bold text-amber-800 dark:text-amber-300">
              {vs.countInBeat}
            </span>
          ) : activeChordLabel ? (
            <span className="hidden rounded-md bg-violet-600/15 px-1.5 py-0.5 font-mono text-[11px] font-bold text-violet-800 sm:inline-block dark:bg-violet-400/20 dark:text-violet-200">
              {activeChordLabel}
            </span>
          ) : null}

          {vs.loopSectionId && (
            <span
              title="Loop de seção ativo"
              className="hidden items-center gap-0.5 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 sm:inline-flex dark:text-emerald-300"
            >
              <Repeat className="h-3 w-3" />
              Loop
            </span>
          )}
        </div>

        {/* Center: Assistance Levels 1..4 */}
        <div
          role="group"
          aria-label="Nível de assistência do VS"
          className="flex h-9 items-center rounded-xl border border-violet-300/80 bg-white/80 p-0.5 dark:border-violet-700 dark:bg-violet-900/60"
        >
          {([1, 2, 3, 4] as VsAssistanceLevel[]).map((lvl) => {
            const active = vs.config.level === lvl;
            return (
              <button
                key={lvl}
                type="button"
                onClick={() => vs.setLevel(lvl)}
                title={`Nível ${lvl}: ${LEVEL_TITLES[lvl]}`}
                className={`h-full min-w-[28px] rounded-lg px-2 font-mono text-xs font-extrabold transition ${
                  active
                    ? "bg-violet-600 text-white shadow-xs"
                    : "text-violet-700 hover:bg-violet-100 dark:text-violet-200 dark:hover:bg-violet-800/60"
                }`}
              >
                {lvl}
              </button>
            );
          })}
        </div>

        {/* Right: BPM +/-, Customize drawer, Close VS */}
        <div className="flex items-center gap-1">
          <div className="flex h-9 items-center rounded-xl border border-violet-300/80 bg-white/80 dark:border-violet-700 dark:bg-violet-900/60">
            <button
              type="button"
              onClick={() => vs.stepBpm(-2)}
              aria-label="Diminuir BPM"
              className="flex h-full w-7 items-center justify-center rounded-l-xl text-violet-700 hover:bg-violet-100 dark:text-violet-200 dark:hover:bg-violet-800/60"
            >
              <Minus className="h-3 w-3" />
            </button>
            <span className="min-w-[44px] text-center font-mono text-[11px] font-bold text-violet-900 dark:text-violet-100">
              {vs.config.bpm}
            </span>
            <button
              type="button"
              onClick={() => vs.stepBpm(2)}
              aria-label="Aumentar BPM"
              className="flex h-full w-7 items-center justify-center rounded-r-xl text-violet-700 hover:bg-violet-100 dark:text-violet-200 dark:hover:bg-violet-800/60"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => vs.setCustomizerOpen(!vs.customizerOpen)}
            aria-expanded={vs.customizerOpen}
            aria-label="Abrir personalização do VS"
            className={`flex h-9 items-center gap-1 rounded-xl px-2.5 text-xs font-bold transition active:scale-95 ${
              vs.customizerOpen
                ? "bg-violet-600 text-white"
                : "border border-violet-300/80 bg-white/80 text-violet-800 hover:bg-violet-100 dark:border-violet-700 dark:bg-violet-900/60 dark:text-violet-100"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Mixer</span>
          </button>

          <button
            type="button"
            onClick={vs.disableVs}
            aria-label="Desativar VS"
            title="Desativar VS"
            className="flex h-9 w-8 items-center justify-center rounded-xl text-violet-600 transition hover:bg-violet-200/70 dark:text-violet-300 dark:hover:bg-violet-800/60"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {vs.error && (
        <p className="mx-auto mt-1.5 max-w-3xl text-center text-[11px] font-semibold text-red-600 dark:text-red-400">
          {vs.error}
        </p>
      )}
    </div>
  );
}
