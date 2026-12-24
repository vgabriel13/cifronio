/**
 * Batch VS Preset Enrichment Script
 * ---------------------------------
 * Populates `public.songs.vs_config` (or `.cifronio-local-data.json` fallback)
 * using the public Deezer API to look up each track's real BPM and mapping
 * `(genre + bpm)` to the best-fitting Brazilian/international substyle.
 *
 * Flags:
 *   --dry-run        Preview changes without writing to the database
 *   --limit=N        Max number of songs to process (default: 50)
 *   --force          Overwrite songs that already have `vs_config`
 *   --genre="Samba"  Filter by a specific genre
 *
 * Example:
 *   npm run enrich:vs -- --dry-run --limit=10
 */

import fs from "fs";
import path from "path";
import { createClient } from "@supabase/supabase-js";
import { buildEnrichedVsPreset } from "@/lib/vs/styles";
import { validateVsConfig } from "@/lib/security/validation";
import type { Song } from "@/lib/types";

interface CliOptions {
  dryRun: boolean;
  limit: number;
  force: boolean;
  genre: string | null;
}

interface SongRow {
  id: string;
  title: string;
  artist: string;
  genre: string;
  vs_config: unknown;
}

function loadEnvLocal(): void {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf-8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

function parseCliArgs(argv: string[]): CliOptions {
  let dryRun = false;
  let limit = 50;
  let force = false;
  let genre: string | null = null;

  for (const arg of argv) {
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--force") {
      force = true;
    } else if (arg.startsWith("--limit=")) {
      const parsed = Number(arg.slice("--limit=".length));
      if (Number.isFinite(parsed) && parsed > 0) {
        limit = Math.min(2000, Math.floor(parsed));
      }
    } else if (arg.startsWith("--genre=")) {
      const g = arg.slice("--genre=".length).trim().replace(/^["']|["']$/g, "");
      if (g) genre = g;
    }
  }

  return { dryRun, limit, force, genre };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sanitizeQueryPart(text: string): string {
  return text.replace(/["']/g, " ").replace(/\s+/g, " ").trim();
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 6000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": "Cifronio-VS-Enricher/1.0" },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function lookupDeezerBpm(artist: string, title: string): Promise<number | null> {
  const cleanArtist = sanitizeQueryPart(artist);
  const cleanTitle = sanitizeQueryPart(title);
  if (!cleanArtist && !cleanTitle) return null;

  const q = encodeURIComponent(`artist:"${cleanArtist}" track:"${cleanTitle}"`);
  const search = await fetchJsonWithTimeout<{
    data?: Array<{ id?: number; title?: string }>;
  }>(`https://api.deezer.com/search?q=${q}&limit=3`);

  const firstId = search?.data?.[0]?.id;
  if (!firstId) return null;

  const track = await fetchJsonWithTimeout<{ bpm?: number }>(
    `https://api.deezer.com/track/${firstId}`
  );
  if (!track || typeof track.bpm !== "number" || track.bpm <= 0) {
    return null;
  }
  return track.bpm;
}

async function run(): Promise<void> {
  loadEnvLocal();
  const opts = parseCliArgs(process.argv.slice(2));
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey =
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  console.log(
    `[enrich:vs] Iniciando (dryRun=${opts.dryRun}, limit=${opts.limit}, force=${opts.force}, genre=${opts.genre ?? "Todos"})`
  );

  if (supabaseUrl && serviceKey) {
    const supabase = createClient(supabaseUrl, serviceKey);
    let query = supabase
      .from("songs")
      .select("id, title, artist, genre, vs_config")
      .order("created_at", { ascending: false })
      .limit(opts.limit);

    if (!opts.force) {
      query = query.is("vs_config", null);
    }
    if (opts.genre) {
      query = query.ilike("genre", opts.genre);
    }

    const { data, error } = await query;
    if (error) {
      if (error.message.toLowerCase().includes("vs_config")) {
        console.error(
          "\n[enrich:vs] A coluna 'vs_config' ainda não existe em public.songs.\n" +
            "Execute primeiro a migration: supabase/migrations/006_add_vs_config.sql\n"
        );
        process.exit(1);
      }
      throw new Error(`Erro ao consultar Supabase: ${error.message}`);
    }

    const rows = (data ?? []) as SongRow[];
    console.log(`[enrich:vs] Encontradas ${rows.length} música(s) no Supabase.`);

    let updated = 0;
    let bpmFound = 0;

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rawBpm = await lookupDeezerBpm(row.artist, row.title);
      if (rawBpm !== null) bpmFound += 1;

      const preset = buildEnrichedVsPreset(row.genre, rawBpm);
      const check = validateVsConfig(preset);
      if (!check.ok || !check.config) {
        console.warn(`[enrich:vs] Preset inválido para "${row.title}":`, check);
        continue;
      }

      const sourceLabel = rawBpm !== null ? `Deezer ${rawBpm} -> ${check.config.bpm} BPM` : `Gênero ${check.config.bpm} BPM`;
      console.log(
        `  [${i + 1}/${rows.length}] ${row.artist} — ${row.title} (${row.genre}) => ${check.config.styleId} | ${check.config.timeSignature?.join("/")} | ${sourceLabel}`
      );

      if (!opts.dryRun) {
        const { error: upErr } = await supabase
          .from("songs")
          .update({ vs_config: check.config })
          .eq("id", row.id);
        if (upErr) {
          console.error(`    Erro ao salvar "${row.title}": ${upErr.message}`);
        } else {
          updated += 1;
        }
      } else {
        updated += 1;
      }

      if (i < rows.length - 1) await sleep(250);
    }

    console.log(
      `\n[enrich:vs] Concluído! ${updated} processada(s), ${bpmFound} com BPM real da Deezer.${
        opts.dryRun ? " (dry-run: nada foi gravado)" : ""
      }`
    );
    return;
  }

  // Local JSON fallback
  const localPath = path.join(process.cwd(), ".cifronio-local-data.json");
  if (!fs.existsSync(localPath)) {
    console.error(
      "[enrich:vs] Nenhum Supabase configurado e .cifronio-local-data.json não encontrado."
    );
    process.exit(1);
  }

  const raw = JSON.parse(fs.readFileSync(localPath, "utf-8")) as {
    songs?: Song[];
  };
  const allSongs = raw.songs ?? [];
  const filtered = allSongs
    .filter((s) => (opts.force ? true : !s.vs_config))
    .filter((s) =>
      opts.genre ? s.genre.toLowerCase() === opts.genre.toLowerCase() : true
    )
    .slice(0, opts.limit);

  console.log(
    `[enrich:vs] Modo local: ${filtered.length} música(s) em .cifronio-local-data.json.`
  );

  let bpmFound = 0;
  for (let i = 0; i < filtered.length; i++) {
    const song = filtered[i];
    const rawBpm = await lookupDeezerBpm(song.artist, song.title);
    if (rawBpm !== null) bpmFound += 1;

    const preset = buildEnrichedVsPreset(song.genre, rawBpm);
    const check = validateVsConfig(preset);
    if (!check.ok || !check.config) continue;

    console.log(
      `  [${i + 1}/${filtered.length}] ${song.artist} — ${song.title} (${song.genre}) => ${check.config.styleId} | ${check.config.bpm} BPM`
    );
    if (!opts.dryRun) {
      song.vs_config = check.config;
    }
    if (i < filtered.length - 1) await sleep(250);
  }

  if (!opts.dryRun) {
    fs.writeFileSync(localPath, JSON.stringify(raw, null, 2), "utf-8");
  }
  console.log(
    `\n[enrich:vs] Concluído (local)! ${filtered.length} processada(s), ${bpmFound} com BPM real da Deezer.${
      opts.dryRun ? " (dry-run: nada foi gravado)" : ""
    }`
  );
}

run().catch((err) => {
  console.error("[enrich:vs] Falha:", err);
  process.exit(1);
});
