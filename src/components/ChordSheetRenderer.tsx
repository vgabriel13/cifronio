"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type { AccidentalPreference, ContentBlock } from "@/lib/types";
import { parseChord, transposeBlocks } from "@/lib/music/transpose";
import { wrapAlignedLyricLine } from "@/lib/music/alignment";

export interface ChordSheetAudioSyncProps {
  enabled: boolean;
  activeChordIndex: number;
  matchedIndices: Set<number>;
  onSelectChord?: (seqIndex: number) => void;
}

export interface ChordSheetSessionSyncProps {
  enabled: boolean;
  activeChordIndex: number | null;
  canSelect: boolean;
  onSelectChord?: (seqIndex: number) => void;
}

export interface ChordSheetVsSyncProps {
  enabled: boolean;
  activeChordIndex: number;
  editDurationsMode: boolean;
  durationOverrides: Record<number, number>;
  defaultBeats: number;
  onSelectChord?: (seqIndex: number) => void;
  onCycleChordDuration?: (seqIndex: number) => void;
}

interface ChordSheetRendererProps {
  blocks: ContentBlock[];
  semitones?: number;
  accidentalPreference?: AccidentalPreference;
  fontSizePx?: number;
  wrapToFit?: boolean;
  className?: string;
  audioSync?: ChordSheetAudioSyncProps;
  sessionSync?: ChordSheetSessionSyncProps;
  vsSync?: ChordSheetVsSyncProps;
}

export function ChordSheetRenderer({
  blocks,
  semitones = 0,
  accidentalPreference = "sharp",
  fontSizePx = 15,
  wrapToFit = true,
  className = "",
  audioSync,
  sessionSync,
  vsSync,
}: ChordSheetRendererProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const probeRef = useRef<HTMLSpanElement | null>(null);
  const [maxCols, setMaxCols] = useState<number | null>(null);

  // Measure real container width and exact rendered monospace glyph width across all viewports
  useEffect(() => {
    if (!wrapToFit) {
      setMaxCols(null);
      return;
    }

    const measure = () => {
      const container = containerRef.current;
      if (!container) return;

      const availablePx = container.clientWidth;
      if (availablePx <= 0) return;

      const probeWidth = probeRef.current?.getBoundingClientRect().width ?? 0;
      const charWidth =
        probeWidth > 0 ? probeWidth / 10 : Math.max(6, fontSizePx * 0.605);

      // Leave 6px safety margin so chords with focus rings never trigger horizontal scroll
      const computedCols = Math.max(
        18,
        Math.floor((availablePx - 6) / charWidth)
      );

      setMaxCols((prev) => (prev === computedCols ? prev : computedCols));
    };

    measure();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && containerRef.current) {
      ro = new ResizeObserver(() => {
        measure();
      });
      ro.observe(containerRef.current);
    }

    window.addEventListener("resize", measure, { passive: true });
    window.addEventListener("orientationchange", measure, { passive: true });
    window.visualViewport?.addEventListener("resize", measure, { passive: true });

    // Re-measure once web fonts (JetBrains Mono) finish loading
    let cancelled = false;
    if (typeof document !== "undefined" && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) measure();
      });
    }

    return () => {
      cancelled = true;
      ro?.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("orientationchange", measure);
      window.visualViewport?.removeEventListener("resize", measure);
    };
  }, [fontSizePx, wrapToFit]);

  const renderedBlocks = useMemo(
    () => transposeBlocks(blocks, semitones, accidentalPreference),
    [blocks, semitones, accidentalPreference]
  );

  // Maps "(blockIndex:chordIndex)" -> sequential chord occurrence index (matching flattenSongChords)
  const chordSeqMap = useMemo(() => {
    const map = new Map<string, number>();
    let seq = 0;

    renderedBlocks.forEach((block, blockIndex) => {
      if (block.type === "chords_only") {
        block.chords.forEach((chord, chordIndex) => {
          if (parseChord(chord)) {
            map.set(`${blockIndex}:${chordIndex}`, seq++);
          }
        });
      } else if (block.type === "lyric_line") {
        block.chords.forEach((pos, chordIndex) => {
          if (parseChord(pos.chord)) {
            map.set(`${blockIndex}:${chordIndex}`, seq++);
          }
        });
      }
    });

    return map;
  }, [renderedBlocks]);

  if (renderedBlocks.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
        Nenhum conteúdo de cifra disponível.
      </p>
    );
  }

  const audioSyncEnabled = Boolean(audioSync?.enabled);
  const sessionSyncEnabled = Boolean(sessionSync?.enabled);
  const vsSyncEnabled = Boolean(vsSync?.enabled);
  const vsEditDurations = Boolean(vsSyncEnabled && vsSync?.editDurationsMode);
  const syncEnabled = audioSyncEnabled || sessionSyncEnabled || vsSyncEnabled;

  const handleChordClick = (seqIdx: number) => {
    if (vsEditDurations) {
      vsSync?.onCycleChordDuration?.(seqIdx);
    } else if (audioSyncEnabled) {
      audioSync?.onSelectChord?.(seqIdx);
    } else if (vsSyncEnabled) {
      vsSync?.onSelectChord?.(seqIdx);
    } else if (sessionSyncEnabled && sessionSync?.canSelect) {
      sessionSync.onSelectChord?.(seqIdx);
    }
  };

  const isChordClickable = (seqIdx: number | undefined) => {
    if (seqIdx === undefined) return false;
    if (vsEditDurations || vsSyncEnabled) return true;
    if (audioSyncEnabled) return true;
    return Boolean(sessionSyncEnabled && sessionSync?.canSelect);
  };

  const getChordDurationBadge = (seqIdx: number | undefined) => {
    if (!vsEditDurations || seqIdx === undefined || !vsSync) return null;
    const beats = vsSync.durationOverrides[seqIdx] ?? vsSync.defaultBeats;
    return (
      <sup className="ml-0.5 rounded bg-violet-600 px-1 py-0 font-sans text-[9px] font-bold text-white">
        {beats}t
      </sup>
    );
  };

  const getChordStateClasses = (seqIdx: number | undefined, isPill: boolean) => {
    if (!syncEnabled || seqIdx === undefined) {
      return isPill ? "rounded bg-orange-500/10 px-1.5 py-0.5" : "";
    }

    if (vsSyncEnabled && vsSync!.activeChordIndex === seqIdx) {
      return isPill
        ? "rounded bg-violet-500/25 px-1.5 py-0.5 text-violet-700 ring-2 ring-violet-500 transition-all dark:text-violet-200"
        : "-mx-0.5 rounded bg-violet-500/25 px-0.5 text-violet-700 ring-2 ring-violet-500 transition-all dark:text-violet-200";
    }

    if (audioSyncEnabled) {
      const isMatched = audioSync!.matchedIndices.has(seqIdx);
      const isActive = audioSync!.activeChordIndex === seqIdx;

      if (isMatched) {
        return isPill
          ? "rounded bg-emerald-500/25 px-1.5 py-0.5 text-emerald-700 ring-1 ring-emerald-500/60 transition-all dark:text-emerald-300"
          : "-mx-0.5 rounded bg-emerald-500/25 px-0.5 text-emerald-700 ring-1 ring-emerald-500/60 transition-all dark:text-emerald-300";
      }

      if (isActive) {
        return isPill
          ? "rounded bg-orange-500/25 px-1.5 py-0.5 text-orange-700 ring-2 ring-orange-500 transition-all dark:text-orange-200"
          : "-mx-0.5 rounded bg-orange-500/25 px-0.5 text-orange-700 ring-2 ring-orange-500 transition-all dark:text-orange-200";
      }
    } else if (sessionSyncEnabled && sessionSync?.activeChordIndex === seqIdx) {
      return isPill
        ? "rounded bg-sky-500/25 px-1.5 py-0.5 text-sky-700 ring-2 ring-sky-500 transition-all dark:text-sky-200"
        : "-mx-0.5 rounded bg-sky-500/25 px-0.5 text-sky-700 ring-2 ring-sky-500 transition-all dark:text-sky-200";
    }

    return isPill
      ? "rounded bg-orange-500/10 px-1.5 py-0.5 opacity-85 transition-opacity hover:opacity-100"
      : "opacity-90 transition-opacity hover:opacity-100";
  };

  return (
    <div
      ref={containerRef}
      data-max-cols={maxCols ?? "unbounded"}
      className={`cifra-scroll relative w-full pb-4 font-mono ${
        wrapToFit ? "overflow-x-hidden" : "overflow-x-auto"
      } ${className}`}
      style={{
        fontSize: `${fontSizePx}px`,
        lineHeight: 1.55,
      }}
    >
      {/* Hidden 10-char monospace measurement probe */}
      <span
        ref={probeRef}
        aria-hidden="true"
        className="pointer-events-none invisible absolute top-0 left-0 whitespace-pre font-mono"
      >
        MMMMMMMMMM
      </span>

      <div className={wrapToFit ? "w-full space-y-2.5" : "inline-block min-w-full space-y-2.5"}>
        {renderedBlocks.map((block, blockIndex) => {
          if (block.type === "section") {
            return (
              <div key={`sec-${blockIndex}`} className="pt-4 first:pt-0">
                <span className="inline-block rounded-md bg-zinc-200/80 px-2.5 py-0.5 font-sans text-xs font-bold tracking-wider uppercase text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                  {block.label}
                </span>
              </div>
            );
          }

          if (block.type === "chords_only") {
            return (
              <div
                key={`chords-${blockIndex}`}
                className="flex flex-wrap items-center gap-x-2.5 gap-y-1 py-0.5 font-bold text-orange-600 dark:text-orange-400"
              >
                {block.chords.map((chord, cIdx) => {
                  const seqIdx = chordSeqMap.get(`${blockIndex}:${cIdx}`);
                  const clickable = isChordClickable(seqIdx);
                  return (
                    <span
                      key={`${chord}-${cIdx}`}
                      data-chord-seq={seqIdx}
                      onClick={
                        clickable
                          ? () => handleChordClick(seqIdx!)
                          : undefined
                      }
                      title={
                        clickable
                          ? "Toque para sincronizar a partir deste acorde"
                          : undefined
                      }
                      className={`${getChordStateClasses(seqIdx, true)} ${
                        clickable ? "cursor-pointer" : ""
                      }`}
                    >
                      {chord}
                      {getChordDurationBadge(seqIdx)}
                    </span>
                  );
                })}
              </div>
            );
          }

          // lyric_line with synchronized adaptive wrapping across any viewport width
          const indexedChords = block.chords.map((pos, originalChordIdx) => ({
            chord: pos.chord,
            charIndex: pos.charIndex,
            seqIdx: chordSeqMap.get(`${blockIndex}:${originalChordIdx}`),
          }));

          const chunks = wrapAlignedLyricLine(
            indexedChords,
            block.lyric,
            wrapToFit ? maxCols : null
          );

          return (
            <div key={`line-${blockIndex}`} className="space-y-1.5 leading-snug">
              {chunks.map((chunk, chunkIdx) => (
                <div
                  key={chunkIdx}
                  className={
                    chunk.isContinuation
                      ? "border-l-2 border-zinc-300/70 pl-2 dark:border-zinc-700/80"
                      : undefined
                  }
                >
                  {chunk.segments.length > 0 && (
                    <div
                      className="whitespace-pre font-bold text-orange-600 select-none dark:text-orange-400"
                      aria-label={`Acordes: ${chunk.segments.map((s) => s.chord).join(", ")}`}
                    >
                      {chunk.segments.map((seg, sIdx) => {
                        const seqIdx = seg.seqIdx;
                        const clickable = isChordClickable(seqIdx);
                        return (
                          <React.Fragment key={sIdx}>
                            {seg.spacesBefore > 0
                              ? " ".repeat(seg.spacesBefore)
                              : null}
                            <span
                              data-chord-seq={seqIdx}
                              onClick={
                                clickable
                                  ? () => handleChordClick(seqIdx!)
                                  : undefined
                              }
                              title={
                                clickable
                                  ? "Toque para sincronizar a partir deste acorde"
                                  : undefined
                              }
                              className={`${getChordStateClasses(seqIdx, false)} ${
                                clickable ? "cursor-pointer" : ""
                              }`}
                            >
                              {seg.chord}
                              {getChordDurationBadge(seqIdx)}
                            </span>
                          </React.Fragment>
                        );
                      })}
                    </div>
                  )}
                  {(chunk.lyric.length > 0 || chunk.segments.length === 0) && (
                    <div className="whitespace-pre text-zinc-900 dark:text-zinc-100">
                      {chunk.lyric || "\u00A0"}
                    </div>
                  )}
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}
