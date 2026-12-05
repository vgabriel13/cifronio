"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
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
} from "lucide-react";
import type {
  AccidentalPreference,
  PlaylistWithSongs,
  Song,
} from "@/lib/types";
import { ChordSheetRenderer } from "@/components/ChordSheetRenderer";
import { AddToPlaylistSheet } from "@/components/AddToPlaylistSheet";
import { useTheme } from "@/components/ThemeProvider";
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
}

const SPEED_PX_PER_SEC: Record<number, number> = {
  1: 16,
  2: 28,
  3: 44,
  4: 66,
  5: 94,
};

export function CifraViewerClient({
  song,
  playlistContext,
}: CifraViewerClientProps) {
  const { theme, toggleTheme } = useTheme();

  const initialSemitones = playlistContext?.savedSemitones ?? 0;
  const [semitones, setSemitones] = useState<number>(initialSemitones);
  const [savedPlaylistSemitones, setSavedPlaylistSemitones] =
    useState<number>(initialSemitones);
  const [accidentalPref, setAccidentalPref] = useState<AccidentalPreference>(
    () => inferAccidentalPreference(song.original_key)
  );
  const [fontSizePx, setFontSizePx] = useState<number>(15);

  // Auto-scroll state
  const [isScrolling, setIsScrolling] = useState(false);
  const [scrollSpeed, setScrollSpeed] = useState<number>(2);
  const scrollRemainderRef = useRef<number>(0);

  // Playlist modal / save feedback
  const [showAddSheet, setShowAddSheet] = useState(false);
  const [savingKey, setSavingKey] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  // Reset state if navigating between songs in a playlist
  useEffect(() => {
    const nextSemi = playlistContext?.savedSemitones ?? 0;
    setSemitones(nextSemi);
    setSavedPlaylistSemitones(nextSemi);
    setAccidentalPref(inferAccidentalPreference(song.original_key));
    setIsScrolling(false);
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [song.id, song.original_key, playlistContext?.savedSemitones]);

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

  const prevItem =
    playlistContext && playlistContext.currentIndex > 0
      ? playlistContext.playlist.songs[playlistContext.currentIndex - 1]
      : null;

  const nextItem =
    playlistContext &&
    playlistContext.currentIndex < playlistContext.playlist.songs.length - 1
      ? playlistContext.playlist.songs[playlistContext.currentIndex + 1]
      : null;

  const backHref = playlistContext
    ? `/repertorios/${playlistContext.playlist.id}`
    : "/";

  return (
    <div className="min-h-dvh pb-48">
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

          {/* Right compact controls: #/b preference + Add to Playlist */}
          <div className="flex shrink-0 items-center gap-1.5">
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
      <main className="mx-auto max-w-3xl px-4 pt-5">
        <ChordSheetRenderer
          blocks={song.content_blocks}
          semitones={semitones}
          accidentalPreference={accidentalPref}
          fontSizePx={fontSizePx}
        />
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

          {/* Row 2: Auto-Scroll + Font Size + Stage Theme */}
          <div className="flex items-center justify-between gap-2">
            {/* Auto-scroll controls */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setIsScrolling((v) => !v)}
                aria-label={isScrolling ? "Pausar rolagem automática" : "Iniciar rolagem automática"}
                className={`flex h-11 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition active:scale-95 ${
                  isScrolling
                    ? "bg-orange-600 text-white shadow-sm"
                    : "border border-zinc-300 bg-stone-50 text-zinc-800 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                }`}
              >
                {isScrolling ? (
                  <>
                    <Pause className="h-4 w-4 fill-current" />
                    Pausar
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4 fill-current" />
                    Rolar
                  </>
                )}
              </button>

              <div className="flex h-11 items-center rounded-xl border border-zinc-300 bg-stone-50 px-1 dark:border-zinc-700 dark:bg-zinc-900">
                <button
                  type="button"
                  onClick={() => setScrollSpeed((s) => Math.max(1, s - 1))}
                  disabled={scrollSpeed <= 1}
                  aria-label="Diminuir velocidade"
                  className="flex h-9 w-8 items-center justify-center rounded-lg text-zinc-600 disabled:opacity-35 dark:text-zinc-300"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="min-w-[28px] text-center font-mono text-xs font-bold">
                  {scrollSpeed}x
                </span>
                <button
                  type="button"
                  onClick={() => setScrollSpeed((s) => Math.min(5, s + 1))}
                  disabled={scrollSpeed >= 5}
                  aria-label="Aumentar velocidade"
                  className="flex h-9 w-8 items-center justify-center rounded-lg text-zinc-600 disabled:opacity-35 dark:text-zinc-300"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Font size & Theme */}
            <div className="flex items-center gap-1.5">
              <div className="flex h-11 items-center rounded-xl border border-zinc-300 bg-stone-50 p-0.5 dark:border-zinc-700 dark:bg-zinc-900">
                <button
                  type="button"
                  onClick={() => setFontSizePx((f) => Math.max(11, f - 1))}
                  aria-label="Diminuir fonte"
                  className="flex h-full min-w-[38px] items-center justify-center rounded-lg text-xs font-bold hover:bg-zinc-200/70 dark:hover:bg-zinc-800"
                >
                  A-
                </button>
                <button
                  type="button"
                  onClick={() => setFontSizePx((f) => Math.min(24, f + 1))}
                  aria-label="Aumentar fonte"
                  className="flex h-full min-w-[38px] items-center justify-center rounded-lg text-sm font-bold hover:bg-zinc-200/70 dark:hover:bg-zinc-800"
                >
                  A+
                </button>
              </div>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label="Alternar tema claro e modo palco"
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-300 bg-stone-50 text-zinc-700 transition active:scale-95 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              >
                {theme === "dark" ? (
                  <Sun className="h-5 w-5 text-amber-400" />
                ) : (
                  <Moon className="h-5 w-5" />
                )}
              </button>
            </div>
          </div>

          {/* Row 3 (Optional): Playlist Prev / Next Bar */}
          {playlistContext && (
            <div className="grid grid-cols-2 gap-2 border-t border-zinc-200 pt-2 dark:border-zinc-800">
              {prevItem ? (
                <Link
                  href={`/cifra/${prevItem.song.slug}?playlist=${playlistContext.playlist.id}`}
                  className="flex min-h-[44px] items-center gap-1.5 rounded-xl bg-zinc-100 px-3 text-xs font-semibold text-zinc-800 transition hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <ChevronLeft className="h-4 w-4 shrink-0 text-orange-500" />
                  <span className="truncate">
                    Anterior: {prevItem.song.title}
                  </span>
                </Link>
              ) : (
                <div className="flex min-h-[44px] items-center justify-center rounded-xl bg-zinc-100/40 px-3 text-xs text-zinc-400 dark:bg-zinc-900/40">
                  Início do repertório
                </div>
              )}

              {nextItem ? (
                <Link
                  href={`/cifra/${nextItem.song.slug}?playlist=${playlistContext.playlist.id}`}
                  className="flex min-h-[44px] items-center justify-end gap-1.5 rounded-xl bg-zinc-100 px-3 text-right text-xs font-semibold text-zinc-800 transition hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <span className="truncate">
                    Próxima: {nextItem.song.title}
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-orange-500" />
                </Link>
              ) : (
                <div className="flex min-h-[44px] items-center justify-center rounded-xl bg-zinc-100/40 px-3 text-xs text-zinc-400 dark:bg-zinc-900/40">
                  Fim do repertório
                </div>
              )}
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
