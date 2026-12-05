"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  RotateCcw,
  Play,
  Pause,
  Sun,
  Moon,
  ListPlus,
  Save,
  Check,
  Mic,
  MicOff,
  Loader2,
  AlertCircle,
  CheckCircle2,
  WrapText,
  Sparkles,
  User,
  Tag,
  ListMusic,
  Music2,
} from "lucide-react";
import type {
  AccidentalPreference,
  PlaylistWithSongs,
  Song,
  SongNavMode,
  SongNavQueue,
} from "@/lib/types";
import { ChordSheetRenderer } from "@/components/ChordSheetRenderer";
import { AddToPlaylistSheet } from "@/components/AddToPlaylistSheet";
import { useTheme } from "@/components/ThemeProvider";
import { useChordAudioSync } from "@/hooks/useChordAudioSync";
import { useViewportProfile } from "@/hooks/useViewportProfile";
import type { FollowerSensitivity } from "@/lib/audio/chordFollower";
import {
  parseSongHarmonicField,
  type SuggestedSong,
} from "@/lib/music/harmonicField";
import {
  formatSemitoneDelta,
  inferAccidentalPreference,
  transposeKey,
} from "@/lib/music/transpose";

interface CifraViewerClientProps {
  song: Song;
  playlistContext?: {
    playlist: PlaylistWithSongs;
    currentIndex: number;
    savedSemitones: number;
  } | null;
  suggestions?: SuggestedSong[];
  navQueues?: Partial<Record<SongNavMode, SongNavQueue>>;
  initialNavMode?: SongNavMode | null;
}

const SPEED_PX_PER_SEC: Record<number, number> = {
  1: 16,
  2: 28,
  3: 44,
  4: 66,
  5: 94,
};

const SENSITIVITY_LABELS: Record<FollowerSensitivity, string> = {
  low: "Baixa",
  medium: "Média",
  high: "Alta",
};

export function CifraViewerClient({
  song,
  playlistContext,
  suggestions = [],
  navQueues = {},
  initialNavMode = null,
}: CifraViewerClientProps) {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const viewport = useViewportProfile();

  const initialSemitones = playlistContext?.savedSemitones ?? 0;
  const [semitones, setSemitones] = useState<number>(initialSemitones);
  const [savedPlaylistSemitones, setSavedPlaylistSemitones] =
    useState<number>(initialSemitones);
  const [accidentalPref, setAccidentalPref] = useState<AccidentalPreference>(
    () => inferAccidentalPreference(song.original_key)
  );
  const [fontSizePx, setFontSizePx] = useState<number>(14);
  const [userFontOverride, setUserFontOverride] = useState<boolean>(false);
  const [wrapToFit, setWrapToFit] = useState<boolean>(true);
  const [activeNavMode, setActiveNavMode] = useState<SongNavMode | null>(
    initialNavMode
  );
  const [suggestionFilter, setSuggestionFilter] = useState<
    "all" | "harmonic" | "artist" | "genre"
  >("all");

  // Automatically adapt font size to detected viewport tier until user manually adjusts A-/A+
  useEffect(() => {
    if (!userFontOverride) {
      setFontSizePx(viewport.recommendedFontSizePx);
    }
  }, [viewport.recommendedFontSizePx, userFontOverride]);

  // Auto-scroll state
  const [isScrolling, setIsScrolling] = useState(false);
  const [scrollSpeed, setScrollSpeed] = useState<number>(2);
  const scrollRemainderRef = useRef<number>(0);

  // Playlist modal / save feedback
  const [showAddSheet, setShowAddSheet] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  // Live microphone audio note/chord recognition & sequential sync
  const audioSync = useChordAudioSync({
    blocks: song.content_blocks,
    semitones,
    capo: song.capo,
    accidentalPreference: accidentalPref,
  });

  // Reset state if navigating between songs in a queue
  useEffect(() => {
    const nextSemi = playlistContext?.savedSemitones ?? 0;
    setSemitones(nextSemi);
    setSavedPlaylistSemitones(nextSemi);
    setAccidentalPref(inferAccidentalPreference(song.original_key));
    setActiveNavMode(initialNavMode);
    setSuggestionFilter("all");
    setIsScrolling(false);
    audioSync.stopListening();
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [song.id, song.original_key, playlistContext?.savedSemitones, initialNavMode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pause manual auto-scroll if audio sync auto-follow is turned on
  useEffect(() => {
    if (audioSync.isListening && audioSync.autoFollowScroll && isScrolling) {
      setIsScrolling(false);
    }
  }, [audioSync.isListening, audioSync.autoFollowScroll, isScrolling]);

  // Smooth sub-pixel requestAnimationFrame auto-scroll
  useEffect(() => {
    if (!isScrolling) return;

    let rafId = 0;
    let lastTime = performance.now();
    scrollRemainderRef.current = 0;

    const tick = (now: number) => {
      const dt = (now - lastTime) / 1000;
      lastTime = now;

      const pxPerSec = SPEED_PX_PER_SEC[scrollSpeed] ?? 28;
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
  }, [isScrolling, scrollSpeed]);

  const currentKey = transposeKey(song.original_key, semitones, accidentalPref);

  const stepTranspose = (delta: number) => {
    setSemitones((prev) => {
      let next = prev + delta;
      if (next > 11) next = -11;
      if (next < -11) next = 11;
      return next;
    });
  };

  const handleSaveTransposeToPlaylist = async () => {
    if (!playlistContext) return;
    setSavingKey(true);
    try {
      const res = await fetch(
        `/api/playlists/${playlistContext.playlist.id}/songs`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            songId: song.id,
            transpose_semitones: semitones,
          }),
        }
      );
      if (res.ok) {
        setSavedPlaylistSemitones(semitones);
        setSavedToast(true);
        setTimeout(() => setSavedToast(false), 2000);
      }
    } finally {
      setSavingKey(false);
    }
  };

  const availableNavModes = useMemo(() => {
    const modes: SongNavMode[] = [];
    if (navQueues.playlist) modes.push("playlist");
    if (navQueues.artist) modes.push("artist");
    if (navQueues.genre) modes.push("genre");
    return modes;
  }, [navQueues]);

  const activeQueue: SongNavQueue | null =
    (activeNavMode && navQueues[activeNavMode]) ||
    (availableNavModes.length > 0 ? navQueues[availableNavModes[0]] ?? null : null);

  // Keyboard navigation (Left/Right arrows) to pass songs hands-free
  useEffect(() => {
    if (!activeQueue) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowLeft" && activeQueue.prev) {
        router.push(activeQueue.prev.href);
      } else if (e.key === "ArrowRight" && activeQueue.next) {
        router.push(activeQueue.next.href);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeQueue, router]);

  const currentHarmonicField = useMemo(
    () => parseSongHarmonicField(currentKey),
    [currentKey]
  );

  const filteredSuggestions = useMemo(() => {
    if (suggestionFilter === "all") return suggestions.slice(0, 6);
    if (suggestionFilter === "harmonic") {
      return suggestions.filter((s) =>
        s.reasons.includes("same_harmonic_field")
      );
    }
    if (suggestionFilter === "artist") {
      return suggestions.filter((s) => s.reasons.includes("same_artist"));
    }
    return suggestions.filter((s) => s.reasons.includes("same_genre"));
  }, [suggestions, suggestionFilter]);

  const backHref = playlistContext
    ? `/repertorios/${playlistContext.playlist.id}`
    : activeNavMode === "artist"
      ? `/?artist=${encodeURIComponent(song.artist)}`
      : activeNavMode === "genre"
        ? `/?genre=${encodeURIComponent(song.genre)}`
        : "/";

  return (
    <div className="min-h-dvh pb-64">
      {/* Compact Sticky Header */}
      <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-stone-50/95 backdrop-blur-md dark:border-zinc-800/80 dark:bg-zinc-950/95">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <Link
              href={backHref}
              aria-label="Voltar"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-zinc-700 hover:bg-zinc-200/70 active:scale-95 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold leading-tight sm:text-lg">
                {song.title}
              </h1>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                <Link
                  href={`/?artist=${encodeURIComponent(song.artist)}`}
                  className="truncate hover:text-orange-600 hover:underline dark:hover:text-orange-400"
                >
                  {song.artist}
                </Link>
                {song.genre && (
                  <Link
                    href={`/?genre=${encodeURIComponent(song.genre)}`}
                    className="rounded bg-zinc-200/80 px-1.5 py-0.5 text-[11px] font-medium text-zinc-700 hover:bg-orange-500/15 hover:text-orange-600 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:text-orange-400"
                  >
                    {song.genre}
                  </Link>
                )}
                {song.capo > 0 && (
                  <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[11px] font-bold text-amber-700 dark:text-amber-400">
                    Capo {song.capo}ª casa
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right compact controls: Mic toggle + #/b preference + Add to Playlist */}
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={audioSync.toggleListening}
              disabled={audioSync.isStarting}
              aria-pressed={audioSync.isListening}
              aria-label={
                audioSync.isListening
                  ? "Desligar reconhecimento de áudio"
                  : "Ligar reconhecimento de áudio pelo microfone"
              }
              title={
                audioSync.isListening
                  ? "Desligar reconhecimento de áudio"
                  : "Ligar reconhecimento de áudio (sincronia ao vivo)"
              }
              className={`flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-xs font-bold transition active:scale-95 ${
                audioSync.isListening
                  ? "bg-emerald-600 text-white shadow-sm ring-2 ring-emerald-500/40"
                  : "border border-zinc-200 bg-white text-zinc-700 hover:border-emerald-500/50 hover:text-emerald-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:text-emerald-400"
              }`}
            >
              {audioSync.isStarting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : audioSync.isListening ? (
                <Mic className="h-4 w-4 animate-pulse" />
              ) : (
                <MicOff className="h-4 w-4" />
              )}
              <span className="hidden sm:inline">
                {audioSync.isListening ? "Ouvindo" : "Ouvir"}
              </span>
            </button>

            <div
              role="group"
              aria-label="Preferência de acidentes"
              className="flex h-10 items-center rounded-xl border border-zinc-200 bg-white p-0.5 font-mono text-xs font-bold dark:border-zinc-800 dark:bg-zinc-900"
            >
              <button
                type="button"
                onClick={() => setAccidentalPref("sharp")}
                className={`h-full rounded-lg px-2.5 transition ${
                  accidentalPref === "sharp"
                    ? "bg-orange-600 text-white shadow-xs"
                    : "text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                }`}
              >
                #
              </button>
              <button
                type="button"
                onClick={() => setAccidentalPref("flat")}
                className={`h-full rounded-lg px-2.5 transition ${
                  accidentalPref === "flat"
                    ? "bg-orange-600 text-white shadow-xs"
                    : "text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                }`}
              >
                b
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowAddSheet(true)}
              aria-label="Adicionar a um repertório"
              title="Adicionar a um repertório"
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-200 bg-white text-zinc-700 transition hover:border-orange-500/50 hover:text-orange-600 active:scale-95 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:text-orange-400"
            >
              <ListPlus className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Audio Sync Error Banner */}
        {audioSync.error && (
          <div className="border-t border-red-500/30 bg-red-500/10 px-4 py-2 text-xs text-red-700 dark:text-red-300">
            <div className="mx-auto flex max-w-3xl items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{audioSync.error}</span>
            </div>
          </div>
        )}

        {/* Live Audio Recognition HUD (visible only when Mic mode is ON) */}
        {audioSync.isListening && (
          <div className="border-t border-emerald-500/30 bg-emerald-500/8 px-3 py-2 dark:bg-emerald-950/35">
            <div className="mx-auto max-w-3xl space-y-2">
              {/* Row 1: Live frequency, sounding notes, expected chord & accuracy */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  {/* Live input level indicator */}
                  <div
                    className="flex h-6 w-12 items-end gap-0.5 rounded bg-zinc-900/10 px-1 py-1 dark:bg-white/10"
                    title="Nível do microfone"
                  >
                    {[0.2, 0.4, 0.6, 0.8, 1].map((threshold, idx) => (
                      <span
                        key={idx}
                        className={`flex-1 rounded-xs transition-all ${
                          audioSync.rmsLevel >= threshold * 0.65
                            ? "bg-emerald-500"
                            : "bg-zinc-400/30"
                        }`}
                        style={{ height: `${(idx + 1) * 20}%` }}
                      />
                    ))}
                  </div>

                  {/* Detected note & Hz */}
                  <span className="rounded-lg bg-white/80 px-2 py-0.5 font-mono text-xs font-bold text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100">
                    {audioSync.detectedPitch
                      ? `${audioSync.detectedPitch.fullName} · ${audioSync.detectedPitch.frequency.toFixed(1)} Hz`
                      : "Aguardando som..."}
                  </span>

                  {/* Top polyphonic chroma notes */}
                  {audioSync.activeNotes.length > 0 && (
                    <span className="hidden items-center gap-1 font-mono text-[11px] text-zinc-600 dark:text-zinc-300 sm:inline-flex">
                      Notas:
                      {audioSync.activeNotes.map((n) => (
                        <strong
                          key={n}
                          className="rounded bg-emerald-500/15 px-1 text-emerald-700 dark:text-emerald-300"
                        >
                          {n}
                        </strong>
                      ))}
                    </span>
                  )}
                </div>

                {/* Expected chord & accuracy */}
                <div className="flex items-center gap-2">
                  {audioSync.expectedChord ? (
                    <span className="rounded-lg bg-orange-500/15 px-2 py-0.5 font-mono text-xs font-extrabold text-orange-700 dark:text-orange-300">
                      Esperado: {audioSync.expectedChord}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-0.5 text-xs font-bold text-white">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Música concluída!
                    </span>
                  )}

                  <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-300">
                    {audioSync.matchedIndices.size}/{audioSync.timeline.length} (
                    {audioSync.accuracyPercent}%)
                  </span>
                </div>
              </div>

              {/* Confidence progress bar + compact settings */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-1 items-center gap-2 min-w-[140px]">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-300/70 dark:bg-zinc-800">
                    <div
                      className={`h-full rounded-full transition-all duration-75 ${
                        audioSync.matchConfidence >= 0.62
                          ? "bg-emerald-500"
                          : "bg-orange-500"
                      }`}
                      style={{
                        width: `${Math.round(audioSync.matchConfidence * 100)}%`,
                      }}
                    />
                  </div>
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Toque em qualquer acorde para ressincronizar
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  {/* Sensitivity cycle */}
                  <button
                    type="button"
                    onClick={() => {
                      const order: FollowerSensitivity[] = [
                        "low",
                        "medium",
                        "high",
                      ];
                      const next =
                        order[
                          (order.indexOf(audioSync.sensitivity) + 1) %
                            order.length
                        ];
                      audioSync.setSensitivity(next);
                    }}
                    className="rounded-lg border border-zinc-300 bg-white/80 px-2 py-1 font-semibold text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                  >
                    Sensib.: {SENSITIVITY_LABELS[audioSync.sensitivity]}
                  </button>

                  {song.capo > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        audioSync.setApplyCapoOffset(!audioSync.applyCapoOffset)
                      }
                      className={`rounded-lg border px-2 py-1 font-semibold ${
                        audioSync.applyCapoOffset
                          ? "border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                          : "border-zinc-300 bg-white/80 text-zinc-500 dark:border-zinc-700 dark:bg-zinc-900"
                      }`}
                    >
                      Capo +{song.capo}st:{" "}
                      {audioSync.applyCapoOffset ? "Sim" : "Não"}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      audioSync.setAutoFollowScroll(!audioSync.autoFollowScroll)
                    }
                    className={`rounded-lg border px-2 py-1 font-semibold ${
                      audioSync.autoFollowScroll
                        ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "border-zinc-300 bg-white/80 text-zinc-500 dark:border-zinc-700 dark:bg-zinc-900"
                    }`}
                  >
                    Seguir: {audioSync.autoFollowScroll ? "On" : "Off"}
                  </button>

                  <button
                    type="button"
                    onClick={audioSync.resetProgress}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 bg-white/80 px-2 py-1 font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reiniciar
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Playlist context strip when opened from a repertório */}
        {playlistContext && (
          <div className="border-t border-zinc-200/70 bg-orange-500/8 px-4 py-1.5 dark:border-zinc-800/70">
            <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 text-xs">
              <span className="truncate font-medium text-orange-800 dark:text-orange-300">
                Repertório: <strong>{playlistContext.playlist.name}</strong> (
                {playlistContext.currentIndex + 1}/
                {playlistContext.playlist.songs.length})
              </span>
              {semitones !== savedPlaylistSemitones && (
                <button
                  type="button"
                  disabled={savingKey}
                  onClick={handleSaveTransposeToPlaylist}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-orange-600 px-2.5 py-1 text-[11px] font-bold text-white shadow-xs hover:bg-orange-500"
                >
                  <Save className="h-3 w-3" />
                  Salvar tom ({formatSemitoneDelta(semitones)})
                </button>
              )}
              {savedToast && (
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                  <Check className="h-3.5 w-3.5" />
                  Salvo!
                </span>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Main Monospace Chord Sheet */}
      <main
        className={`mx-auto max-w-3xl pt-4 ${
          viewport.tier === "xs" ? "px-2.5" : "px-3.5 sm:px-5"
        }`}
      >
        <ChordSheetRenderer
          blocks={song.content_blocks}
          semitones={semitones}
          accidentalPreference={accidentalPref}
          fontSizePx={fontSizePx}
          wrapToFit={wrapToFit}
          audioSync={{
            enabled: audioSync.isListening,
            activeChordIndex: audioSync.activeChordIndex,
            matchedIndices: audioSync.matchedIndices,
            onSelectChord: audioSync.jumpToChord,
          }}
        />

        {/* End-of-Song Smart Suggestions (Same Harmonic Field / Artist / Genre) */}
        {suggestions.length > 0 && (
          <section className="mt-8 border-t border-zinc-200 pt-6 pb-4 dark:border-zinc-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-base font-bold">
                  <Sparkles className="h-4 w-4 text-orange-500" />
                  Próxima cifra sugerida
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  Sugestões compatíveis para emendar na roda
                  {currentHarmonicField
                    ? ` · Campo harmônico ${currentHarmonicField.fieldLabel}`
                    : ""}
                </p>
              </div>
            </div>

            {/* Quick Suggestion Filter Pills */}
            <div className="cifra-scroll mt-3 flex items-center gap-1.5 overflow-x-auto pb-1">
              {[
                { id: "all" as const, label: "Melhores" },
                { id: "harmonic" as const, label: "Mesmo Campo" },
                { id: "artist" as const, label: "Mesmo Artista" },
                { id: "genre" as const, label: "Mesmo Gênero" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSuggestionFilter(tab.id)}
                  className={`min-h-[34px] shrink-0 rounded-full px-3 text-xs font-semibold transition ${
                    suggestionFilter === tab.id
                      ? "bg-orange-600 text-white shadow-xs"
                      : "border border-zinc-200 bg-white text-zinc-600 hover:border-orange-500/40 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {filteredSuggestions.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-zinc-300 p-4 text-center text-xs text-zinc-500 dark:border-zinc-800">
                Nenhuma sugestão exata para este filtro. Tente &ldquo;Melhores&rdquo;.
              </p>
            ) : (
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {filteredSuggestions.map((item) => {
                  const href = item.reasons.includes("same_artist")
                    ? `/cifra/${item.song.slug}?artist=${encodeURIComponent(item.song.artist)}`
                    : `/cifra/${item.song.slug}?genre=${encodeURIComponent(item.song.genre)}`;

                  return (
                    <Link
                      key={item.song.id}
                      href={href}
                      className="flex min-h-[68px] items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-white p-3 shadow-xs transition hover:border-orange-500/50 active:scale-[0.99] dark:border-zinc-800 dark:bg-zinc-900/70"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-500/12 font-mono text-xs font-extrabold text-orange-600 dark:text-orange-400">
                          {item.song.original_key}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold">
                            {item.song.title}
                          </p>
                          <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                            {item.song.artist}
                          </p>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {item.reasons.includes("same_harmonic_field") && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                <Music2 className="h-2.5 w-2.5" />
                                Campo {item.harmonicFieldLabel}
                              </span>
                            )}
                            {item.reasons.includes("same_artist") && (
                              <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 dark:text-blue-300">
                                Mesmo artista
                              </span>
                            )}
                            {item.reasons.includes("same_genre") && (
                              <span className="rounded bg-zinc-200/80 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                                {item.song.genre}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Floating Fixed Bottom Stage Dock */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-200/90 bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_30px_rgba(0,0,0,0.12)] backdrop-blur-md dark:border-zinc-800 dark:bg-zinc-950/95">
        <div className="mx-auto max-w-3xl space-y-2 px-3 py-2.5">
          {/* Row 1: Transpose Bar */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => stepTranspose(-1)}
                aria-label="Baixar 1 semitom"
                className="flex h-11 min-w-[48px] items-center justify-center rounded-xl border border-zinc-300 bg-stone-50 font-mono text-sm font-bold transition active:scale-95 dark:border-zinc-700 dark:bg-zinc-900"
              >
                -1
              </button>

              <div className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-orange-500/12 px-3 font-mono text-xs font-extrabold text-orange-700 dark:text-orange-400 sm:text-sm">
                <span>Tom:</span>
                {semitones === 0 ? (
                  <span>{currentKey}</span>
                ) : (
                  <span>
                    {song.original_key} → {currentKey} (
                    {formatSemitoneDelta(semitones)})
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => stepTranspose(1)}
                aria-label="Subir 1 semitom"
                className="flex h-11 min-w-[48px] items-center justify-center rounded-xl border border-zinc-300 bg-stone-50 font-mono text-sm font-bold transition active:scale-95 dark:border-zinc-700 dark:bg-zinc-900"
              >
                +1
              </button>
            </div>

            {semitones !== 0 && (
              <button
                type="button"
                onClick={() => setSemitones(0)}
                className="flex h-11 items-center gap-1 rounded-xl border border-zinc-300 px-3 text-xs font-bold text-zinc-700 transition hover:bg-zinc-100 active:scale-95 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            )}
          </div>

          {/* Row 2: Auto-Scroll + Mic Sync + Font Size + Stage Theme */}
          <div className="flex items-center justify-between gap-2">
            {/* Auto-scroll controls */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsScrolling((v) => !v)}
                aria-label={
                  isScrolling
                    ? "Pausar rolagem automática"
                    : "Iniciar rolagem automática"
                }
                className={`flex h-11 items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition active:scale-95 ${
                  isScrolling
                    ? "bg-orange-600 text-white shadow-sm"
                    : "border border-zinc-300 bg-stone-50 text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                }`}
              >
                {isScrolling ? (
                  <>
                    <Pause className="h-4 w-4 fill-current" />
                    <span className="hidden xs:inline sm:inline">Pausar</span>
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4 fill-current" />
                    <span className="hidden xs:inline sm:inline">Rolar</span>
                  </>
                )}
              </button>

              <div className="flex h-11 items-center rounded-xl border border-zinc-300 bg-stone-50 px-0.5 dark:border-zinc-700 dark:bg-zinc-900">
                <button
                  type="button"
                  onClick={() => setScrollSpeed((s) => Math.max(1, s - 1))}
                  disabled={scrollSpeed <= 1}
                  aria-label="Diminuir velocidade"
                  className="flex h-9 w-7 items-center justify-center rounded-lg text-zinc-600 disabled:opacity-35 dark:text-zinc-300"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="min-w-[24px] text-center font-mono text-xs font-bold">
                  {scrollSpeed}x
                </span>
                <button
                  type="button"
                  onClick={() => setScrollSpeed((s) => Math.min(5, s + 1))}
                  disabled={scrollSpeed >= 5}
                  aria-label="Aumentar velocidade"
                  className="flex h-9 w-7 items-center justify-center rounded-lg text-zinc-600 disabled:opacity-35 dark:text-zinc-300"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Mic Sync + Wrap + Font size & Theme */}
            <div className="flex flex-wrap items-center justify-end gap-1">
              <button
                type="button"
                onClick={audioSync.toggleListening}
                disabled={audioSync.isStarting}
                aria-pressed={audioSync.isListening}
                aria-label={
                  audioSync.isListening
                    ? "Desligar microfone"
                    : "Ligar reconhecimento de notas"
                }
                className={`flex h-11 items-center gap-1 rounded-xl px-2.5 text-xs font-bold transition active:scale-95 ${
                  audioSync.isListening
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "border border-zinc-300 bg-stone-50 text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                }`}
              >
                {audioSync.isListening ? (
                  <Mic className="h-4 w-4 animate-pulse" />
                ) : (
                  <MicOff className="h-4 w-4" />
                )}
                <span className="hidden sm:inline">
                  {audioSync.isListening ? "On" : "Mic"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setWrapToFit((v) => !v)}
                aria-pressed={wrapToFit}
                aria-label={
                  wrapToFit
                    ? "Desativar quebra adaptativa de linha"
                    : "Ativar quebra adaptativa de linha"
                }
                title={
                  wrapToFit
                    ? "Texto adaptado à tela (ativo). Toque para rolar na horizontal."
                    : "Modo linha original (scroll horizontal). Toque para adaptar à tela."
                }
                className={`flex h-11 w-10 items-center justify-center rounded-xl transition active:scale-95 ${
                  wrapToFit
                    ? "bg-orange-500/15 text-orange-600 ring-1 ring-orange-500/40 dark:text-orange-400"
                    : "border border-zinc-300 bg-stone-50 text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                }`}
              >
                <WrapText className="h-4 w-4" />
              </button>

              <div className="flex h-11 items-center rounded-xl border border-zinc-300 bg-stone-50 p-0.5 dark:border-zinc-700 dark:bg-zinc-900">
                <button
                  type="button"
                  onClick={() => {
                    setUserFontOverride(true);
                    setFontSizePx((f) => Math.max(11, f - 1));
                  }}
                  aria-label="Diminuir fonte"
                  className="flex h-full min-w-[32px] items-center justify-center rounded-lg text-xs font-bold hover:bg-zinc-200/70 dark:hover:bg-zinc-800"
                >
                  A-
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setUserFontOverride(true);
                    setFontSizePx((f) => Math.min(24, f + 1));
                  }}
                  aria-label="Aumentar fonte"
                  className="flex h-full min-w-[32px] items-center justify-center rounded-lg text-sm font-bold hover:bg-zinc-200/70 dark:hover:bg-zinc-800"
                >
                  A+
                </button>
              </div>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label="Alternar tema claro e modo palco"
                className="flex h-11 w-10 items-center justify-center rounded-xl border border-zinc-300 bg-stone-50 text-zinc-700 transition active:scale-95 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              >
                {theme === "dark" ? (
                  <Sun className="h-5 w-5 text-amber-400" />
                ) : (
                  <Moon className="h-5 w-5" />
                )}
              </button>
            </div>
          </div>

          {/* Row 3: Continuous Song Passing Bar (Repertório / Artista / Gênero) */}
          {activeQueue && (
            <div className="space-y-1.5 border-t border-zinc-200 pt-2 dark:border-zinc-800">
              {/* Compact queue scope switcher so user never needs to return to home menus */}
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1 overflow-x-auto">
                  {availableNavModes.map((m) => {
                    const isSelected = activeQueue.mode === m;
                    const Icon =
                      m === "playlist"
                        ? ListMusic
                        : m === "artist"
                          ? User
                          : Tag;
                    const modeText =
                      m === "playlist"
                        ? "Repertório"
                        : m === "artist"
                          ? "Artista"
                          : "Gênero";
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setActiveNavMode(m)}
                        className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-2 font-semibold transition ${
                          isSelected
                            ? "bg-orange-500/15 text-orange-700 dark:text-orange-300"
                            : "text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
                        }`}
                      >
                        <Icon className="h-3 w-3" />
                        {modeText}
                      </button>
                    );
                  })}
                </div>
                <span className="truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                  {activeQueue.label} ({activeQueue.currentIndex + 1}/
                  {activeQueue.total})
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {activeQueue.prev ? (
                  <Link
                    href={activeQueue.prev.href}
                    className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-zinc-100 px-2.5 text-xs font-semibold text-zinc-800 transition hover:bg-zinc-200 active:scale-[0.99] dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <ChevronLeft className="h-4 w-4 shrink-0 text-orange-500" />
                    <span className="truncate">
                      {activeQueue.prev.title}
                    </span>
                  </Link>
                ) : (
                  <div className="flex min-h-[44px] items-center justify-center rounded-xl bg-zinc-100/40 px-2.5 text-xs text-zinc-400 dark:bg-zinc-900/40">
                    Início ({activeQueue.label})
                  </div>
                )}

                {activeQueue.next ? (
                  <Link
                    href={activeQueue.next.href}
                    className="flex min-h-[44px] items-center justify-end gap-1.5 rounded-xl bg-zinc-100 px-2.5 text-right text-xs font-semibold text-zinc-800 transition hover:bg-zinc-200 active:scale-[0.99] dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <span className="truncate">
                      {activeQueue.next.title}
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-orange-500" />
                  </Link>
                ) : (
                  <div className="flex min-h-[44px] items-center justify-center rounded-xl bg-zinc-100/40 px-2.5 text-xs text-zinc-400 dark:bg-zinc-900/40">
                    Fim ({activeQueue.label})
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Add to Playlist Sheet */}
      <AddToPlaylistSheet
        song={showAddSheet ? song : null}
        transposeSemitones={semitones}
        onClose={() => setShowAddSheet(false)}
      />
    </div>
  );
}
