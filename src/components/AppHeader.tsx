"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Guitar,
  ListMusic,
  Download,
  Sun,
  Moon,
  Database,
  Radio,
} from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";
import { useLiveSession } from "@/components/session/LiveSessionProvider";

interface AppHeaderProps {
  storageMode?: "supabase" | "local";
}

export function AppHeader({ storageMode }: AppHeaderProps) {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const { session, participants, openSessionModal } = useLiveSession();

  const navItems = [
    { href: "/", label: "Catálogo", icon: Guitar },
    { href: "/repertorios", label: "Repertórios", icon: ListMusic },
    { href: "/importar", label: "Importar", icon: Download },
  ];

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-stone-50/95 backdrop-blur-md dark:border-zinc-800/80 dark:bg-zinc-950/95">
        <div className="mx-auto flex h-14 max-w-3xl items-center justify-between px-4">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-lg font-bold tracking-tight"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-600 font-mono text-sm font-extrabold text-white shadow-sm">
              C#
            </span>
            <span>Cifrônio</span>
          </Link>

          <nav className="hidden items-center gap-1 sm:flex">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active =
                item.href === "/"
                  ? pathname === "/"
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors ${
                    active
                      ? "bg-orange-500/15 text-orange-600 dark:text-orange-400"
                      : "text-zinc-600 hover:bg-zinc-200/60 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            {storageMode === "local" && (
              <span
                title="Configure .env.local com suas chaves Supabase para persistência na nuvem"
                className="hidden items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-700 dark:text-amber-400 sm:inline-flex"
              >
                <Database className="h-3 w-3" />
                Modo Local
              </span>
            )}
            <button
              type="button"
              onClick={openSessionModal}
              aria-label={
                session
                  ? `Sessão ativa com ${participants.length || 1} músico(s)`
                  : "Iniciar ou entrar em sessão ao vivo"
              }
              className={`flex h-10 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition active:scale-95 ${
                session
                  ? "border-emerald-500/50 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                  : "border-zinc-200 bg-white text-zinc-700 hover:border-orange-500/50 hover:text-orange-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:text-orange-400"
              }`}
            >
              <Radio
                className={`h-4 w-4 ${session ? "animate-pulse text-emerald-500" : ""}`}
              />
              <span className="hidden sm:inline">
                {session ? `Ao Vivo (${participants.length || 1})` : "Sessão"}
              </span>
              {session && (
                <span className="font-mono text-[11px] sm:hidden">
                  {participants.length || 1}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Alternar tema claro e escuro"
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-700 transition-colors hover:bg-zinc-100 active:scale-95 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              {theme === "dark" ? (
                <Sun className="h-5 w-5 text-amber-400" />
              ) : (
                <Moon className="h-5 w-5 text-zinc-700" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Bottom Navigation Bar (>= 48px touch targets) */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md dark:border-zinc-800 dark:bg-zinc-950/95 sm:hidden">
        <div className="mx-auto grid max-w-3xl grid-cols-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex min-h-[56px] flex-col items-center justify-center gap-1 text-xs font-medium transition-colors ${
                  active
                    ? "text-orange-600 dark:text-orange-400"
                    : "text-zinc-500 dark:text-zinc-400"
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
