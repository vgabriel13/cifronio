"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Radio, Loader2, ArrowRight, ListMusic, Home } from "lucide-react";
import { formatSessionCode, normalizeSessionCode } from "@/lib/session/sessionReducer";
import { useLiveSession } from "./LiveSessionProvider";

const INSTRUMENT_CHIPS = [
  "Violão",
  "Guitarra",
  "Teclado",
  "Baixo",
  "Cavaquinho",
  "Voz",
  "Bateria",
];

export function JoinSessionClient({ rawCode }: { rawCode: string }) {
  const router = useRouter();
  const code = normalizeSessionCode(rawCode);
  const {
    profile,
    session,
    isConnected,
    joinSession,
    openQueueDrawer,
  } = useLiveSession();

  const [name, setName] = useState(profile.name === "Músico" ? "" : profile.name);
  const [instrument, setInstrument] = useState(profile.instrument);
  const [connecting, setConnecting] = useState(false);
  const [joinedAttempted, setJoinedAttempted] = useState(false);

  const isInTargetSession = Boolean(session && session.code === code);

  // Sync local inputs once profile hydrates from localStorage
  useEffect(() => {
    if (!joinedAttempted && profile.clientId !== "ssr") {
      setName((prev) => prev || (profile.name === "Músico" ? "" : profile.name));
      setInstrument((prev) => prev || profile.instrument);
    }
  }, [profile.clientId, profile.name, profile.instrument, joinedAttempted]);

  // Redirect automatically as soon as the maestro's current song arrives in snapshot
  useEffect(() => {
    if (isInTargetSession && session?.currentSongSlug) {
      router.replace(`/cifra/${session.currentSongSlug}`);
    }
  }, [isInTargetSession, session?.currentSongSlug, router]);

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length < 4) return;
    setConnecting(true);
    setJoinedAttempted(true);
    try {
      await joinSession(code, {
        name: name.trim() || "Acompanhante",
        instrument: instrument.trim(),
      });
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center px-4 py-10">
      <div className="w-full space-y-5 rounded-3xl border border-zinc-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-950">
        <div className="text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <Radio className={`h-6 w-6 ${isInTargetSession ? "animate-pulse" : ""}`} />
          </span>
          <h1 className="mt-3 text-xl font-bold">
            Sessão{" "}
            <span className="font-mono text-orange-600 dark:text-orange-400">
              {formatSessionCode(code)}
            </span>
          </h1>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            {isInTargetSession
              ? session?.currentSongSlug
                ? "Abrindo a cifra atual do maestro..."
                : "Conectado! Aguardando o maestro abrir uma cifra."
              : "Informe seu nome e instrumento para entrar na sincronia."}
          </p>
        </div>

        {!isInTargetSession ? (
          <form onSubmit={handleJoin} className="space-y-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                Seu nome ou apelido
              </label>
              <input
                type="text"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Lucas"
                maxLength={28}
                className="h-12 w-full rounded-xl border border-zinc-300 bg-stone-50 px-3.5 text-sm font-medium outline-none focus:border-emerald-500 dark:border-zinc-700 dark:bg-zinc-900"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                Instrumento (opcional)
              </label>
              <input
                type="text"
                value={instrument}
                onChange={(e) => setInstrument(e.target.value)}
                placeholder="Ex.: Teclado"
                maxLength={24}
                className="h-11 w-full rounded-xl border border-zinc-300 bg-stone-50 px-3.5 text-sm outline-none focus:border-emerald-500 dark:border-zinc-700 dark:bg-zinc-900"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {INSTRUMENT_CHIPS.map((inst) => (
                  <button
                    key={inst}
                    type="button"
                    onClick={() => setInstrument(inst)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                      instrument === inst
                        ? "bg-emerald-600 text-white"
                        : "border border-zinc-200 bg-white text-zinc-600 hover:border-emerald-500/60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                    }`}
                  >
                    {inst}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={connecting || code.length < 4}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-500 active:scale-[0.99] disabled:opacity-60"
            >
              {connecting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Conectando...
                </>
              ) : (
                <>
                  Entrar na Sessão
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </button>
          </form>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-center gap-2 rounded-xl bg-emerald-500/10 py-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
              <Loader2 className="h-4 w-4 animate-spin" />
              {isConnected
                ? "Sincronizando com o maestro..."
                : "Conectando ao canal em tempo real..."}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={openQueueDrawer}
                className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-orange-600 px-3 text-xs font-bold text-white"
              >
                <ListMusic className="h-4 w-4" />
                Ver Fila ({session?.queue.length ?? 0})
              </button>
              <Link
                href="/"
                className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-zinc-300 bg-stone-50 px-3 text-xs font-bold text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              >
                <Home className="h-4 w-4" />
                Ir ao Catálogo
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
