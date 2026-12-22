"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, Save, X } from "lucide-react";
import type { Song } from "@/lib/types";
import { COMMON_GENRES } from "@/lib/music/genres";
import { parseRawCifraText } from "@/lib/music/parser";
import { serializeContentBlocksToRawText } from "@/lib/music/serialize";

interface EditSongModalProps {
  song: Song;
  open: boolean;
  onClose: () => void;
  onUpdated: (updated: Song) => void;
}

export function EditSongModal({
  song,
  open,
  onClose,
  onUpdated,
}: EditSongModalProps) {
  const router = useRouter();
  const [title, setTitle] = useState(song.title);
  const [artist, setArtist] = useState(song.artist);
  const [genre, setGenre] = useState(song.genre);
  const [originalKey, setOriginalKey] = useState(song.original_key);
  const [capo, setCapo] = useState(song.capo);
  const [rawContent, setRawContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTitle(song.title);
      setArtist(song.artist);
      setGenre(song.genre);
      setOriginalKey(song.original_key);
      setCapo(song.capo);
      setRawContent(serializeContentBlocksToRawText(song.content_blocks));
      setError(null);
    }
  }, [open, song]);

  if (!open) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedTitle = title.trim();
    const trimmedArtist = artist.trim();
    if (!trimmedTitle || !trimmedArtist) {
      setError("Título e artista são obrigatórios.");
      return;
    }

    const parsed = parseRawCifraText(rawContent);
    if (parsed.blocks.length === 0) {
      setError("A cifra precisa conter ao menos uma linha de acordes ou letra.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/songs/${song.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: trimmedTitle,
          artist: trimmedArtist,
          genre: genre.trim() || "Outros",
          original_key: originalKey.trim() || "C",
          capo: Math.max(0, Math.min(12, Number(capo) || 0)),
          content_blocks: parsed.blocks,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Falha ao salvar alterações.");
        return;
      }
      onUpdated(data.song as Song);
      onClose();
      router.refresh();
    } catch {
      setError("Erro de conexão ao salvar a cifra.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Editar cifra"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-zinc-950 sm:rounded-3xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-zinc-200 px-5 py-3.5 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <Pencil className="h-4 w-4 text-orange-500" />
            <h2 className="text-base font-bold">Editar Cifra</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar editor"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSave} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Título
                </span>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={160}
                  required
                  className="h-10 w-full rounded-xl border border-zinc-300 bg-stone-50 px-3 text-sm outline-none focus:border-orange-500 dark:border-zinc-700 dark:bg-zinc-900"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Artista
                </span>
                <input
                  type="text"
                  value={artist}
                  onChange={(e) => setArtist(e.target.value)}
                  maxLength={120}
                  required
                  className="h-10 w-full rounded-xl border border-zinc-300 bg-stone-50 px-3 text-sm outline-none focus:border-orange-500 dark:border-zinc-700 dark:bg-zinc-900"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Gênero
                </span>
                <select
                  value={genre}
                  onChange={(e) => setGenre(e.target.value)}
                  className="h-10 w-full rounded-xl border border-zinc-300 bg-stone-50 px-2.5 text-sm outline-none focus:border-orange-500 dark:border-zinc-700 dark:bg-zinc-900"
                >
                  {!COMMON_GENRES.includes(
                    genre as (typeof COMMON_GENRES)[number]
                  ) && <option value={genre}>{genre}</option>}
                  {COMMON_GENRES.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Tom Original
                </span>
                <input
                  type="text"
                  value={originalKey}
                  onChange={(e) => setOriginalKey(e.target.value)}
                  maxLength={8}
                  className="h-10 w-full rounded-xl border border-zinc-300 bg-stone-50 px-3 font-mono text-sm font-bold outline-none focus:border-orange-500 dark:border-zinc-700 dark:bg-zinc-900"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Capo (casa)
                </span>
                <input
                  type="number"
                  min={0}
                  max={12}
                  value={capo}
                  onChange={(e) => setCapo(Number(e.target.value) || 0)}
                  className="h-10 w-full rounded-xl border border-zinc-300 bg-stone-50 px-3 font-mono text-sm outline-none focus:border-orange-500 dark:border-zinc-700 dark:bg-zinc-900"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-600 dark:text-zinc-400">
                  Cifra e Letra (alinhamento monoespaçado)
                </span>
                <span className="text-[11px] text-zinc-400">
                  Seções com [Refrão]
                </span>
              </div>
              <textarea
                value={rawContent}
                onChange={(e) => setRawContent(e.target.value)}
                rows={14}
                spellCheck={false}
                className="w-full rounded-xl border border-zinc-300 bg-stone-50 p-3 font-mono text-xs leading-relaxed whitespace-pre outline-none focus:border-orange-500 dark:border-zinc-700 dark:bg-zinc-900"
              />
            </label>

            {error && (
              <p className="rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-600 dark:text-red-400">
                {error}
              </p>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-2 border-t border-zinc-200 px-5 py-3 dark:border-zinc-800">
            <button
              type="button"
              onClick={onClose}
              className="flex h-10 items-center rounded-xl border border-zinc-300 px-4 text-xs font-semibold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex h-10 items-center gap-1.5 rounded-xl bg-orange-600 px-5 text-xs font-bold text-white transition hover:bg-orange-500 disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Salvar alterações
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
