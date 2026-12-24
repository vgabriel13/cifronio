import type { ContentBlock } from "@/lib/types";
import {
  VS_CHANNEL_IDS,
  type SongVsPreset,
  type VsAssistanceLevel,
  type VsChannelId,
  type VsChannelMix,
  type VsCompingInstrument,
  type VsSubdivision,
  type VsTimeSignature,
} from "@/lib/vs/types";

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

const VALID_TIME_SIGNATURES = new Set(["4/4", "3/4", "2/4", "6/8"]);
const VALID_SUBDIVISIONS = new Set<VsSubdivision>(["quarter", "eighth", "triplet"]);
const VALID_COMPING_INSTRUMENTS = new Set<VsCompingInstrument>([
  "piano",
  "acoustic_guitar",
]);
const VALID_VS_CHANNEL_SET = new Set<string>(VS_CHANNEL_IDS);

/**
 * Validates an optional `vs_config` preset payload sent to POST/PATCH /api/songs.
 * Accepts `null` to explicitly clear a stored database preset.
 */
export function validateVsConfig(raw: unknown): {
  ok: true;
  config: SongVsPreset | null;
} | {
  ok: false;
  error: string;
} {
  if (raw === null) {
    return { ok: true, config: null };
  }

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Configuração de VS inválida." };
  }

  const obj = raw as Record<string, unknown>;
  const config: SongVsPreset = {};

  if (obj.bpm !== undefined) {
    if (typeof obj.bpm !== "number" || !Number.isFinite(obj.bpm)) {
      return { ok: false, error: "BPM inválido." };
    }
    if (obj.bpm < 40 || obj.bpm > 220) {
      return { ok: false, error: "BPM deve estar entre 40 e 220." };
    }
    config.bpm = Math.round(obj.bpm);
  }

  if (obj.timeSignature !== undefined) {
    if (
      !Array.isArray(obj.timeSignature) ||
      obj.timeSignature.length !== 2 ||
      !VALID_TIME_SIGNATURES.has(`${obj.timeSignature[0]}/${obj.timeSignature[1]}`)
    ) {
      return { ok: false, error: "Compasso inválido." };
    }
    config.timeSignature = [
      obj.timeSignature[0],
      obj.timeSignature[1],
    ] as VsTimeSignature;
  }

  if (obj.styleId !== undefined) {
    if (typeof obj.styleId !== "string" || !obj.styleId.trim() || obj.styleId.length > 40) {
      return { ok: false, error: "Estilo de VS inválido." };
    }
    config.styleId = obj.styleId.trim();
  }

  if (obj.level !== undefined) {
    if (
      typeof obj.level !== "number" ||
      !Number.isInteger(obj.level) ||
      obj.level < 1 ||
      obj.level > 4
    ) {
      return { ok: false, error: "Nível de VS deve ser 1, 2, 3 ou 4." };
    }
    config.level = obj.level as VsAssistanceLevel;
  }

  if (obj.countInBars !== undefined) {
    if (
      typeof obj.countInBars !== "number" ||
      !Number.isInteger(obj.countInBars) ||
      obj.countInBars < 0 ||
      obj.countInBars > 2
    ) {
      return { ok: false, error: "Contagem inicial deve ser 0, 1 ou 2 compassos." };
    }
    config.countInBars = obj.countInBars as 0 | 1 | 2;
  }

  if (obj.subdivision !== undefined) {
    if (
      typeof obj.subdivision !== "string" ||
      !VALID_SUBDIVISIONS.has(obj.subdivision as VsSubdivision)
    ) {
      return { ok: false, error: "Subdivisão inválida." };
    }
    config.subdivision = obj.subdivision as VsSubdivision;
  }

  if (obj.swing !== undefined) {
    if (typeof obj.swing !== "number" || !Number.isFinite(obj.swing)) {
      return { ok: false, error: "Swing inválido." };
    }
    if (obj.swing < 0 || obj.swing > 0.5) {
      return { ok: false, error: "Swing deve estar entre 0 e 0.5." };
    }
    config.swing = Number(obj.swing.toFixed(3));
  }

  if (obj.defaultBeatsPerChord !== undefined) {
    if (obj.defaultBeatsPerChord !== 2 && obj.defaultBeatsPerChord !== 4) {
      return { ok: false, error: "Tempos padrão por acorde devem ser 2 ou 4." };
    }
    config.defaultBeatsPerChord = obj.defaultBeatsPerChord;
  }

  if (obj.compingInstrument !== undefined) {
    if (
      typeof obj.compingInstrument !== "string" ||
      !VALID_COMPING_INSTRUMENTS.has(obj.compingInstrument as VsCompingInstrument)
    ) {
      return { ok: false, error: "Instrumento de harmonia inválido." };
    }
    config.compingInstrument = obj.compingInstrument as VsCompingInstrument;
  }

  if (obj.chordDurationOverrides !== undefined) {
    if (
      !obj.chordDurationOverrides ||
      typeof obj.chordDurationOverrides !== "object" ||
      Array.isArray(obj.chordDurationOverrides)
    ) {
      return { ok: false, error: "Overrides de duração por acorde inválidos." };
    }
    const entries = Object.entries(obj.chordDurationOverrides as Record<string, unknown>);
    if (entries.length > 500) {
      return { ok: false, error: "Excesso de overrides de duração por acorde (máx. 500)." };
    }
    const overrides: Record<number, number> = {};
    for (const [k, v] of entries) {
      if (!/^\d+$/.test(k)) {
        return { ok: false, error: "Índice de acorde inválido nos overrides." };
      }
      if (typeof v !== "number" || !Number.isFinite(v) || v < 1 || v > 16) {
        return { ok: false, error: "Duração por acorde deve estar entre 1 e 16 tempos." };
      }
      overrides[Number(k)] = Math.round(v);
    }
    config.chordDurationOverrides = overrides;
  }

  if (obj.mixer !== undefined) {
    if (!obj.mixer || typeof obj.mixer !== "object" || Array.isArray(obj.mixer)) {
      return { ok: false, error: "Mixer inválido." };
    }
    const mixer: Partial<Record<VsChannelId, Partial<VsChannelMix>>> = {};
    for (const [ch, val] of Object.entries(obj.mixer as Record<string, unknown>)) {
      if (!VALID_VS_CHANNEL_SET.has(ch)) {
        return { ok: false, error: `Canal de mixer inválido: ${ch}.` };
      }
      if (!val || typeof val !== "object" || Array.isArray(val)) {
        return { ok: false, error: `Configuração inválida no canal ${ch}.` };
      }
      const chObj = val as Record<string, unknown>;
      const chPatch: Partial<VsChannelMix> = {};
      if (chObj.volumeDb !== undefined) {
        if (
          typeof chObj.volumeDb !== "number" ||
          !Number.isFinite(chObj.volumeDb) ||
          chObj.volumeDb < -48 ||
          chObj.volumeDb > 6
        ) {
          return {
            ok: false,
            error: `Volume do canal ${ch} deve estar entre -48 e 6 dB.`,
          };
        }
        chPatch.volumeDb = Number(chObj.volumeDb.toFixed(1));
      }
      if (chObj.muted !== undefined) {
        if (typeof chObj.muted !== "boolean") {
          return { ok: false, error: `Campo muted inválido no canal ${ch}.` };
        }
        chPatch.muted = chObj.muted;
      }
      if (chObj.solo !== undefined) {
        if (typeof chObj.solo !== "boolean") {
          return { ok: false, error: `Campo solo inválido no canal ${ch}.` };
        }
        chPatch.solo = chObj.solo;
      }
      mixer[ch as VsChannelId] = chPatch;
    }
    config.mixer = mixer;
  }

  if (obj.seed !== undefined) {
    if (
      typeof obj.seed !== "number" ||
      !Number.isInteger(obj.seed) ||
      obj.seed < 0 ||
      obj.seed > 0xffffffff
    ) {
      return { ok: false, error: "Seed determinística inválida." };
    }
    config.seed = obj.seed;
  }

  if (obj.voiceGuideEnabled !== undefined) {
    if (typeof obj.voiceGuideEnabled !== "boolean") {
      return { ok: false, error: "Campo voiceGuideEnabled inválido." };
    }
    config.voiceGuideEnabled = obj.voiceGuideEnabled;
  }

  return { ok: true, config };
}
