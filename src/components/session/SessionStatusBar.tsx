"use client";

import React from "react";
import {
  Radio,
  Link2,
  Link2Off,
  ListMusic,
  RotateCcw,
  Music2,
} from "lucide-react";
import { formatSessionCode } from "@/lib/session/sessionReducer";
import { useLiveSession } from "./LiveSessionProvider";

interface SessionStatusBarProps {
  currentSongSlug: string;
  currentSongKey: string;
}

export function SessionStatusBar({
  currentSongSlug,
  currentSongKey,
}: SessionStatusBarProps) {
  const {
    session,
    role,
    participants,
    isConnected,
    connectionError,
    isSynced,
    keyChangeBanner,
    setIsSynced,
    syncNow,
    openSessionModal,
    openQueueDrawer,
  } = useLiveSession();

  if (!session) return null;

  const isOnDifferentSong = Boolean(
    role === "follower" &&
      session.currentSongSlug &&
      session.currentSongSlug !== currentSongSlug
  );

  return (
    <div className="border-t border-emerald-500/25 bg-emerald-500/8 dark:border-emerald-500/20 dark:bg-emerald-950/35">
      <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-xs">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={openSessionModal}
            className={`inline-flex h-7 items-center gap-1.5 rounded-lg px-2 font-mono text-[11px] font-bold transition ${
              isConnected
                ? "bg-emerald-600/15 text-emerald-700 hover:bg-emerald-600/25 dark:text-emerald-300"
                : connectionError
                  ? "bg-red-500/15 text-red-700 hover:bg-red-500/25 dark:text-red-300"
                  : "bg-amber-500/15 text-amber-800 hover:bg-amber-500/25 dark:text-amber-300"
            }`}
          >
            <Radio className={`h-3 w-3 ${isConnected ? "animate-pulse" : ""}`} />
            <span>{formatSessionCode(session.code)}</span>
            <span className="opacity-75">
              {isConnected
                ? `· ${participants.length || 1}`
                : connectionError
                  ? "· Offline"
                  : "· Reconectando"}
            </span>
          </button>

          <button
            type="button"
            onClick={openQueueDrawer}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-zinc-300/80 bg-white/80 px-2 text-[11px] font-bold text-zinc-700 hover:border-orange-500/50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
          >
            <ListMusic className="h-3 w-3 text-orange-500" />
            Fila ({session.queue.length})
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {role === "host" ? (
            <span className="rounded-lg bg-orange-500/15 px-2 py-1 text-[11px] font-bold text-orange-700 dark:text-orange-300">
              Maestro
            </span>
          ) : (
            <>
              {(isOnDifferentSong || !isSynced) && (
                <button
                  type="button"
                  onClick={syncNow}
                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-orange-600 px-2.5 text-[11px] font-bold text-white shadow-xs hover:bg-orange-500 active:scale-95"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span className="max-w-[140px] truncate">
                    {isOnDifferentSong && session.currentSongTitle
                      ? `Ir p/ ${session.currentSongTitle}`
                      : "Voltar ao Maestro"}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setIsSynced(!isSynced)}
                aria-pressed={isSynced}
                className={`inline-flex h-7 items-center gap-1 rounded-lg px-2.5 text-[11px] font-bold transition active:scale-95 ${
                  isSynced
                    ? "bg-emerald-600 text-white"
                    : "border border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-300"
                }`}
              >
                {isSynced ? (
                  <>
                    <Link2 className="h-3 w-3" />
                    Sincronizado
                  </>
                ) : (
                  <>
                    <Link2Off className="h-3 w-3" />
                    Livre
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>

      {keyChangeBanner && (
        <div className="border-t border-orange-500/20 bg-orange-500/15 px-3 py-1 text-center text-[11px] font-semibold text-orange-800 dark:text-orange-200">
          <span className="inline-flex items-center gap-1">
            <Music2 className="h-3 w-3" />
            Tom alterado para{" "}
            <strong className="font-mono">{currentSongKey}</strong> por{" "}
            <strong>{keyChangeBanner.changedBy}</strong>
          </span>
        </div>
      )}
    </div>
  );
}
