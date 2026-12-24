"use client";

import React from "react";
import {
  RotateCcw,
  Save,
  Volume2,
  VolumeX,
  Repeat,
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Hand,
  Megaphone,
} from "lucide-react";
import type { VsPlayerState } from "@/hooks/useVsPlayer";
import {
  VS_CHANNEL_IDS,
  VS_CHANNEL_LABELS,
  type VsAssistanceLevel,
  type VsCompingInstrument,
  type VsSubdivision,
  type VsTimeSignature,
} from "@/lib/vs/types";
import { VS_STYLES } from "@/lib/vs/styles";
import { getGrooveTemplateForStyle } from "@/lib/vs/grooves";

interface VsCustomizerDrawerProps {
  vs: VsPlayerState;
  isAdminAuthenticated: boolean;
}

const TIME_SIGNATURES: VsTimeSignature[] = [
  [4, 4],
  [3, 4],
  [2, 4],
  [6, 8],
];

const SUBDIVISION_LABELS: Record<VsSubdivision, string> = {
  quarter: "Semínima",
  eighth: "Colcheia",
  triplet: "Tercina",
};

const LEVEL_DESCRIPTIONS: Record<VsAssistanceLevel, string> = {
  1: "Metrônomo Inteligente",
  2: "Cozinha / Groove",
  3: "Baixo + Pad",
  4: "Full VS (Harmonia)",
};

export function VsCustomizerDrawer({
  vs,
  isAdminAuthenticated,
}: VsCustomizerDrawerProps) {
  if (!vs.isEnabled || !vs.customizerOpen) return null;

  const isChannelInLevel = (ch: (typeof VS_CHANNEL_IDS)[number]) => {
    if (ch === "metronome") return true;
    if (ch === "drums") return vs.config.level >= 2;
    if (ch === "bass" || ch === "pad") return vs.config.level >= 3;
    return vs.config.level >= 4;
  };

  const activeGroove = getGrooveTemplateForStyle(vs.config.styleId);

  return (
    <div className="max-h-[55vh] overflow-y-auto border-t border-violet-500/30 bg-white/98 px-3 py-3 text-xs backdrop-blur-md dark:bg-zinc-950/98">
      <div className="mx-auto max-w-3xl space-y-3">
        {/* Header badges */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-bold text-violet-700 dark:text-violet-300">
              VS Procedural · Nível {vs.config.level} ({LEVEL_DESCRIPTIONS[vs.config.level]})
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {vs.hasDbPreset ? "Pré-configuração carregada da música" : "Padrão inferido pelo gênero"}
              {vs.hasLocalOverride ? " · Ajustes locais ativos" : ""}
              {activeGroove ? ` · Groove: ${activeGroove.label} (PPQ 480)` : " · PPQ 480"}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={vs.tapTempo}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-violet-300 bg-violet-50 px-2.5 font-bold text-violet-800 transition active:scale-95 dark:border-violet-700 dark:bg-violet-900/40 dark:text-violet-200"
            >
              <Hand className="h-3.5 w-3.5" />
              Tap BPM
            </button>
            <button
              type="button"
              onClick={vs.resetToDefaults}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-300 bg-stone-50 px-2.5 font-semibold text-zinc-700 transition hover:bg-zinc-100 active:scale-95 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restaurar
            </button>
          </div>
        </div>

        {/* Grid: Style, Time Signature, Subdivision, Count-In, Default Beats, Comping */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <label className="space-y-1">
            <span className="font-semibold text-zinc-600 dark:text-zinc-400">Estilo</span>
            <select
              value={vs.config.styleId}
              onChange={(e) => vs.setStyleId(e.target.value)}
              className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-2 text-xs font-semibold dark:border-zinc-700 dark:bg-zinc-900"
            >
              {VS_STYLES.map((style) => (
                <option key={style.id} value={style.id}>
                  {style.name}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="font-semibold text-zinc-600 dark:text-zinc-400">Compasso</span>
            <div className="flex h-9 items-center gap-1">
              {TIME_SIGNATURES.map((ts) => {
                const label = `${ts[0]}/${ts[1]}`;
                const active =
                  vs.config.timeSignature[0] === ts[0] &&
                  vs.config.timeSignature[1] === ts[1];
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => vs.setTimeSignature(ts)}
                    className={`h-full flex-1 rounded-lg font-mono text-xs font-bold transition ${
                      active
                        ? "bg-violet-600 text-white"
                        : "border border-zinc-300 bg-stone-50 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </label>

          <label className="space-y-1">
            <span className="font-semibold text-zinc-600 dark:text-zinc-400">
              Subdivisão do Click
            </span>
            <select
              value={vs.config.subdivision}
              onChange={(e) => vs.setSubdivision(e.target.value as VsSubdivision)}
              className="h-9 w-full rounded-lg border border-zinc-300 bg-white px-2 text-xs font-semibold dark:border-zinc-700 dark:bg-zinc-900"
            >
              {(Object.keys(SUBDIVISION_LABELS) as VsSubdivision[]).map((s) => (
                <option key={s} value={s}>
                  {SUBDIVISION_LABELS[s]}
                </option>
              ))}
            </select>
          </label>

          <div className="space-y-1">
            <span className="font-semibold text-zinc-600 dark:text-zinc-400">
              Contagem Inicial (Count-in)
            </span>
            <div className="flex h-9 items-center gap-1">
              {([0, 1, 2] as const).map((bars) => (
                <button
                  key={bars}
                  type="button"
                  onClick={() => vs.setCountInBars(bars)}
                  className={`h-full flex-1 rounded-lg font-mono font-bold transition ${
                    vs.config.countInBars === bars
                      ? "bg-violet-600 text-white"
                      : "border border-zinc-300 bg-stone-50 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                  }`}
                >
                  {bars === 0 ? "Off" : `${bars}c`}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <span className="font-semibold text-zinc-600 dark:text-zinc-400">
              Instrumento Harmonia (Nível 4)
            </span>
            <div className="flex h-9 items-center gap-1">
              {(
                [
                  { id: "piano", label: "Piano" },
                  { id: "acoustic_guitar", label: "Violão" },
                ] as { id: VsCompingInstrument; label: string }[]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => vs.setCompingInstrument(item.id)}
                  className={`h-full flex-1 rounded-lg font-semibold transition ${
                    vs.config.compingInstrument === item.id
                      ? "bg-violet-600 text-white"
                      : "border border-zinc-300 bg-stone-50 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <span className="font-semibold text-zinc-600 dark:text-zinc-400">
              Tempos padrão / acorde
            </span>
            <div className="flex h-9 items-center gap-1">
              {([2, 4] as const).map((beats) => (
                <button
                  key={beats}
                  type="button"
                  onClick={() => vs.setDefaultBeatsPerChord(beats)}
                  className={`h-full flex-1 rounded-lg font-mono font-bold transition ${
                    vs.config.defaultBeatsPerChord === beats
                      ? "bg-violet-600 text-white"
                      : "border border-zinc-300 bg-stone-50 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                  }`}
                >
                  {beats} tempos
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Swing + Section Loop + Edit Durations */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-stone-50 px-2.5 py-2 dark:border-zinc-800 dark:bg-zinc-900/60">
            <span className="shrink-0 font-semibold text-zinc-600 dark:text-zinc-400">
              Swing {Math.round(vs.config.swing * 100)}%
            </span>
            <input
              type="range"
              min={0}
              max={0.5}
              step={0.02}
              value={vs.config.swing}
              onChange={(e) => vs.setSwing(parseFloat(e.target.value))}
              className="w-full accent-violet-600"
            />
          </label>

          <label className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-stone-50 px-2.5 py-1.5 dark:border-zinc-800 dark:bg-zinc-900/60">
            <Repeat className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <select
              value={vs.loopSectionId ?? ""}
              onChange={(e) => vs.setLoopSectionId(e.target.value || null)}
              aria-label="Loop de seção"
              className="h-7 w-full rounded bg-transparent text-xs font-semibold outline-none"
            >
              <option value="">Loop: Música inteira</option>
              {vs.timeline.sections.map((sec) => (
                <option key={sec.id} value={sec.id}>
                  Loop: {sec.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Mixer (5 channels) */}
        <div className="space-y-1.5 rounded-xl border border-zinc-200 bg-stone-50/80 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/50">
          <p className="text-[11px] font-bold tracking-wider uppercase text-zinc-500 dark:text-zinc-400">
            Mixer por Instrumento
          </p>
          <div className="space-y-1.5">
            {VS_CHANNEL_IDS.map((ch) => {
              const mix = vs.config.mixer[ch];
              const inLevel = isChannelInLevel(ch);
              return (
                <div
                  key={ch}
                  className={`flex items-center gap-2 ${inLevel ? "" : "opacity-45"}`}
                >
                  <span className="w-16 shrink-0 font-semibold text-zinc-700 dark:text-zinc-200">
                    {VS_CHANNEL_LABELS[ch]}
                  </span>
                  <input
                    type="range"
                    min={-36}
                    max={6}
                    step={1}
                    value={mix.volumeDb}
                    onChange={(e) =>
                      vs.updateChannelMix(ch, { volumeDb: Number(e.target.value) })
                    }
                    aria-label={`Volume ${VS_CHANNEL_LABELS[ch]}`}
                    className="flex-1 accent-violet-600"
                  />
                  <span className="w-10 text-right font-mono text-[10px] text-zinc-500">
                    {mix.volumeDb > 0 ? `+${mix.volumeDb}` : mix.volumeDb}dB
                  </span>
                  <button
                    type="button"
                    onClick={() => vs.updateChannelMix(ch, { muted: !mix.muted })}
                    aria-pressed={mix.muted}
                    aria-label={`Mutar ${VS_CHANNEL_LABELS[ch]}`}
                    className={`flex h-7 w-7 items-center justify-center rounded-md border text-[10px] font-bold transition ${
                      mix.muted
                        ? "border-red-500 bg-red-500 text-white"
                        : "border-zinc-300 bg-white text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                    }`}
                  >
                    {mix.muted ? (
                      <VolumeX className="h-3.5 w-3.5" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => vs.updateChannelMix(ch, { solo: !mix.solo })}
                    aria-pressed={mix.solo}
                    aria-label={`Solo ${VS_CHANNEL_LABELS[ch]}`}
                    className={`flex h-7 w-7 items-center justify-center rounded-md border font-mono text-[10px] font-extrabold transition ${
                      mix.solo
                        ? "border-amber-500 bg-amber-500 text-white"
                        : "border-zinc-300 bg-white text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                    }`}
                  >
                    S
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Actions: Voice Guide + Edit chord durations + Admin save to DB */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                vs.setVoiceGuideEnabled(!(vs.config.voiceGuideEnabled ?? true))
              }
              aria-pressed={vs.config.voiceGuideEnabled ?? true}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-bold transition ${
                (vs.config.voiceGuideEnabled ?? true)
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "border border-zinc-300 bg-stone-50 text-zinc-700 hover:border-emerald-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              }`}
            >
              <Megaphone className="h-3.5 w-3.5" />
              Voz Guia {(vs.config.voiceGuideEnabled ?? true) ? "On" : "Off"}
            </button>

            <button
              type="button"
              onClick={() => vs.setEditDurationsMode(!vs.editDurationsMode)}
              aria-pressed={vs.editDurationsMode}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-bold transition ${
                vs.editDurationsMode
                  ? "bg-violet-600 text-white shadow-xs"
                  : "border border-zinc-300 bg-stone-50 text-zinc-700 hover:border-violet-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              {vs.editDurationsMode ? "Editando tempos (ativo)" : "Editar tempos"}
            </button>
          </div>

          {isAdminAuthenticated && (
            <button
              type="button"
              onClick={vs.savePresetToDatabase}
              disabled={vs.isSavingDb}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-500 active:scale-95 disabled:opacity-60"
            >
              {vs.isSavingDb ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              Salvar padrão da música
            </button>
          )}
        </div>

        {vs.dbSaveFeedback && (
          <p
            className={`flex items-center gap-1.5 text-[11px] font-semibold ${
              vs.dbSaveFeedback.type === "ok"
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-red-600 dark:text-red-400"
            }`}
          >
            {vs.dbSaveFeedback.type === "ok" ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <AlertCircle className="h-3.5 w-3.5" />
            )}
            {vs.dbSaveFeedback.message}
          </p>
        )}
      </div>
    </div>
  );
}
