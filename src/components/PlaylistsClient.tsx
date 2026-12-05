"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ListMusic,
  Plus,
  Pencil,
  Trash2,
  Check,
  X,
  ChevronRight,
  Loader2,
} from "lucide-react";
import type { Playlist } from "@/lib/types";

interface PlaylistsClientProps {
  initialPlaylists: Playlist[];
}

export function PlaylistsClient({ initialPlaylists }: PlaylistsClientProps) {
  const [playlists, setPlaylists] = useState<Playlist[]>(initialPlaylists);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [creating, setCreating] = useState(false);

  // Edit inline state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    try {
      const res = await fetch("/api/playlists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok && data.playlist) {
        setPlaylists((prev) => [data.playlist, ...prev]);
        setName("");
        setDescription("");
      }
    } finally {
      setCreating(false);
    }
  };

  const startEdit = (pl: Playlist) => {
    setEditingId(pl.id);
    setEditName(pl.name);
    setEditDescription(pl.description);
  };

  const handleSaveEdit = async (id: string) => {
    if (!editName.trim()) return;
    setBusyId(id);
    try {
      const res = await fetch(`/api/playlists/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName.trim(),
          description: editDescription.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok && data.playlist) {
        setPlaylists((prev) =>
          prev.map((p) =>
            p.id === id
              ? {
                  ...p,
                  name: data.playlist.name,
                  description: data.playlist.description,
                }
              : p
          )
        );
        setEditingId(null);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (pl: Playlist) => {
    const confirmed = window.confirm(
      `Excluir o repertório "${pl.name}"? As cifras continuarão salvas no catálogo.`
    );
    if (!confirmed) return;

    setBusyId(pl.id);
    try {
      const res = await fetch(`/api/playlists/${pl.id}`, {
        method: "DELETE",
      });
      if (res.ok) {
        setPlaylists((prev) => prev.filter((p) => p.id !== pl.id));
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 pt-5 pb-24">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Meus Repertórios</h1>
        <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
          Crie listas para ensaios, rodas de violão ou shows, com ordem e tom
          personalizados para cada música.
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
          disabled={creating || !name.trim()}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-5 text-sm font-bold text-white shadow-xs transition hover:bg-orange-500 disabled:opacity-50 sm:w-auto"
        >
          {creating ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Plus className="h-4 w-4" />
          )}
          Criar Repertório
        </button>
      </form>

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
                        disabled={busyId === pl.id}
                        onClick={() => handleSaveEdit(pl.id)}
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
                        disabled={busyId === pl.id}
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
