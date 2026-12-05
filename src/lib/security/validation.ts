import type { ContentBlock } from "@/lib/types";

const ALLOWED_CIFRA_CLUB_HOSTS = new Set([
  "www.cifraclub.com.br",
  "cifraclub.com.br",
  "m.cifraclub.com.br",
]);

export const MAX_RAW_TEXT_BYTES = 120_000; // 120 KB
export const MAX_HTML_RESPONSE_BYTES = 2_000_000; // 2 MB
export const MAX_CONTENT_BLOCKS = 600;
export const MAX_CHORDS_PER_LINE = 40;

/**
 * Strictly sanitizes a user search query before embedding it inside PostgREST `.or(...)`
 * filter syntax. Strips all PostgREST DSL metacharacters (., (, ), *, %, _, comma, quotes)
 * to eliminate filter-injection vectors completely.
 */
export function sanitizeSearchQuery(raw: string): string {
  return raw
    .normalize("NFC")
    .replace(/[^a-zA-Z0-9À-ÿ\s#\-']/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

/**
 * Validates and normalizes a Cifra Club URL to prevent SSRF, credential injection,
 * non-HTTPS schemes, and port scanning.
 */
export function validateCifraClubUrl(rawUrl: string): {
  ok: true;
  normalizedUrl: string;
} | {
  ok: false;
  error: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 500) {
    return { ok: false, error: "URL inválida ou longa demais." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
  } catch {
    return { ok: false, error: "URL inválida. Verifique o endereço colado." };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "Apenas URLs HTTPS do Cifra Club são permitidas." };
  }

  if (parsed.username || parsed.password || parsed.port) {
    return { ok: false, error: "URL não pode conter credenciais ou portas customizadas." };
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_CIFRA_CLUB_HOSTS.has(host)) {
    return {
      ok: false,
      error:
        "No modo URL, apenas links do cifraclub.com.br são suportados. Para outros sites, use a aba Texto Bruto.",
    };
  }

  // Force HTTPS + canonical www host + strip hash/query noise
  const cleanUrl = new URL(`https://www.cifraclub.com.br${parsed.pathname}`);
  return { ok: true, normalizedUrl: cleanUrl.toString() };
}

/**
 * Strictly validates `content_blocks` submitted to POST /api/songs to prevent
 * storage exhaustion, malformed JSONB injection, or oversized payloads.
 */
export function validateContentBlocks(blocks: unknown): {
  ok: true;
  blocks: ContentBlock[];
} | {
  ok: false;
  error: string;
} {
  if (!Array.isArray(blocks) || blocks.length === 0) {
    return {
      ok: false,
      error: "A cifra precisa ter pelo menos um bloco de conteúdo.",
    };
  }

  if (blocks.length > MAX_CONTENT_BLOCKS) {
    return {
      ok: false,
      error: `A cifra excede o limite de ${MAX_CONTENT_BLOCKS} blocos.`,
    };
  }

  const sanitized: ContentBlock[] = [];

  for (const raw of blocks) {
    if (!raw || typeof raw !== "object") {
      return { ok: false, error: "Bloco de cifra inválido." };
    }
    const b = raw as Record<string, unknown>;

    if (b.type === "section") {
      if (typeof b.label !== "string" || !b.label.trim()) {
        return { ok: false, error: "Bloco de seção sem rótulo válido." };
      }
      sanitized.push({
        type: "section",
        label: b.label.trim().slice(0, 80),
      });
      continue;
    }

    if (b.type === "chords_only") {
      if (!Array.isArray(b.chords) || b.chords.length > MAX_CHORDS_PER_LINE) {
        return { ok: false, error: "Bloco chords_only inválido." };
      }
      const chords = b.chords
        .filter((c): c is string => typeof c === "string" && c.trim().length > 0)
        .map((c) => c.trim().slice(0, 24));
      if (chords.length > 0) {
        sanitized.push({ type: "chords_only", chords });
      }
      continue;
    }

    if (b.type === "lyric_line") {
      if (typeof b.lyric !== "string" || !Array.isArray(b.chords)) {
        return { ok: false, error: "Bloco lyric_line inválido." };
      }
      if (b.chords.length > MAX_CHORDS_PER_LINE) {
        return { ok: false, error: "Excesso de acordes em uma única linha." };
      }
      const chords = b.chords
        .filter(
          (c): c is { chord: string; charIndex: number } =>
            Boolean(c) &&
            typeof c === "object" &&
            typeof (c as Record<string, unknown>).chord === "string" &&
            typeof (c as Record<string, unknown>).charIndex === "number"
        )
        .map((c) => ({
          chord: c.chord.trim().slice(0, 24),
          charIndex: Math.max(0, Math.min(300, Math.floor(c.charIndex))),
        }));

      sanitized.push({
        type: "lyric_line",
        chords,
        lyric: b.lyric.slice(0, 300),
      });
      continue;
    }

    return { ok: false, error: "Tipo de bloco não suportado." };
  }

  return { ok: true, blocks: sanitized };
}

export function validateUuidLike(id: string): boolean {
  return /^[a-zA-Z0-9_-]{4,80}$/.test(id);
}
