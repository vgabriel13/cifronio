"use client";

import React, { useMemo } from "react";
import type { AccidentalPreference, ContentBlock } from "@/lib/types";
import { parseChord, transposeBlocks } from "@/lib/music/transpose";
import { buildAlignedChordLine } from "@/lib/music/alignment";

export interface ChordSheetAudioSyncProps {
  enabled: boolean;
  activeChordIndex: number;
  matchedIndices: Set<number>;
  onSelectChord?: (seqIndex: number) => void;
}

interface ChordSheetRendererProps {
  blocks: ContentBlock[];
  semitones?: number;
  accidentalPreference?: AccidentalPreference;
  fontSizePx?: number;
  className?: string;
  audioSync?: ChordSheetAudioSyncProps;
}

export function ChordSheetRenderer({
  blocks,
  semitones = 0,
  accidentalPreference = "sharp",
  fontSizePx = 15,
  className = "",
  audioSync,
}: ChordSheetRendererProps) {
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

  const syncEnabled = Boolean(audioSync?.enabled);

  const getChordStateClasses = (seqIdx: number | undefined, isPill: boolean) => {
    if (!syncEnabled || seqIdx === undefined) {
      return isPill ? "rounded bg-orange-500/10 px-1.5 py-0.5" : "";
    }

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

    return isPill
      ? "rounded bg-orange-500/10 px-1.5 py-0.5 opacity-80 transition-opacity hover:opacity-100"
      : "opacity-85 transition-opacity hover:opacity-100";
  };

  return (
    <div
      className={`cifra-scroll overflow-x-auto pb-4 font-mono ${className}`}
      style={{
        fontSize: `${fontSizePx}px`,
        lineHeight: 1.55,
      }}
    >
      <div className="inline-block min-w-full space-y-2.5">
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
                className="flex flex-wrap items-center gap-x-3 gap-y-1 py-0.5 font-bold text-orange-600 dark:text-orange-400"
              >
                {block.chords.map((chord, cIdx) => {
                  const seqIdx = chordSeqMap.get(`${blockIndex}:${cIdx}`);
                  const clickable = syncEnabled && seqIdx !== undefined;
                  return (
                    <span
                      key={`${chord}-${cIdx}`}
                      data-chord-seq={seqIdx}
                      onClick={
                        clickable
                          ? () => audioSync?.onSelectChord?.(seqIdx)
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
                    </span>
                  );
                })}
              </div>
            );
          }

          // lyric_line with dynamic chord alignment above syllables
          // Keep original indices aligned by sorting a paired array
          const indexedChords = block.chords
            .map((pos, originalChordIdx) => ({
              pos,
              seqIdx: chordSeqMap.get(`${blockIndex}:${originalChordIdx}`),
            }))
            .sort((a, b) => a.pos.charIndex - b.pos.charIndex);

          const aligned = buildAlignedChordLine(
            indexedChords.map((x) => x.pos),
            block.lyric
          );

          return (
            <div key={`line-${blockIndex}`} className="leading-snug">
              {aligned.segments.length > 0 && (
                <div
                  className="whitespace-pre font-bold text-orange-600 select-none dark:text-orange-400"
                  aria-label={`Acordes: ${block.chords.map((c) => c.chord).join(", ")}`}
                >
                  {aligned.segments.map((seg, sIdx) => {
                    const seqIdx = indexedChords[sIdx]?.seqIdx;
                    const clickable = syncEnabled && seqIdx !== undefined;
                    return (
                      <React.Fragment key={sIdx}>
                        {seg.spacesBefore > 0
                          ? " ".repeat(seg.spacesBefore)
                          : null}
                        <span
                          data-chord-seq={seqIdx}
                          onClick={
                            clickable
                              ? () => audioSync?.onSelectChord?.(seqIdx)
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
                        </span>
                      </React.Fragment>
                    );
                  })}
                </div>
              )}
              <div className="whitespace-pre text-zinc-900 dark:text-zinc-100">
                {block.lyric || "\u00A0"}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
