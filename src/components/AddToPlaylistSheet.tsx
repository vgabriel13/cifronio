"use client";

import React, { useEffect, useState } from "react";
import { X, Plus, ListMusic, Check, Loader2 } from "lucide-react";
import type { Playlist, SongSummary } from "@/lib/types";
import { formatSemitoneDelta } from "@/lib/music/transpose";

interface AddToPlaylistSheetProps {
  song: SongSummary | null;
  transposeSemitones?: number;
  onClose: () => void;
  onAdded?: (playlistName: string) => void;
}

export function AddToPlaylistSheet({
  song,
  transposeSemitones = 0,
  onClose,
  onAdded,
}: AddToPlaylistSheetProps) {
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!song) return;
    setFeedback(null);
    setLoading(true);
    fetch("/api/playlists")
      .then((r) => r.json())
      .then((data) => setPlaylists(data.playlists ?? []))
      .catch(() => setPlaylists([]))
      .finally(() => setLoading(false));
  }, [song]);

  if (!song) return null;

  const handleAdd = async (playlist: Playlist) => {
    setBusyId(playlist.id);
    setFeedback(null);
    try {
      const res = await fetch(`/api/playlists/${playlist.id}/songs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          songId: song.id,
          transpose_semitones: transposeSemitones,
        }),
      });
      if (res.ok) {
        setFeedback(`Adicionada em "${playlist.name}"!`);
        onAdded?.(playlist.name);
        setTimeout(() => onClose(), 650);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateAndAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const res = await fetch("/api/playlists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newName.trim() }),
      });
      const data = await res.json();
      if (res.ok && data.playlist) {
        setNewName("");
        setPlaylists((prev) => [data.playlist, ...prev]);
        await handleAdd(data.playlist);
      }
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-3xl border border-zinc-200 bg-white p-5 pb-8 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 sm:rounded-2xl sm:pb-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold">Adicionar ao Repertório</h2>
            <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
              {song.title} — {song.artist}
              {transposeSemitones !== 0 && (
                <span className="ml-1.5 font-mono font-semibold text-orange-500">
                  ({formatSemitoneDelta(transposeSemitones)} st)
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {feedback && (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            <Check className="h-4 w-4" />
            {feedback}
          </div>
        )}

        <div className="mt-4 max-h-60 space-y-2 overflow-y-auto">
          {loading ? (
            <div className="flex justify-center py-6">
              <Loader2 className="h-5 w-5 animate-spin text-orange-500" />
            </div>
          ) : playlists.length === 0 ? (
            <p className="py-4 text-center text-xs text-zinc-500">
              Você ainda não tem repertórios. Crie um abaixo!
            </p>
          ) : (
            playlists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                disabled={busyId === pl.id}
                onClick={() => handleAdd(pl)}
                className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl border border-zinc-200 px-3.5 py-2.5 text-left transition hover:border-orange-500/50 hover:bg-orange-500/5 active:scale-[0.99] dark:border-zinc-800"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <ListMusic className="h-5 w-5 shrink-0 text-orange-500" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{pl.name}</p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      {pl.song_count ?? 0}{" "}
                      {(pl.song_count ?? 0) === 1 ? "cifra" : "cifras"}
                    </p>
                  </div>
                </div>
                {busyId === pl.id ? (
                  <Loader2 className="h-4 w-4 animate-spin text-orange-500" />
                ) : (
                  <Plus className="h-5 w-5 text-zinc-400" />
                )}
              </button>
            ))
          )}
        </div>

        {/* Quick create new playlist */}
        <form onSubmit={handleCreateAndAdd} className="mt-4 flex gap-2 border-t border-zinc-200 pt-4 dark:border-zinc-800">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Novo repertório (ex: Churrasco)"
            className="h-12 flex-1 rounded-xl border border-zinc-300 bg-stone-50 px-3 text-sm outline-none focus:border-orange-500 dark:border-zinc-700 dark:bg-zinc-950"
          />
          <button
            type="submit"
            disabled={creating || !newName.trim()}
            className="flex h-12 items-center gap-1.5 rounded-xl bg-orange-600 px-4 text-sm font-bold text-white transition hover:bg-orange-500 disabled:opacity-50"
          >
            {creating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            Criar
          </button>
        </form>
      </div>
    </div>
  );
}
