import fs from "fs";
import path from "path";
import * as cheerio from "cheerio";
import { createClient } from "@supabase/supabase-js";
import { parseCifraClubHtml } from "@/lib/music/parser";
import { buildSongSlug } from "@/lib/slug";
import { normalizeGenre } from "@/lib/music/genres";

interface ArtistTarget {
  slug: string;
  name: string;
  genre: "Samba" | "Pagode";
}

const PILOT_ARTISTS: ArtistTarget[] = [
  // Top 10 Samba
  { slug: "zeca-pagodinho", name: "Zeca Pagodinho", genre: "Samba" },
  { slug: "jorge-aragao", name: "Jorge Aragão", genre: "Samba" },
  { slug: "fundo-de-quintal", name: "Grupo Fundo de Quintal", genre: "Samba" },
  { slug: "alcione", name: "Alcione", genre: "Samba" },
  { slug: "arlindo-cruz", name: "Arlindo Cruz", genre: "Samba" },
  { slug: "cartola", name: "Cartola", genre: "Samba" },
  { slug: "beth-carvalho", name: "Beth Carvalho", genre: "Samba" },
  { slug: "diogo-nogueira", name: "Diogo Nogueira", genre: "Samba" },
  { slug: "martinho-da-vila", name: "Martinho da Vila", genre: "Samba" },
  { slug: "paulinho-da-viola", name: "Paulinho da Viola", genre: "Samba" },

  // Top 10 Pagode
  { slug: "revelacao", name: "Grupo Revelação", genre: "Pagode" },
  { slug: "raca-negra", name: "Raça Negra", genre: "Pagode" },
  { slug: "exaltasamba-musicas", name: "Exaltasamba", genre: "Pagode" },
  { slug: "so-pra-contrariar", name: "Só Pra Contrariar (SPC)", genre: "Pagode" },
  { slug: "sorriso-maroto", name: "Sorriso Maroto", genre: "Pagode" },
  { slug: "turma-do-pagode", name: "Turma do Pagode", genre: "Pagode" },
  { slug: "grupo-menos-e-mais", name: "Grupo Menos É Mais", genre: "Pagode" },
  { slug: "ferrugem", name: "Ferrugem", genre: "Pagode" },
  { slug: "pericles", name: "Péricles", genre: "Pagode" },
  { slug: "belo", name: "Belo", genre: "Pagode" },
];

const FETCH_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7",
};

const CHECKPOINT_PATH = path.join(process.cwd(), ".import-checkpoint.json");

interface CheckpointData {
  completedUrls: string[];
  failedUrls: Record<string, string>;
  updatedAt: string;
}

function loadEnvLocal(): void {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf-8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const value = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

function loadCheckpoint(): CheckpointData {
  try {
    if (fs.existsSync(CHECKPOINT_PATH)) {
      return JSON.parse(fs.readFileSync(CHECKPOINT_PATH, "utf-8")) as CheckpointData;
    }
  } catch {
    // Ignore malformed checkpoint
  }
  return { completedUrls: [], failedUrls: {}, updatedAt: new Date().toISOString() };
}

function saveCheckpoint(cp: CheckpointData): void {
  cp.updatedAt = new Date().toISOString();
  fs.writeFileSync(CHECKPOINT_PATH, JSON.stringify(cp, null, 2), "utf-8");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseCliArgs() {
  const args = process.argv.slice(2);
  let perArtist = 10;
  let delayMs = 1500;
  let genreFilter: "all" | "samba" | "pagode" = "all";
  let dryRun = false;

  for (const arg of args) {
    if (arg.startsWith("--per-artist=")) {
      perArtist = Math.max(1, Math.min(30, Number(arg.split("=")[1]) || 10));
    } else if (arg.startsWith("--delay=")) {
      delayMs = Math.max(500, Number(arg.split("=")[1]) || 1500);
    } else if (arg.startsWith("--genre=")) {
      const val = arg.split("=")[1]?.toLowerCase();
      if (val === "samba" || val === "pagode") genreFilter = val;
    } else if (arg === "--dry-run") {
      dryRun = true;
    }
  }

  return { perArtist, delayMs, genreFilter, dryRun };
}

async function fetchWithRetry(url: string, retries = 2): Promise<string> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const res = await fetch(url, {
        headers: FETCH_HEADERS,
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (res.status === 429 || res.status >= 500) {
        if (attempt < retries) {
          const backoff = (attempt + 1) * 4000;
          console.warn(`  [Retry ${attempt + 1}] HTTP ${res.status} em ${url}, aguardando ${backoff}ms...`);
          await sleep(backoff);
          continue;
        }
      }

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      return await res.text();
    } catch (err) {
      clearTimeout(timeout);
      if (attempt < retries) {
        await sleep((attempt + 1) * 3000);
        continue;
      }
      throw err;
    }
  }
  throw new Error("Falha ao buscar URL");
}

async function discoverArtistSongUrls(
  artist: ArtistTarget,
  limit: number
): Promise<string[]> {
  const artistUrl = `https://www.cifraclub.com.br/${artist.slug}/`;
  const html = await fetchWithRetry(artistUrl);
  const $ = cheerio.load(html);

  const prefix = `/${artist.slug}/`;
  const ignoredSuffixes = new Set([
    "discografia",
    "fotos",
    "biografia",
    "videos",
    "musicas",
    "cifras",
    "tabs",
    "letra",
  ]);

  const urls: string[] = [];
  const seen = new Set<string>();

  $("a[href]").each((_, el) => {
    if (urls.length >= limit) return;
    const href = $(el).attr("href")?.trim();
    if (!href || !href.startsWith(prefix)) return;

    const match = href.match(/^\/([a-z0-9-]+)\/([a-z0-9-]+)\/$/);
    if (!match) return;

    const [, slugArtist, slugSong] = match;
    if (slugArtist !== artist.slug) return;
    if (ignoredSuffixes.has(slugSong)) return;

    const fullUrl = `https://www.cifraclub.com.br${href}`;
    if (!seen.has(fullUrl)) {
      seen.add(fullUrl);
      urls.push(fullUrl);
    }
  });

  return urls;
}

async function main() {
  loadEnvLocal();
  const { perArtist, delayMs, genreFilter, dryRun } = parseCliArgs();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!dryRun && (!supabaseUrl || !supabaseKey)) {
    console.error(
      "ERRO: NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY precisam estar configurados em .env.local."
    );
    process.exit(1);
  }

  const supabase =
    !dryRun && supabaseUrl && supabaseKey
      ? createClient(supabaseUrl, supabaseKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
      : null;

  const artists = PILOT_ARTISTS.filter((a) =>
    genreFilter === "all" ? true : a.genre.toLowerCase() === genreFilter
  );

  console.log("=== Cifrônio Batch Importer (Samba & Pagode) ===");
  console.log(
    `Artistas: ${artists.length} | Músicas/artista: ${perArtist} | Delay: ${delayMs}ms | DryRun: ${dryRun}`
  );

  const checkpoint = loadCheckpoint();
  const completedSet = new Set(checkpoint.completedUrls);

  // Phase 1: Discover real song URLs per artist
  const queue: Array<{ url: string; artist: ArtistTarget }> = [];
  for (const artist of artists) {
    try {
      const songUrls = await discoverArtistSongUrls(artist, perArtist);
      console.log(
        `[Descoberta] ${artist.genre.padEnd(6)} | ${artist.name}: ${songUrls.length} músicas encontradas`
      );
      for (const url of songUrls) {
        queue.push({ url, artist });
      }
    } catch (err) {
      console.error(
        `[Erro Descoberta] ${artist.name} (/${artist.slug}/): ${(err as Error).message}`
      );
    }
    await sleep(600);
  }

  const pendingQueue = queue.filter((item) => !completedSet.has(item.url));
  console.log(
    `\nFila total: ${queue.length} cifras | Já no checkpoint: ${queue.length - pendingQueue.length} | Pendentes: ${pendingQueue.length}\n`
  );

  const startTime = Date.now();
  let importedCount = 0;
  let errorCount = 0;
  let totalJsonbBytes = 0;
  let peakRssMB = 0;

  type SongUpsertRow = {
    slug: string;
    title: string;
    artist: string;
    genre: string;
    original_key: string;
    capo: number;
    source_url: string;
    content_blocks: ReturnType<typeof parseCifraClubHtml>["content_blocks"];
  };

  let batchBuffer: Array<{ row: SongUpsertRow; url: string }> = [];

  const flushBatch = async () => {
    if (batchBuffer.length === 0) return;

    // Deduplicate slugs within the same batch before upsert
    const dedupMap = new Map<string, SongUpsertRow>();
    for (const item of batchBuffer) {
      dedupMap.set(item.row.slug, item.row);
    }
    const rows = Array.from(dedupMap.values());

    if (supabase) {
      const { error } = await supabase
        .from("songs")
        .upsert(rows, { onConflict: "slug" });

      if (error) {
        throw new Error(`Supabase upsert error: ${error.message}`);
      }
    }

    for (const item of batchBuffer) {
      completedSet.add(item.url);
      checkpoint.completedUrls.push(item.url);
      delete checkpoint.failedUrls[item.url];
    }
    saveCheckpoint(checkpoint);
    batchBuffer = [];
  };

  for (let i = 0; i < pendingQueue.length; i++) {
    const { url, artist } = pendingQueue[i];
    const progress = `[${i + 1}/${pendingQueue.length}]`;

    try {
      const html = await fetchWithRetry(url);
      const parsed = parseCifraClubHtml(html, url);

      if (parsed.content_blocks.length === 0) {
        throw new Error("Nenhum bloco de cifra extraído");
      }

      // Preserve target Samba/Pagode genre if Cifra Club breadcrumb returned Outros or related
      const detectedGenre = normalizeGenre(parsed.genre);
      const finalGenre =
        detectedGenre === "Samba" || detectedGenre === "Pagode"
          ? detectedGenre
          : artist.genre;

      const finalArtist =
        parsed.artist && parsed.artist !== "Artista Desconhecido"
          ? parsed.artist
          : artist.name;

      const slug = buildSongSlug(finalArtist, parsed.title);
      const jsonbBytes = Buffer.byteLength(
        JSON.stringify(parsed.content_blocks),
        "utf8"
      );
      totalJsonbBytes += jsonbBytes;

      batchBuffer.push({
        url,
        row: {
          slug,
          title: parsed.title,
          artist: finalArtist,
          genre: finalGenre,
          original_key: parsed.original_key || "C",
          capo: parsed.capo || 0,
          source_url: url,
          content_blocks: parsed.content_blocks,
        },
      });

      importedCount++;
      const rssMB = Math.round((process.memoryUsage().rss / 1024 / 1024) * 10) / 10;
      if (rssMB > peakRssMB) peakRssMB = rssMB;

      console.log(
        `${progress} OK | ${finalGenre.padEnd(6)} | ${finalArtist} — ${parsed.title} (Tom: ${parsed.original_key}, ${parsed.content_blocks.length} blocos, ${(jsonbBytes / 1024).toFixed(1)} KB)`
      );

      if (batchBuffer.length >= 10) {
        await flushBatch();
      }
    } catch (err) {
      errorCount++;
      const msg = (err as Error).message;
      checkpoint.failedUrls[url] = msg;
      saveCheckpoint(checkpoint);
      console.warn(`${progress} ERRO | ${url} -> ${msg}`);
    }

    if (i < pendingQueue.length - 1) {
      await sleep(delayMs);
    }
  }

  await flushBatch();

  const elapsedSec = Math.round((Date.now() - startTime) / 1000);
  const avgKB =
    importedCount > 0 ? (totalJsonbBytes / importedCount / 1024).toFixed(1) : "0";

  console.log("\n=== Resumo da Importação ===");
  console.log(`Importadas nesta execução: ${importedCount}`);
  console.log(`Falhas:                    ${errorCount}`);
  console.log(`Tempo total:               ${Math.floor(elapsedSec / 60)}m ${elapsedSec % 60}s`);
  console.log(`Média JSONB/cifra:         ${avgKB} KB`);
  console.log(`Total JSONB enviado:       ${(totalJsonbBytes / 1024 / 1024).toFixed(2)} MB`);
  console.log(`Pico de memória RSS:       ${peakRssMB} MB`);
}

main().catch((err) => {
  console.error("Erro fatal:", err);
  process.exit(1);
});
