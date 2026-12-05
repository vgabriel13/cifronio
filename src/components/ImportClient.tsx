"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Link2,
  FileText,
  Sparkles,
  Check,
  AlertTriangle,
  Loader2,
  Smartphone,
  RotateCcw,
} from "lucide-react";
import type { ExtractedCifra } from "@/lib/types";
import { ChordSheetRenderer } from "@/components/ChordSheetRenderer";
import {
  formatSemitoneDelta,
  inferAccidentalPreference,
  transposeKey,
} from "@/lib/music/transpose";
import { COMMON_GENRES } from "@/lib/music/genres";

const EXAMPLE_RAW_CIFRA = `Tom: G
Gênero: Samba
Capotraste: 0

[Intro] G  D/F#  Em7  C9

[Primeira Parte]
G                D/F#
Quando o sol aparece na janela
Em7                  C9
Pego o violão e sigo o som da melodia
Am7       G/B      C9        D4
Cada acorde traz a paz do nosso dia

[Refrão]
G              D/F#
Canta comigo sem ter pressa de acabar
Em7            C9         D
Nossa roda faz a noite iluminar`;

const COMMON_KEYS = [
  "C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B",
  "Cm", "C#m", "Dm", "D#m", "Ebm", "Em", "Fm", "F#m", "Gm", "G#m", "Am", "Bbm", "Bm",
];

export function ImportClient() {
  const router = useRouter();
  const [mode, setMode] = useState<"url" | "raw">("url");
  const [urlInput, setUrlInput] = useState("");
  const [rawInput, setRawInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Review / Preview state
  const [draft, setDraft] = useState<ExtractedCifra | null>(null);
  const [previewSemitones, setPreviewSemitones] = useState(0);

  const handleExtract = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    setPreviewSemitones(0);

    try {
      const payload =
        mode === "url"
          ? { mode: "url", url: urlInput }
          : { mode: "raw", rawText: rawInput };

      const res = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Não foi possível extrair a cifra.");
        return;
      }

      setDraft(data as ExtractedCifra);
    } catch {
      setError(
        "Erro de conexão ao processar a cifra. Tente o modo Texto Bruto."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!draft) return;
    if (!draft.title.trim() || !draft.artist.trim()) {
      setError("Preencha o Título e o Artista antes de salvar.");
      return;
    }

    setError(null);
    setSaving(true);

    try {
      const res = await fetch("/api/songs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: draft.title.trim(),
          artist: draft.artist.trim(),
          genre: draft.genre?.trim() || "Outros",
          original_key: draft.original_key.trim() || "C",
          capo: Number(draft.capo) || 0,
          source_url: draft.source_url,
          content_blocks: draft.content_blocks,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Falha ao salvar no banco de dados.");
        return;
      }

      router.push(`/cifra/${data.song.slug}`);
      router.refresh();
    } catch {
      setError("Erro de rede ao salvar a cifra.");
    } finally {
      setSaving(false);
    }
  };

  const previewPref = draft
    ? inferAccidentalPreference(draft.original_key)
    : "sharp";

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 pt-5 pb-24">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Importar Cifra</h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Extraia diretamente do Cifra Club por URL ou cole o texto bruto para
          converter em blocos estruturados.
        </p>
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-2 gap-2 rounded-xl bg-zinc-200/70 p-1 dark:bg-zinc-900">
        <button
          type="button"
          onClick={() => {
            setMode("url");
            setError(null);
          }}
          className={`flex min-h-[48px] items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-all ${
            mode === "url"
              ? "bg-white text-zinc-950 shadow-sm dark:bg-zinc-800 dark:text-white"
              : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
          }`}
        >
          <Link2 className="h-4 w-4" />
          Modo URL
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("raw");
            setError(null);
          }}
          className={`flex min-h-[48px] items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-all ${
            mode === "raw"
              ? "bg-white text-zinc-950 shadow-sm dark:bg-zinc-800 dark:text-white"
              : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
          }`}
        >
          <FileText className="h-4 w-4" />
          Texto Bruto
        </button>
      </div>

      {/* Input Form */}
      <form
        onSubmit={handleExtract}
        className="space-y-4 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60"
      >
        {mode === "url" ? (
          <div className="space-y-2">
            <label
              htmlFor="cifra-url"
              className="block text-sm font-medium text-zinc-700 dark:text-zinc-300"
            >
              Link da cifra no Cifra Club
            </label>
            <input
              id="cifra-url"
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://www.cifraclub.com.br/legiao-urbana/tempo-perdido/"
              required
              className="h-12 w-full rounded-xl border border-zinc-300 bg-stone-50 px-3.5 text-sm outline-none transition focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 dark:border-zinc-700 dark:bg-zinc-950"
            />
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Extração instantânea via servidor (sem navegador headless). Se a
              página estiver indisponível, alterne para{" "}
              <button
                type="button"
                onClick={() => setMode("raw")}
                className="font-semibold text-orange-600 underline dark:text-orange-400"
              >
                Texto Bruto
              </button>
              .
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="cifra-raw"
                className="block text-sm font-medium text-zinc-700 dark:text-zinc-300"
              >
                Cole a cifra (acordes acima da letra)
              </label>
              <button
                type="button"
                onClick={() => setRawInput(EXAMPLE_RAW_CIFRA)}
                className="text-xs font-semibold text-orange-600 hover:underline dark:text-orange-400"
              >
                Preencher exemplo
              </button>
            </div>
            <textarea
              id="cifra-raw"
              rows={10}
              value={rawInput}
              onChange={(e) => setRawInput(e.target.value)}
              placeholder={"[Intro] C  G/B  Am7  F\n\nC             G/B\nLinha da letra aqui..."}
              required
              className="w-full rounded-xl border border-zinc-300 bg-stone-50 p-3.5 font-mono text-xs leading-relaxed outline-none transition focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 dark:border-zinc-700 dark:bg-zinc-950"
            />
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-5 text-sm font-bold text-white shadow-sm transition hover:bg-orange-500 active:scale-[0.99] disabled:opacity-60"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Processando cifra...
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4" />
              {mode === "url" ? "Extrair e Visualizar" : "Converter e Visualizar"}
            </>
          )}
        </button>
      </form>

      {/* Error Alert */}
      {error && (
        <div className="flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-700 dark:text-red-300">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>{error}</div>
        </div>
      )}

      {/* Review & Mobile Preview Panel */}
      {draft && (
        <section className="space-y-5 rounded-2xl border-2 border-orange-500/40 bg-white p-4 shadow-md dark:bg-zinc-900/80 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 pb-3 dark:border-zinc-800">
            <div>
              <h2 className="text-lg font-bold">Revisão antes de salvar</h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {draft.content_blocks.length} blocos estruturados extraídos (tom
                original preservado)
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setDraft(null);
                setPreviewSemitones(0);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-zinc-300 px-3 text-xs font-semibold text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Limpar
            </button>
          </div>

          {draft.warnings && draft.warnings.length > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
              {draft.warnings.map((w, idx) => (
                <p key={idx}>{w}</p>
              ))}
            </div>
          )}

          {/* Editable Metadata */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                Título da Música *
              </label>
              <input
                type="text"
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                placeholder="Ex: Tempo Perdido"
                className="h-11 w-full rounded-xl border border-zinc-300 bg-stone-50 px-3 text-sm font-medium outline-none focus:border-orange-500 dark:border-zinc-700 dark:bg-zinc-950"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                Artista *
              </label>
              <input
                type="text"
                value={draft.artist}
                onChange={(e) => setDraft({ ...draft, artist: e.target.value })}
                placeholder="Ex: Legião Urbana"
                className="h-11 w-full rounded-xl border border-zinc-300 bg-stone-50 px-3 text-sm font-medium outline-none focus:border-orange-500 dark:border-zinc-700 dark:bg-zinc-950"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                Gênero Musical
              </label>
              <select
                value={
                  (COMMON_GENRES as readonly string[]).includes(draft.genre)
                    ? draft.genre
                    : draft.genre || "Outros"
                }
                onChange={(e) => setDraft({ ...draft, genre: e.target.value })}
                className="h-11 w-full rounded-xl border border-zinc-300 bg-stone-50 px-3 text-sm font-medium outline-none focus:border-orange-500 dark:border-zinc-700 dark:bg-zinc-950"
              >
                {draft.genre &&
                  !(COMMON_GENRES as readonly string[]).includes(draft.genre) && (
                    <option value={draft.genre}>{draft.genre}</option>
                  )}
                {COMMON_GENRES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                Tom Original (forma dos acordes)
              </label>
              <select
                value={
                  COMMON_KEYS.includes(draft.original_key)
                    ? draft.original_key
                    : "C"
                }
                onChange={(e) =>
                  setDraft({ ...draft, original_key: e.target.value })
                }
                className="h-11 w-full rounded-xl border border-zinc-300 bg-stone-50 px-3 font-mono text-sm font-bold outline-none focus:border-orange-500 dark:border-zinc-700 dark:bg-zinc-950"
              >
                {COMMON_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                Capotraste (casa)
              </label>
              <input
                type="number"
                min={0}
                max={12}
                value={draft.capo}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    capo: Math.max(0, Math.min(12, Number(e.target.value) || 0)),
                  })
                }
                className="h-11 w-full rounded-xl border border-zinc-300 bg-stone-50 px-3 font-mono text-sm font-bold outline-none focus:border-orange-500 dark:border-zinc-700 dark:bg-zinc-950"
              />
            </div>
          </div>

          {/* Mobile Visual Preview Frame */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                <Smartphone className="h-4 w-4 text-orange-500" />
                Preview Mobile (teste de transposição)
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPreviewSemitones((s) => (s <= -11 ? 0 : s - 1))}
                  className="h-8 w-8 rounded-lg border border-zinc-300 font-mono text-xs font-bold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                >
                  -1
                </button>
                <span className="min-w-[80px] text-center font-mono text-xs font-bold text-orange-600 dark:text-orange-400">
                  {transposeKey(draft.original_key, previewSemitones, previewPref)}
                  {previewSemitones !== 0
                    ? ` (${formatSemitoneDelta(previewSemitones)})`
                    : ""}
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewSemitones((s) => (s >= 11 ? 0 : s + 1))}
                  className="h-8 w-8 rounded-lg border border-zinc-300 font-mono text-xs font-bold hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                >
                  +1
                </button>
              </div>
            </div>

            <div className="mx-auto max-w-[390px] rounded-2xl border border-zinc-300 bg-stone-50 p-4 shadow-inner dark:border-zinc-700 dark:bg-zinc-950">
              <div className="mb-3 border-b border-zinc-200 pb-2 dark:border-zinc-800">
                <p className="truncate font-bold">
                  {draft.title || "Título da música"}
                </p>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                  <span>{draft.artist || "Artista"}</span>
                  {draft.genre && (
                    <span className="rounded bg-zinc-200/80 px-1.5 py-0.5 font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                      {draft.genre}
                    </span>
                  )}
                  {draft.capo > 0 && (
                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono font-semibold text-amber-600 dark:text-amber-400">
                      Capo {draft.capo}ª
                    </span>
                  )}
                </div>
              </div>
              <div className="max-h-80 overflow-y-auto">
                <ChordSheetRenderer
                  blocks={draft.content_blocks}
                  semitones={previewSemitones}
                  accidentalPreference={previewPref}
                  fontSizePx={13}
                />
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="flex h-13 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 text-base font-bold text-white shadow-sm transition hover:bg-emerald-500 active:scale-[0.99] disabled:opacity-60"
          >
            {saving ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin" />
                Salvando cifra...
              </>
            ) : (
              <>
                <Check className="h-5 w-5" />
                Confirmar e Salvar Cifra
              </>
            )}
          </button>
        </section>
      )}
    </div>
  );
}
