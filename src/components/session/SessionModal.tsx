"use client";

import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import {
  X,
  Radio,
  Copy,
  Check,
  Users,
  Crown,
  Link2,
  Link2Off,
  ListMusic,
  LogOut,
  ArrowRight,
} from "lucide-react";
import { useLiveSession } from "./LiveSessionProvider";
import { formatSessionCode, normalizeSessionCode } from "@/lib/session/sessionReducer";

const INSTRUMENT_CHIPS = [
  "Violão",
  "Guitarra",
  "Teclado",
  "Baixo",
  "Cavaquinho",
  "Voz",
  "Bateria",
];

export function SessionModal() {
  const {
    profile,
    session,
    role,
    participants,
    isConnected,
    connectionError,
    transportMode,
    sessionModalOpen,
    updateProfile,
    closeSessionModal,
    openQueueDrawer,
    createSession,
    joinSession,
    leaveSession,
  } = useLiveSession();

  const [name, setName] = useState(profile.name);
  const [instrument, setInstrument] = useState(profile.instrument);
  const [joinCodeInput, setJoinCodeInput] = useState("");
  const [qrSvg, setQrSvg] = useState<string>("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (sessionModalOpen) {
      setName(profile.name);
      setInstrument(profile.instrument);
    }
  }, [sessionModalOpen, profile.name, profile.instrument]);

  const joinUrl =
    session && typeof window !== "undefined"
      ? `${window.location.origin}/sessao/${session.code}`
      : "";

  useEffect(() => {
    if (!sessionModalOpen || !session || !joinUrl) {
      setQrSvg("");
      return;
    }
    let cancelled = false;
    QRCode.toString(joinUrl, {
      type: "svg",
      margin: 1,
      width: 220,
      color: {
        dark: "#09090b",
        light: "#ffffff",
      },
    })
      .then((svg) => {
        if (!cancelled) setQrSvg(svg);
      })
      .catch(() => {
        if (!cancelled) setQrSvg("");
      });
    return () => {
      cancelled = true;
    };
  }, [sessionModalOpen, session, joinUrl]);

  if (!sessionModalOpen) return null;

  const handleStartHost = async () => {
    setBusy(true);
    try {
      updateProfile(name, instrument);
      await createSession();
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeSessionCode(joinCodeInput);
    if (clean.length < 4) return;
    setBusy(true);
    try {
      await joinSession(clean, { name, instrument });
      setJoinCodeInput("");
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!joinUrl) return;
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback silent
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={closeSessionModal}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Sessão sincronizada ao vivo"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-950 sm:rounded-3xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-3">
          <div className="flex items-center gap-2.5">
            <span
              className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                session
                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                  : "bg-orange-500/15 text-orange-600 dark:text-orange-400"
              }`}
            >
              <Radio className={`h-5 w-5 ${session ? "animate-pulse" : ""}`} />
            </span>
            <div>
              <h2 className="text-base font-bold leading-tight">
                {session
                  ? `Sessão ${formatSessionCode(session.code)}`
                  : "Sessão ao Vivo"}
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                {session
                  ? role === "host"
                    ? "Você é o Maestro"
                    : "Conectado como acompanhante"
                  : "Sincronize cifras, tom e compasso com a banda"}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeSessionModal}
            aria-label="Fechar janela de sessão"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {!session ? (
          <div className="space-y-5 pt-2">
            {/* Profile setup */}
            <div className="space-y-3 rounded-2xl border border-zinc-200 bg-stone-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-900/60">
              <div>
                <label className="mb-1 block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                  Seu nome ou apelido
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex.: Gabriel"
                  maxLength={28}
                  className="h-11 w-full rounded-xl border border-zinc-300 bg-white px-3 text-sm font-medium outline-none focus:border-orange-500 dark:border-zinc-700 dark:bg-zinc-950"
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
                  placeholder="Ex.: Violão"
                  maxLength={24}
                  className="h-10 w-full rounded-xl border border-zinc-300 bg-white px-3 text-sm outline-none focus:border-orange-500 dark:border-zinc-700 dark:bg-zinc-950"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {INSTRUMENT_CHIPS.map((inst) => (
                    <button
                      key={inst}
                      type="button"
                      onClick={() => setInstrument(inst)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                        instrument === inst
                          ? "bg-orange-600 text-white"
                          : "border border-zinc-200 bg-white text-zinc-600 hover:border-orange-400 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                      }`}
                    >
                      {inst}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Host start */}
            <button
              type="button"
              disabled={busy}
              onClick={handleStartHost}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 text-sm font-bold text-white shadow-sm transition hover:bg-orange-500 active:scale-[0.99] disabled:opacity-60"
            >
              <Crown className="h-4 w-4" />
              Iniciar Sessão e Gerar QR Code
            </button>

            {/* Join via code */}
            <form
              onSubmit={handleJoin}
              className="space-y-2 border-t border-zinc-200 pt-4 dark:border-zinc-800"
            >
              <label className="block text-xs font-semibold text-zinc-600 dark:text-zinc-400">
                Ou entre com o código do maestro
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                  placeholder="EX: ABC123"
                  maxLength={7}
                  className="h-11 flex-1 rounded-xl border border-zinc-300 bg-white px-3 font-mono text-sm font-bold tracking-widest uppercase outline-none focus:border-emerald-500 dark:border-zinc-700 dark:bg-zinc-900"
                />
                <button
                  type="submit"
                  disabled={busy || normalizeSessionCode(joinCodeInput).length < 4}
                  className="flex h-11 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                >
                  Entrar
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </form>
          </div>
        ) : (
          <div className="space-y-4 pt-1">
            {connectionError && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-[11px] font-medium text-red-700 dark:text-red-300"
              >
                <strong>Erro de conexão:</strong> {connectionError}
              </div>
            )}

            {transportMode === "local" && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
                <strong>Modo Local (BroadcastChannel):</strong> sincronizando abas
                neste navegador. Configure as chaves Supabase no{" "}
                <code>.env.local</code> para sincronizar entre celulares pela
                internet.
              </div>
            )}

            {/* QR Code card */}
            <div className="flex flex-col items-center rounded-2xl border border-zinc-200 bg-stone-50/80 p-4 text-center dark:border-zinc-800 dark:bg-zinc-900/60">
              {qrSvg ? (
                <div
                  className="overflow-hidden rounded-2xl bg-white p-2.5 shadow-sm [&>svg]:h-[188px] [&>svg]:w-[188px]"
                  dangerouslySetInnerHTML={{ __html: qrSvg }}
                />
              ) : (
                <div className="flex h-[208px] w-[208px] items-center justify-center rounded-2xl bg-white text-xs text-zinc-400">
                  Gerando QR Code...
                </div>
              )}

              <p className="mt-3 font-mono text-2xl font-extrabold tracking-widest text-orange-600 dark:text-orange-400">
                {formatSessionCode(session.code)}
              </p>
              <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                Aponte a câmera do celular para acompanhar a mesma cifra
              </p>

              <button
                type="button"
                onClick={handleCopy}
                className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-4 text-xs font-bold text-zinc-800 transition hover:border-orange-500/50 active:scale-95 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                    Link copiado!
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copiar link de convite
                  </>
                )}
              </button>
            </div>

            {/* Participants */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  <Users className="h-3.5 w-3.5" />
                  Músicos conectados ({participants.length || 1})
                </span>
                <span
                  className={
                    isConnected
                      ? "text-emerald-500"
                      : connectionError
                        ? "text-red-500"
                        : "text-amber-500"
                  }
                >
                  {isConnected
                    ? "Online"
                    : connectionError
                      ? "Offline"
                      : "Reconectando..."}
                </span>
              </div>

              <div className="max-h-36 space-y-1.5 overflow-y-auto">
                {participants.map((p) => (
                  <div
                    key={p.clientId}
                    className="flex items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-800 dark:bg-zinc-900"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-bold">
                        {p.name}
                        {p.clientId === profile.clientId ? " (você)" : ""}
                      </p>
                      {p.instrument && (
                        <p className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                          {p.instrument}
                        </p>
                      )}
                    </div>

                    {p.role === "host" ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-orange-500/15 px-2 py-0.5 text-[10px] font-bold text-orange-700 dark:text-orange-300">
                        <Crown className="h-3 w-3" />
                        Maestro
                      </span>
                    ) : p.isSynced ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                        <Link2 className="h-3 w-3" />
                        Sincronizado
                      </span>
                    ) : (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                        <Link2Off className="h-3 w-3" />
                        Livre
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Footer actions */}
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  closeSessionModal();
                  openQueueDrawer();
                }}
                className="flex h-11 items-center justify-center gap-1.5 rounded-xl bg-orange-600 px-3 text-xs font-bold text-white hover:bg-orange-500"
              >
                <ListMusic className="h-4 w-4" />
                Fila ({session.queue.length})
              </button>
              <button
                type="button"
                onClick={leaveSession}
                className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-red-300 bg-red-500/5 px-3 text-xs font-bold text-red-600 hover:bg-red-500/15 dark:border-red-900/60 dark:text-red-400"
              >
                <LogOut className="h-4 w-4" />
                {role === "host" ? "Encerrar" : "Sair"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
