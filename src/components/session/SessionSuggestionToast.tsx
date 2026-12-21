"use client";

import React from "react";
import { Plus, X, Sparkles } from "lucide-react";
import { useLiveSession } from "./LiveSessionProvider";

/**
 * Simple dismissible footer notification displayed to ALL musicians in a live
 * session whenever someone suggests a song with the "+" button.
 */
export function SessionSuggestionToast() {
  const {
    session,
    dismissedSuggestionIds,
    acceptSuggestion,
    dismissSuggestion,
  } = useLiveSession();

  if (!session || session.suggestions.length === 0) return null;

  const visibleSuggestions = session.suggestions.filter(
    (s) => !dismissedSuggestionIds.has(s.id)
  );
  if (visibleSuggestions.length === 0) return null;

  const latest = visibleSuggestions[0];
  const extraCount = visibleSuggestions.length - 1;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-16 z-50 px-3 pb-[env(safe-area-inset-bottom)] sm:bottom-4">
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-auto mx-auto flex max-w-md items-center justify-between gap-2.5 rounded-2xl border border-orange-500/40 bg-zinc-950/95 px-3.5 py-2.5 text-white shadow-xl backdrop-blur-md dark:border-orange-500/50"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-orange-500/20 text-orange-400">
            <Sparkles className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] text-zinc-300">
              <strong className="text-white">{latest.suggestedBy.name}</strong>
              {latest.suggestedBy.instrument
                ? ` (${latest.suggestedBy.instrument})`
                : ""}{" "}
              sugeriu:
              {extraCount > 0 && (
                <span className="ml-1.5 rounded bg-orange-500/25 px-1.5 py-0.5 text-[10px] font-bold text-orange-300">
                  +{extraCount}
                </span>
              )}
            </p>
            <p className="truncate text-xs font-bold leading-snug">
              {latest.song.title}{" "}
              <span className="font-normal text-zinc-400">
                — {latest.song.artist}
              </span>{" "}
              <span className="font-mono text-orange-400">
                ({latest.song.original_key})
              </span>
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => acceptSuggestion(latest.id)}
            className="flex h-8 items-center gap-1 rounded-lg bg-orange-600 px-2.5 text-[11px] font-bold text-white transition hover:bg-orange-500 active:scale-95"
          >
            <Plus className="h-3.5 w-3.5" />
            Fila
          </button>
          <button
            type="button"
            onClick={() => dismissSuggestion(latest.id)}
            aria-label="Fechar sugestão"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
