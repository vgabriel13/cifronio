"use client";

import React, { useMemo } from "react";
import type { AccidentalPreference, ContentBlock } from "@/lib/types";
import { transposeBlocks } from "@/lib/music/transpose";
import { buildAlignedChordLine } from "@/lib/music/alignment";

interface ChordSheetRendererProps {
  blocks: ContentBlock[];
  semitones?: number;
  accidentalPreference?: AccidentalPreference;
  fontSizePx?: number;
  className?: string;
}

export function ChordSheetRenderer({
  blocks,
  semitones = 0,
  accidentalPreference = "sharp",
  fontSizePx = 15,
  className = "",
}: ChordSheetRendererProps) {
  const renderedBlocks = useMemo(
    () => transposeBlocks(blocks, semitones, accidentalPreference),
    [blocks, semitones, accidentalPreference]
  );

  if (renderedBlocks.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-zinc-500 dark:text-zinc-400">
        Nenhum conteúdo de cifra disponível.
      </p>
    );
  }

  return (
    <div
      className={`cifra-scroll overflow-x-auto pb-4 font-mono ${className}`}
      style={{
        fontSize: `${fontSizePx}px`,
        lineHeight: 1.55,
      }}
    >
      <div className="inline-block min-w-full space-y-2.5">
        {renderedBlocks.map((block, index) => {
          if (block.type === "section") {
            return (
              <div
                key={`sec-${index}`}
                className="pt-4 first:pt-0"
              >
                <span className="inline-block rounded-md bg-zinc-200/80 px-2.5 py-0.5 font-sans text-xs font-bold tracking-wider uppercase text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                  {block.label}
                </span>
              </div>
            );
          }

          if (block.type === "chords_only") {
            return (
              <div
                key={`chords-${index}`}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 py-0.5 font-bold text-orange-600 dark:text-orange-400"
              >
                {block.chords.map((chord, cIdx) => (
                  <span
                    key={`${chord}-${cIdx}`}
                    className="rounded bg-orange-500/10 px-1.5 py-0.5"
                  >
                    {chord}
                  </span>
                ))}
              </div>
            );
          }

          // lyric_line with dynamic chord alignment above syllables
          const aligned = buildAlignedChordLine(block.chords, block.lyric);

          return (
            <div key={`line-${index}`} className="leading-snug">
              {aligned.segments.length > 0 && (
                <div
                  className="whitespace-pre font-bold text-orange-600 select-none dark:text-orange-400"
                  aria-label={`Acordes: ${block.chords.map((c) => c.chord).join(", ")}`}
                >
                  {aligned.segments.map((seg, sIdx) => (
                    <React.Fragment key={sIdx}>
                      {seg.spacesBefore > 0 ? " ".repeat(seg.spacesBefore) : null}
                      <span>{seg.chord}</span>
                    </React.Fragment>
                  ))}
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
