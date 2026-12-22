"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ListMusic,
  Plus,
  Pencil,
  Trash2,
  Check,
  X,
  ChevronRight,
  Smartphone,
  Download,
  Upload,
} from "lucide-react";
import type { Playlist } from "@/lib/types";
import {
  createLocalPlaylist,
  deleteLocalPlaylist,
  exportLocalPlaylistsBackup,
  importLocalPlaylistsBackup,
  listLocalPlaylists,
  mergePlaylists,
  subscribeLocalStore,
  updateLocalPlaylist,
} from "@/lib/storage/localUserStore";

interface PlaylistsClientProps {
  initialPlaylists: Playlist[];
}

export function PlaylistsClient({ initialPlaylists }: PlaylistsClientProps) {
  const [playlists, setPlaylists] = useState<Playlist[]>(initialPlaylists);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Edit inline state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");

  useEffect(() => {
    const sync = () => {
      setPlaylists(mergePlaylists(listLocalPlaylists(), initialPlaylists));
    };
    sync();
    return subscribeLocalStore(sync);
  }, [initialPlaylists]);

  const flashFeedback = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(null), 2400);
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) return;

    const created = createLocalPlaylist(trimmedName, description.trim());
    setPlaylists(mergePlaylists(listLocalPlaylists(), initialPlaylists));
    setName("");
    setDescription("");
    flashFeedback(`Repertório "${created.name}" salvo neste dispositivo!`);
  };

  const startEdit = (pl: Playlist) => {
    setEditingId(pl.id);
    setEditName(pl.name);
    setEditDescription(pl.description);
  };

  const handleSaveEdit = (pl: Playlist) => {
    if (!editName.trim()) return;
    updateLocalPlaylist(
      pl.id,
      { name: editName.trim(), description: editDescription.trim() },
      pl
    );
    setPlaylists(mergePlaylists(listLocalPlaylists(), initialPlaylists));
    setEditingId(null);
    flashFeedback("Repertório atualizado!");
  };

  const handleDelete = (pl: Playlist) => {
    const confirmed = window.confirm(
      `Excluir o repertório "${pl.name}"? As cifras continuarão salvas no catálogo.`
    );
    if (!confirmed) return;

    deleteLocalPlaylist(pl.id);
    setPlaylists(mergePlaylists(listLocalPlaylists(), initialPlaylists));
    flashFeedback(`Repertório "${pl.name}" removido.`);
  };

  const handleExport = () => {
    try {
      const json = exportLocalPlaylistsBackup();
      const blob = new Blob([json], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cifronio-repertorios-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      flashFeedback("Backup dos repertórios exportado!");
    } catch {
      flashFeedback("Não foi possível exportar o backup.");
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const { importedPlaylists, importedSongMemories } =
        importLocalPlaylistsBackup(text);
      setPlaylists(mergePlaylists(listLocalPlaylists(), initialPlaylists));
      flashFeedback(
        `Importados ${importedPlaylists} ${importedPlaylists === 1 ? "repertório" : "repertórios"} e ${importedSongMemories} tons salvos!`
      );
    } catch (err) {
      flashFeedback(
        err instanceof Error ? err.message : "Arquivo de backup inválido."
      );
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 pt-5 pb-24">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-2xl font-bold tracking-tight">Meus Repertórios</h1>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              <Smartphone className="h-3.5 w-3.5" />
              Salvo no seu dispositivo
            </span>
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 text-[11px] font-bold text-zinc-700 transition hover:border-orange-500/50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
            >
              <Download className="h-3.5 w-3.5" />
              Exportar
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-zinc-300 bg-white px-2.5 text-[11px] font-bold text-zinc-700 transition hover:border-orange-500/50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
            >
              <Upload className="h-3.5 w-3.5" />
              Importar
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleImportFile}
              className="hidden"
            />
          </div>
        </div>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Crie listas para ensaios, rodas de violão ou shows, com ordem e tom
          personalizados — sem precisar de conta ou login.
        </p>
      </div>

      {/* Create Playlist Form */}
      <form
        onSubmit={handleCreate}
        className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-xs dark:border-zinc-800 dark:bg-zinc-900/60"
      >
        <h2 className="text-sm font-bold">Novo Repertório</h2>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nome (ex: Roda de Violão — Sábado)"
            required
            className="h-12 rounded-xl border border-zinc-300 bg-stone-50 px-3.5 text-sm outline-none focus:border-orange-500 dark:border-zinc-700 dark:bg-zinc-950"
          />
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Descrição opcional (ex: MPB e Pop Rock)"
            className="h-12 rounded-xl border border-zinc-300 bg-stone-50 px-3.5 text-sm outline-none focus:border-orange-500 dark:border-zinc-700 dark:bg-zinc-950"
          />
        </div>
        <button
          type="submit"
          disabled={!name.trim()}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-5 text-sm font-bold text-white shadow-xs transition hover:bg-orange-500 active:scale-[0.99] disabled:opacity-50 sm:w-auto"
        >
          <Plus className="h-4 w-4" />
          Criar Repertório
        </button>
      </form>

      {feedback && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/12 px-4 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          <Check className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Playlists List */}
      <div className="space-y-3">
        {playlists.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-300 bg-white/60 p-8 text-center dark:border-zinc-800 dark:bg-zinc-900/40">
            <ListMusic className="mx-auto h-8 w-8 text-zinc-400" />
            <p className="mt-3 font-semibold">Nenhum repertório criado ainda</p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Use o formulário acima para montar sua primeira lista.
            </p>
          </div>
        ) : (
          playlists.map((pl) => {
            const isEditing = editingId === pl.id;
            return (
              <div
                key={pl.id}
                className="rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-xs dark:border-zinc-800 dark:bg-zinc-900/70"
              >
                {isEditing ? (
                  <div className="space-y-2.5">
                    <input
                      type="text"
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="h-11 w-full rounded-xl border border-orange-500 bg-stone-50 px-3 text-sm font-semibold outline-none dark:bg-zinc-950"
                    />
                    <input
                      type="text"
                      value={editDescription}
                      onChange={(e) => setEditDescription(e.target.value)}
                      placeholder="Descrição"
                      className="h-11 w-full rounded-xl border border-zinc-300 bg-stone-50 px-3 text-sm outline-none dark:border-zinc-700 dark:bg-zinc-950"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="flex h-10 items-center gap-1 rounded-xl border border-zinc-300 px-3 text-xs font-semibold dark:border-zinc-700"
                      >
                        <X className="h-4 w-4" />
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveEdit(pl)}
                        className="flex h-10 items-center gap-1 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white"
                      >
                        <Check className="h-4 w-4" />
                        Salvar
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <Link
                      href={`/repertorios/${pl.id}`}
                      className="flex min-h-[52px] min-w-0 flex-1 items-center gap-3"
                    >
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-orange-500/12 text-orange-600 dark:text-orange-400">
                        <ListMusic className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate text-base font-bold">
                          {pl.name}
                        </h3>
                        <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                          {pl.song_count ?? 0}{" "}
                          {(pl.song_count ?? 0) === 1 ? "música" : "músicas"}
                          {pl.description ? ` • ${pl.description}` : ""}
                        </p>
                      </div>
                    </Link>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => startEdit(pl)}
                        aria-label={`Renomear ${pl.name}`}
                        className="flex h-11 w-11 items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(pl)}
                        aria-label={`Excluir ${pl.name}`}
                        className="flex h-11 w-11 items-center justify-center rounded-xl text-zinc-500 hover:bg-red-500/10 hover:text-red-500"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                      <Link
                        href={`/repertorios/${pl.id}`}
                        aria-label={`Abrir ${pl.name}`}
                        className="flex h-11 w-9 items-center justify-center rounded-xl text-zinc-400 hover:text-orange-500"
                      >
                        <ChevronRight className="h-5 w-5" />
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
