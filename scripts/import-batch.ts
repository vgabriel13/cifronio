import fs from "fs";
import path from "path";
import * as cheerio from "cheerio";
import { createClient } from "@supabase/supabase-js";
import { parseCifraClubHtml } from "@/lib/music/parser";
import { buildSongSlug } from "@/lib/slug";

type TargetGenre = "Samba" | "Pagode" | "Forró" | "MPB" | "Rock" | "Pop";

interface GenrePlan {
  genre: TargetGenre;
  targetNewCount: number;
  seedArtistSlugs: string[];
  maxSongsPerArtist: number;
}

const GENRE_PLANS: GenrePlan[] = [
  {
    genre: "Samba",
    targetNewCount: 100,
    maxSongsPerArtist: 15,
    seedArtistSlugs: [
      "zeca-pagodinho",
      "jorge-aragao",
      "fundo-de-quintal",
      "alcione",
      "arlindo-cruz",
      "cartola",
      "beth-carvalho",
      "diogo-nogueira",
      "martinho-da-vila",
      "paulinho-da-viola",
      "adoniran-barbosa",
      "benito-di-paula",
      "almir-guineto",
      "dona-ivone-lara",
      "bezerra-da-silva",
      "clara-nunes",
      "roberto-ribeiro",
      "noel-rosa",
      "joao-nogueira",
      "pixinguinha",
      "demônios-da-garoa",
      "demonios-da-garoa",
      "casuarina",
      "teresa-cristina",
      "mumuzinho",
    ],
  },
  {
    genre: "Pagode",
    targetNewCount: 100,
    maxSongsPerArtist: 15,
    seedArtistSlugs: [
      "revelacao",
      "raca-negra",
      "exaltasamba-musicas",
      "so-pra-contrariar",
      "sorriso-maroto",
      "turma-do-pagode",
      "grupo-menos-e-mais",
      "ferrugem",
      "pericles",
      "belo",
      "thiaguinho",
      "os-travessos",
      "art-popular",
      "pixote",
      "jeito-moleque",
      "dilsinho",
      "grupo-clareou",
      "bom-gosto",
      "katinguele",
      "soweto",
      "karametade",
      "rodriguinho",
      "tiee",
      "adryana-e-a-rapaziada",
      "imaginasamba",
    ],
  },
  {
    genre: "Forró",
    targetNewCount: 200,
    maxSongsPerArtist: 15,
    seedArtistSlugs: [
      "luiz-gonzaga",
      "falamansa",
      "alceu-valenca",
      "dominguinhos",
      "calcinha-preta",
      "limao-com-mel",
      "mastruz-com-leite",
      "wesley-safadao",
      "avioes-do-forro",
      "ze-vaqueiro",
      "desejo-de-menina",
      "flavio-jose",
      "elba-ramalho",
      "trio-nordestino",
      "rastape",
      "dorgival-dantas",
      "joao-gomes",
      "baroes-da-pisadinha",
      "magnifico",
      "banda-magnificos",
      "leo-foguete",
      "xand-aviao",
      "solange-almeida",
      "tarcisio-do-acordeon",
      "nattan",
      "mari-fernandez",
      "zezo",
      "geraldinho-lins",
      "santanna-o-cantador",
      "bicho-de-pe",
    ],
  },
  {
    genre: "MPB",
    targetNewCount: 200,
    maxSongsPerArtist: 15,
    seedArtistSlugs: [
      "djavan",
      "caetano-veloso",
      "chico-buarque",
      "gilberto-gil",
      "marisa-monte",
      "tribalistas",
      "milton-nascimento",
      "elis-regina",
      "seu-jorge",
      "anavitoria",
      "ze-ramalho",
      "toquinho",
      "jorge-ben-jor",
      "tim-maia",
      "lulu-santos",
      "nando-reis",
      "vanessa-da-mata",
      "maria-gadu",
      "ana-carolina",
      "lenine",
      "jorge-vercillo",
      "adriana-calcanhotto",
      "gal-costa",
      "maria-bethania",
      "belchior",
      "fagner",
      "roberto-carlos",
      "ney-matogrosso",
      "gonzaguinha",
      "oswaldo-montenegro",
    ],
  },
  {
    genre: "Rock",
    targetNewCount: 200,
    maxSongsPerArtist: 15,
    seedArtistSlugs: [
      "legiao-urbana",
      "charlie-brown-jr",
      "capital-inicial",
      "os-paralamas-do-sucesso",
      "skank",
      "engenheiros-do-hawaii",
      "cazuza",
      "raul-seixas",
      "cassia-eller",
      "pitty",
      "titas",
      "barao-vermelho",
      "cpm-22",
      "jota-quest",
      "kid-abelha",
      "los-hermanos",
      "oasis",
      "the-beatles",
      "queen",
      "pink-floyd",
      "nirvana",
      "guns-n-roses",
      "red-hot-chili-peppers",
      "coldplay",
      "bon-jovi",
      "metallica",
      "u2",
      "linkin-park",
      "green-day",
      "foo-fighters",
    ],
  },
  {
    genre: "Pop",
    targetNewCount: 200,
    maxSongsPerArtist: 15,
    seedArtistSlugs: [
      "ed-sheeran",
      "taylor-swift",
      "bruno-mars",
      "adele",
      "billie-eilish",
      "olivia-rodrigo",
      "harry-styles",
      "lady-gaga",
      "shawn-mendes",
      "justin-bieber",
      "maroon-5",
      "john-mayer",
      "jason-mraz",
      "michael-jackson",
      "elton-john",
      "melim",
      "jao",
      "sandy-e-junior-musicas",
      "vitor-kley",
      "tiago-iorc",
      "lagum",
      "anitta",
      "luisa-sonza",
      "ivete-sangalo",
      "claudia-leitte",
      "dua-lipa",
      "the-weeknd",
      "katy-perry",
      "rihanna",
      "christina-perri",
    ],
  },
];

const FETCH_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7",
};

const IGNORED_SONG_SLUGS = new Set([
  "discografia",
  "fotos",
  "biografia",
  "videos",
  "musicas",
  "cifras",
  "tabs",
  "letra",
  "pedir-videoaula",
]);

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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseCliArgs() {
  const args = process.argv.slice(2);
  let concurrency = 3;
  let delayMs = 350;
  let onlyGenres: string[] | null = null;
  let scaleFactor = 1;

  for (const arg of args) {
    if (arg.startsWith("--concurrency=")) {
      concurrency = Math.max(1, Math.min(6, Number(arg.split("=")[1]) || 3));
    } else if (arg.startsWith("--delay=")) {
      delayMs = Math.max(150, Number(arg.split("=")[1]) || 350);
    } else if (arg.startsWith("--genres=")) {
      onlyGenres = arg
        .split("=")[1]
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
    } else if (arg.startsWith("--scale=")) {
      scaleFactor = Math.max(0.05, Number(arg.split("=")[1]) || 1);
    }
  }

  return { concurrency, delayMs, onlyGenres, scaleFactor };
}

async function fetchWithRetry(url: string, retries = 2): Promise<string> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 14000);
    try {
      const res = await fetch(url, {
        headers: FETCH_HEADERS,
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (res.status === 429 || res.status >= 500) {
        if (attempt < retries) {
          await sleep((attempt + 1) * 3500);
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
        await sleep((attempt + 1) * 2000);
        continue;
      }
      throw err;
    }
  }
  throw new Error("Fetch failed");
}

async function discoverSongsForArtist(
  artistSlug: string,
  limit: number
): Promise<string[]> {
  const artistUrl = `https://www.cifraclub.com.br/${artistSlug}/`;
  const html = await fetchWithRetry(artistUrl, 1);
  const $ = cheerio.load(html);

  const prefix = `/${artistSlug}/`;
  const urls: string[] = [];
  const seen = new Set<string>();

  $("a[href]").each((_, el) => {
    if (urls.length >= limit) return;
    const href = $(el).attr("href")?.trim();
    if (!href || !href.startsWith(prefix)) return;

    const match = href.match(/^\/([a-z0-9-]+)\/([a-z0-9-]+)\/$/);
    if (!match) return;
    const [, slugA, slugS] = match;
    if (slugA !== artistSlug || IGNORED_SONG_SLUGS.has(slugS)) return;

    const fullUrl = `https://www.cifraclub.com.br${href}`;
    if (!seen.has(fullUrl)) {
      seen.add(fullUrl);
      urls.push(fullUrl);
    }
  });

  return urls;
}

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

async function main() {
  loadEnvLocal();
  const { concurrency, delayMs, onlyGenres, scaleFactor } = parseCliArgs();

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey =
    process.env.SUPABASE_SECRET_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    console.error("ERRO: Configure NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_ANON_KEY em .env.local.");
    process.exit(1);
  }

  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Load all existing slugs & source_urls from Supabase so we ONLY import genuinely new songs!
  const existingSlugs = new Set<string>();
  const existingUrls = new Set<string>();

  let pageOffset = 0;
  while (true) {
    const { data, error } = await supabase
      .from("songs")
      .select("slug, source_url")
      .range(pageOffset, pageOffset + 999);
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) break;
    for (const row of data) {
      if (row.slug) existingSlugs.add(row.slug);
      if (row.source_url) existingUrls.add(row.source_url);
    }
    if (data.length < 1000) break;
    pageOffset += 1000;
  }

  console.log("=== Cifrônio Multi-Genre Batch Importer ===");
  console.log(
    `Cifras já existentes no banco: ${existingSlugs.size} | Concorrência: ${concurrency} | Delay/worker: ${delayMs}ms`
  );

  const activePlans = GENRE_PLANS.filter((p) =>
    onlyGenres ? onlyGenres.includes(p.genre.toLowerCase()) : true
  );

  const globalStart = Date.now();
  const summaryByGenre: Record<string, { imported: number; target: number; errors: number }> = {};

  for (const plan of activePlans) {
    const targetNew = Math.max(1, Math.round(plan.targetNewCount * scaleFactor));
    console.log(`\n--- Gênero: ${plan.genre} (meta: +${targetNew} novas cifras) ---`);

    // 1. Discover candidate song URLs across seed artists, skipping URLs already in DB
    const candidateUrls: Array<{ url: string; artistSlug: string }> = [];
    const seenUrls = new Set<string>(existingUrls);

    for (const artistSlug of plan.seedArtistSlugs) {
      if (candidateUrls.length >= Math.ceil(targetNew * 1.35)) break;
      try {
        const urls = await discoverSongsForArtist(artistSlug, plan.maxSongsPerArtist);
        let addedForArtist = 0;
        for (const u of urls) {
          if (!seenUrls.has(u)) {
            seenUrls.add(u);
            candidateUrls.push({ url: u, artistSlug });
            addedForArtist++;
          }
        }
        if (addedForArtist > 0) {
          console.log(`  [Descoberta] ${artistSlug}: +${addedForArtist} novas URLs`);
        }
      } catch (err) {
        console.warn(`  [Skip artista] ${artistSlug}: ${(err as Error).message}`);
      }
      await sleep(180);
    }

    console.log(
      `  Candidatas inéditas encontradas para ${plan.genre}: ${candidateUrls.length}`
    );

    // 2. Concurrent worker pool up to exact targetNew quota
    let cursor = 0;
    let importedForGenre = 0;
    let errorsForGenre = 0;
    let buffer: SongUpsertRow[] = [];
    let flushing = Promise.resolve();

    const flush = async (force = false) => {
      if (!force && buffer.length < 15) return;
      if (buffer.length === 0) return;

      const toWrite = buffer;
      buffer = [];

      const dedup = new Map<string, SongUpsertRow>();
      for (const r of toWrite) dedup.set(r.slug, r);
      const rows = Array.from(dedup.values());

      const { error } = await supabase
        .from("songs")
        .upsert(rows, { onConflict: "slug" });

      if (error) {
        console.error(`  [Supabase Error] ${plan.genre}:`, error.message);
      }
    };

    const scheduleFlush = (force = false) => {
      flushing = flushing.then(() => flush(force));
      return flushing;
    };

    const worker = async (workerId: number) => {
      await sleep(workerId * 150);
      while (true) {
        if (importedForGenre >= targetNew) break;
        const idx = cursor++;
        if (idx >= candidateUrls.length) break;

        const { url } = candidateUrls[idx];
        try {
          const html = await fetchWithRetry(url, 1);
          const parsed = parseCifraClubHtml(html, url);
          if (parsed.content_blocks.length === 0) {
            throw new Error("Sem blocos");
          }

          const slug = buildSongSlug(parsed.artist, parsed.title);
          if (existingSlugs.has(slug)) {
            continue;
          }

          if (importedForGenre >= targetNew) break;

          existingSlugs.add(slug);
          existingUrls.add(url);
          importedForGenre++;

          buffer.push({
            slug,
            title: parsed.title,
            artist: parsed.artist,
            genre: plan.genre,
            original_key: parsed.original_key || "C",
            capo: parsed.capo || 0,
            source_url: url,
            content_blocks: parsed.content_blocks,
          });

          if (importedForGenre % 20 === 0 || importedForGenre === targetNew) {
            console.log(
              `  [${plan.genre}] ${importedForGenre}/${targetNew} | Última: ${parsed.artist} — ${parsed.title} (${parsed.original_key})`
            );
          }

          if (buffer.length >= 15) {
            await scheduleFlush(false);
          }
        } catch {
          errorsForGenre++;
        }

        await sleep(delayMs);
      }
    };

    await Promise.all(
      Array.from({ length: concurrency }, (_, i) => worker(i))
    );
    await scheduleFlush(true);

    summaryByGenre[plan.genre] = {
      imported: importedForGenre,
      target: targetNew,
      errors: errorsForGenre,
    };
    console.log(
      `>>> Concluído ${plan.genre}: +${importedForGenre}/${targetNew} importadas (${errorsForGenre} erros)`
    );
  }

  const totalSec = Math.round((Date.now() - globalStart) / 1000);
  const totalImported = Object.values(summaryByGenre).reduce(
    (sum, item) => sum + item.imported,
    0
  );

  console.log("\n=== RESUMO FINAL DA IMPORTAÇÃO ===");
  console.log(JSON.stringify(summaryByGenre, null, 2));
  console.log(`Total novas cifras importadas: +${totalImported}`);
  console.log(`Total geral no banco estimado: ${existingSlugs.size}`);
  console.log(`Tempo total: ${Math.floor(totalSec / 60)}m ${totalSec % 60}s`);
  console.log(
    `Memória RSS final: ${Math.round((process.memoryUsage().rss / 1024 / 1024) * 10) / 10} MB`
  );
}

main().catch((err) => {
  console.error("Erro fatal:", err);
  process.exit(1);
});
