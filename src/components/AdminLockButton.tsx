"use client";

import React, { useEffect, useState } from "react";
import { Lock, Unlock, ShieldCheck, X, Loader2 } from "lucide-react";

export function AdminLockButton() {
  const [enforced, setEnforced] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [openModal, setOpenModal] = useState(false);
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/auth/session")
      .then((r) => r.json())
      .then((data) => {
        setEnforced(Boolean(data.enforced));
        setAuthenticated(Boolean(data.authenticated));
      })
      .catch(() => {});
  }, []);

  if (!enforced) return null;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Falha ao autenticar.");
        return;
      }
      setAuthenticated(true);
      setPassword("");
      setOpenModal(false);
    } catch {
      setError("Erro de conexão.");
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/session", { method: "DELETE" });
    setAuthenticated(false);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => (authenticated ? handleLogout() : setOpenModal(true))}
        title={
          authenticated
            ? "Modo Edição ativo (clique para bloquear)"
            : "Modo somente leitura (clique para desbloquear edição)"
        }
        aria-label={
          authenticated
            ? "Bloquear Modo Edição"
            : "Desbloquear Modo Edição"
        }
        className={`flex h-10 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition active:scale-95 ${
          authenticated
            ? "border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
            : "border-zinc-200 bg-white text-zinc-600 hover:border-orange-500/50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
        }`}
      >
        {authenticated ? (
          <>
            <Unlock className="h-4 w-4" />
            <span className="hidden sm:inline">Admin</span>
          </>
        ) : (
          <>
            <Lock className="h-4 w-4" />
            <span className="hidden sm:inline">Entrar</span>
          </>
        )}
      </button>

      {openModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={() => setOpenModal(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-orange-500" />
                <h2 className="text-base font-bold">Desbloquear Modo Edição</h2>
              </div>
              <button
                type="button"
                onClick={() => setOpenModal(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">
              A visualização das cifras é pública, mas importar, editar ou excluir
              dados exige sua senha de administrador.
            </p>

            <form onSubmit={handleLogin} className="mt-4 space-y-3">
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Digite sua senha de administrador"
                autoFocus
                required
                className="h-12 w-full rounded-xl border border-zinc-300 bg-stone-50 px-3.5 text-sm outline-none focus:border-orange-500 dark:border-zinc-700 dark:bg-zinc-950"
              />
              {error && (
                <p className="text-xs font-semibold text-red-600 dark:text-red-400">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={loading || !password}
                className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-orange-600 text-sm font-bold text-white transition hover:bg-orange-500 disabled:opacity-60"
              >
                {loading ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Unlock className="h-4 w-4" />
                )}
                Desbloquear
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
