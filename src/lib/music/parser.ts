import * as cheerio from "cheerio";
import type { AnyNode } from "domhandler";
import type {
  ChordPosition,
  ContentBlock,
  ExtractedCifra,
} from "@/lib/types";
import { isValidChordToken, parseChord } from "@/lib/music/transpose";
import { normalizeGenre } from "@/lib/music/genres";

const ZERO_WIDTH_REGEX = /[\u200B-\u200D\uFEFF]/g;

/**
 * Matches ASCII guitar tablature lines like "E|---2---" or "B|--12--|"
 */
const TAB_LINE_REGEX = /^\s*[eBGDAE]\|[-0-9hpb/\\~xX*()\s|.]+\|?\s*$/;

/**
 * Matches section headers in brackets like "[Intro]", "[Refrão]", "[Primeira Parte]"
 * optionally followed by chords on the same line like "[Intro] Em7  G  D4  A7(4)".
 */
const BRACKET_SECTION_REGEX = /^\s*\[([^\]]+)\]\s*(.*)$/;

/**
 * Matches standalone text section headers in raw pasted text (e.g. "Refrão:", "Intro:", "Solo:")
 */
const RAW_SECTION_LABEL_REGEX =
  /^\s*(Intro(?:dução)?|Refrão|Pré-Refrão|Estrofe|Verso|Primeira Parte|Segunda Parte|Terceira Parte|Ponte|Solo|Final|Interlúdio|Coda|Chorus|Verse|Bridge|Outro)\s*:?\s*$/i;

const CHORD_LINE_DECORATION_REGEX = /^[|()[\]xX\d.,\-~↓↑/\\]+$/;

const AMBIGUOUS_PT_SINGLE_TOKENS = new Set(["A", "E", "Em", "D", "F"]);

interface LineWithTaggedChords {
  text: string;
  chords: ChordPosition[];
}

function cleanLine(str: string): string {
  return str.replace(ZERO_WIDTH_REGEX, "").replace(/\r/g, "");
}

/**
 * Parses Cifra Club's key string, including capo forms like:
 * - "Em" -> { key: "Em", soundingKey: null }
 * - "F#m (com forma de Em)" -> { key: "Em", soundingKey: "F#m" }
 */
export function parseToneString(rawTone: string): {
  key: string;
  soundingKey: string | null;
} {
  const cleaned = rawTone.replace(/\s+/g, " ").trim();

  // Pattern: "F#m (com forma de Em)"
  const shapeMatch = cleaned.match(
    /^([A-G][#b]?m?)\s*\(com forma de\s+([A-G][#b]?m?)\)/i
  );
  if (shapeMatch) {
    return {
      soundingKey: shapeMatch[1],
      key: shapeMatch[2],
    };
  }

  const simpleMatch = cleaned.match(/\b([A-G][#b]?m?)\b/);
  if (simpleMatch) {
    return {
      key: simpleMatch[1],
      soundingKey: null,
    };
  }

  return { key: "C", soundingKey: null };
}

export function parseCapoString(rawCapo: string): number {
  const cleaned = rawCapo.toLowerCase();
  if (!cleaned || cleaned.includes("sem capotraste")) return 0;
  const match = cleaned.match(/(\d+)/);
  if (!match) return 0;
  const fret = parseInt(match[1], 10);
  return Number.isNaN(fret) ? 0 : Math.max(0, Math.min(12, fret));
}

/**
 * Extracts lines and exact character column positions of <b> chord elements
 * from a Cifra Club <pre> element.
 */
function extractLinesFromPre(
  $: cheerio.CheerioAPI,
  preEl: cheerio.Cheerio<AnyNode>
): LineWithTaggedChords[] {
  const clone = preEl.clone();
  // Remove embedded guitar tablature blocks validated during Playwright MCP inspection
  clone.find(".tabs, .tab, .tablatura").remove();

  const lines: LineWithTaggedChords[] = [];
  let currentText = "";
  let currentChords: ChordPosition[] = [];

  const flushLine = () => {
    lines.push({
      text: currentText.replace(/\s+$/, ""),
      chords: currentChords,
    });
    currentText = "";
    currentChords = [];
  };

  const appendText = (raw: string) => {
    const cleaned = cleanLine(raw);
    const parts = cleaned.split("\n");
    for (let i = 0; i < parts.length; i++) {
      if (i > 0) flushLine();
      currentText += parts[i];
    }
  };

  const walk = (nodes: AnyNode[]) => {
    for (const node of nodes) {
      if (node.type === "text") {
        appendText(node.data || "");
        continue;
      }

      if (node.type === "tag") {
        const tagName = node.name.toLowerCase();

        if (tagName === "br") {
          flushLine();
          continue;
        }

        if (tagName === "b") {
          const chordText = cleanLine($(node).text()).trim();
          const attrName = $(node).attr("data-chord-name")?.trim();
          const chord = chordText || attrName || "";
          if (chord) {
            currentChords.push({
              chord,
              charIndex: currentText.length,
            });
            currentText += chord;
          }
          continue;
        }

        // Block-level wrappers inside <pre> (like <div class="kvMV">)
        const isBlock = tagName === "div" || tagName === "p";
        if (isBlock && currentText.length > 0) {
          flushLine();
        }
        walk(node.children || []);
        if (isBlock && currentText.length > 0) {
          flushLine();
        }
      }
    }
  };

  walk(clone.contents().toArray());
  if (currentText.length > 0 || currentChords.length > 0) {
    flushLine();
  }

  return lines;
}

function isPureChordTaggedLine(line: LineWithTaggedChords): boolean {
  if (line.chords.length === 0) return false;
  // Remove chord substrings from the line and check if only whitespace/decorations remain
  let remainder = line.text;
  // Replace from right to left so indexes remain valid
  const sorted = [...line.chords].sort((a, b) => b.charIndex - a.charIndex);
  for (const c of sorted) {
    remainder =
      remainder.slice(0, c.charIndex) +
      " ".repeat(c.chord.length) +
      remainder.slice(c.charIndex + c.chord.length);
  }
  const stripped = remainder.trim();
  if (stripped.length === 0) return true;
  return stripped
    .split(/\s+/)
    .every((tok) => CHORD_LINE_DECORATION_REGEX.test(tok));
}

function convertTaggedLinesToBlocks(
  lines: LineWithTaggedChords[]
): ContentBlock[] {
  const blocks: ContentBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.text.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Skip stray tablature lines if any survived without .tab wrapper
    if (TAB_LINE_REGEX.test(line.text)) {
      i++;
      continue;
    }

    // Section header: [Intro], [Refrão], or inline [Intro] C7M  Am7  Bm7  Em
    const sectionMatch = line.text.match(BRACKET_SECTION_REGEX);
    if (sectionMatch) {
      const label = sectionMatch[1].trim();
      const rest = sectionMatch[2].trim();

      // Skip tab section headers like "[Tab - Intro]"
      if (/^tab\b/i.test(label)) {
        i++;
        continue;
      }

      blocks.push({ type: "section", label });

      if (rest) {
        const restChords =
          line.chords.length > 0
            ? line.chords.map((c) => c.chord)
            : extractChordsFromPlainLine(rest).map((c) => c.chord);

        if (restChords.length > 0) {
          blocks.push({ type: "chords_only", chords: restChords });
        }
      }
      i++;
      continue;
    }

    // Pure chord line (known from <b> tags!)
    if (isPureChordTaggedLine(line)) {
      const next = lines[i + 1];
      const nextTrimmed = next?.text.trim() ?? "";

      const nextIsLyric =
        Boolean(nextTrimmed) &&
        !TAB_LINE_REGEX.test(next.text) &&
        !BRACKET_SECTION_REGEX.test(next.text) &&
        !isPureChordTaggedLine(next);

      if (nextIsLyric) {
        blocks.push({
          type: "lyric_line",
          chords: line.chords,
          lyric: next.text,
        });
        i += 2;
        continue;
      }

      blocks.push({
        type: "chords_only",
        chords: line.chords.map((c) => c.chord),
      });
      i++;
      continue;
    }

    // Line with mixed text/chords or plain lyrics
    if (line.chords.length > 0) {
      blocks.push({
        type: "lyric_line",
        chords: line.chords,
        lyric: line.text,
      });
    } else {
      blocks.push({
        type: "lyric_line",
        chords: [],
        lyric: line.text,
      });
    }
    i++;
  }

  return blocks;
}

/**
 * Deterministic HTML extractor for Cifra Club pages, built from Playwright MCP DOM findings.
 */
export function parseCifraClubHtml(
  html: string,
  sourceUrl: string | null = null
): ExtractedCifra {
  const $ = cheerio.load(html);
  const warnings: string[] = [];

  let title = "";
  let artist = "";
  let genre = "";

  // 1. Primary metadata extraction via JSON-LD (immune to CSS module class hashing)
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const raw = $(el).text();
      if (!raw) return;
      const data = JSON.parse(raw);
      const items = Array.isArray(data) ? data : [data];

      for (const item of items) {
        const types = Array.isArray(item["@type"])
          ? item["@type"]
          : [item["@type"]];

        if (types.includes("MusicComposition") && typeof item.name === "string") {
          title = title || item.name.trim();
        }
        if (
          types.includes("MusicRecording") &&
          item.byArtist &&
          typeof item.byArtist.name === "string"
        ) {
          artist = artist || item.byArtist.name.trim();
        }
        if (
          types.includes("BreadcrumbList") &&
          Array.isArray(item.itemListElement)
        ) {
          const styleCrumb = item.itemListElement.find(
            (crumb: { position?: number; name?: string; item?: string }) =>
              (typeof crumb.item === "string" &&
                crumb.item.includes("/estilos/")) ||
              crumb.position === 2
          );
          if (styleCrumb && typeof styleCrumb.name === "string") {
            genre = genre || normalizeGenre(styleCrumb.name);
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });

  // 2. Fallback title/artist via DOM & og:title
  if (!title) {
    const h1Clone = $("h1").first().clone();
    h1Clone.find(".u-srOnly").remove();
    title = h1Clone.text().replace(/\s+/g, " ").trim();
  }

  if (!artist) {
    const ogTitle = $('meta[property="og:title"]').attr("content") || "";
    const parts = ogTitle.split(" - ").map((s) => s.trim());
    if (parts.length >= 2) {
      if (!title) title = parts[0];
      artist = parts[1];
    }
  }

  if (!artist) {
    artist =
      $("h2.t3 a, .t3 a, a[href] h2").first().text().trim() ||
      "Artista Desconhecido";
  }

  if (!title) {
    title = "Sem Título";
  }

  // 3. Original Key via data-anchor="--chord-tone" (modern) or #cifra_tom (legacy)
  const rawToneText =
    $('[data-chord-config="true"] button[data-anchor="--chord-tone"]')
      .first()
      .text()
      .trim() ||
    $('button[data-anchor="--chord-tone"]').first().text().trim() ||
    $("#cifra_tom a").first().text().trim() ||
    $("#cifra_tom").first().text().trim() ||
    "";

  const { key: parsedKey, soundingKey } = parseToneString(rawToneText);

  // 4. Capo via data-anchor="--chord-capo" (modern) or #capo / #cifra_capo
  const rawCapoText =
    $('[data-chord-config="true"] button[data-anchor="--chord-capo"]')
      .first()
      .text()
      .trim() ||
    $('button[data-anchor="--chord-capo"]').first().text().trim() ||
    $("#capo").first().text().trim() ||
    $("#cifra_capo").first().text().trim() ||
    "";

  const capo = parseCapoString(rawCapoText);

  if (capo > 0 && soundingKey && soundingKey !== parsedKey) {
    warnings.push(
      `Capotraste na ${capo}ª casa detectado: tom soante ${soundingKey}, acordes na forma de ${parsedKey}.`
    );
  }

  // 5. Chord sheet <pre>
  let preEl = $("pre")
    .filter((_, el) => $(el).find("b").length > 0)
    .first();

  if (preEl.length === 0) {
    preEl = $(".cifra_cnt pre, pre").first();
  }

  let contentBlocks: ContentBlock[] = [];
  if (preEl.length > 0) {
    const taggedLines = extractLinesFromPre($, preEl);
    contentBlocks = convertTaggedLinesToBlocks(taggedLines);
  } else {
    warnings.push(
      "Container <pre> da cifra não foi encontrado na página. Use o modo Texto Bruto."
    );
  }

  // If tone wasn't found in DOM, infer from first chord in contentBlocks
  let originalKey = rawToneText ? parsedKey : inferKeyFromBlocks(contentBlocks);
  if (!originalKey) originalKey = "C";

  return {
    title,
    artist,
    genre: normalizeGenre(genre),
    original_key: originalKey,
    capo,
    source_url: sourceUrl,
    content_blocks: contentBlocks,
    warnings: warnings.length > 0 ? warnings : undefined,
  };
}

/**
 * Extracts chord tokens and their exact column index from a raw text line.
 */
export function extractChordsFromPlainLine(line: string): ChordPosition[] {
  const chords: ChordPosition[] = [];
  const tokenRegex = /\S+/g;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(line)) !== null) {
    const token = match[0];
    // Strip wrapping parentheses around a single chord like "(G/B)"
    const unwrapped = token.replace(/^\((.+)\)$/, "$1");
    if (isValidChordToken(unwrapped)) {
      chords.push({
        chord: unwrapped,
        charIndex: match.index + (token.startsWith("(") ? 1 : 0),
      });
    }
  }

  return chords;
}

/**
 * Determines whether a raw text line is a chord line (vs a lyric line).
 */
export function isRawChordLine(line: string): boolean {
  const cleaned = cleanLine(line);
  const trimmed = cleaned.trim();
  if (!trimmed) return false;
  if (TAB_LINE_REGEX.test(cleaned)) return false;

  const tokens = trimmed.split(/\s+/);
  let chordCount = 0;
  let nonDecorationCount = 0;

  for (const rawTok of tokens) {
    const unwrapped = rawTok.replace(/^\((.+)\)$/, "$1");
    if (isValidChordToken(unwrapped)) {
      chordCount++;
      nonDecorationCount++;
    } else if (CHORD_LINE_DECORATION_REGEX.test(rawTok)) {
      // Allowed chord-line symbols: |, (2x), -, etc.
      continue;
    } else {
      // Any non-chord word immediately disqualifies it as a pure chord line
      return false;
    }
  }

  if (chordCount === 0 || nonDecorationCount === 0) return false;

  // Disambiguate short Portuguese lyric lines like "E a" or "Em"
  const allAmbiguous = tokens.every((t) => AMBIGUOUS_PT_SINGLE_TOKENS.has(t));
  if (allAmbiguous && tokens.length >= 2 && !/\s{2,}/.test(trimmed)) {
    return false;
  }

  return true;
}

export function inferKeyFromBlocks(blocks: ContentBlock[]): string {
  for (const block of blocks) {
    const firstChord =
      block.type === "chords_only"
        ? block.chords[0]
        : block.type === "lyric_line"
          ? block.chords[0]?.chord
          : undefined;

    if (firstChord) {
      const parsed = parseChord(firstChord);
      if (parsed) {
        const isMinor =
          parsed.quality.startsWith("m") && !parsed.quality.startsWith("maj");
        return `${parsed.root}${isMinor ? "m" : ""}`;
      }
    }
  }
  return "C";
}

/**
 * Fallback deterministic parser for raw pasted text (alternating chord + lyric lines).
 */
export function parseRawCifraText(rawText: string): {
  blocks: ContentBlock[];
  detectedKey: string | null;
  detectedCapo: number;
  detectedGenre: string | null;
} {
  const rawLines = rawText.split(/\r?\n/).map((l) => cleanLine(l));
  const blocks: ContentBlock[] = [];
  let detectedKey: string | null = null;
  let detectedCapo = 0;
  let detectedGenre: string | null = null;

  let i = 0;
  while (i < rawLines.length) {
    const line = rawLines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Metadata headers optionally pasted at top ("Tom: G", "Capotraste: 2ª casa", "Gênero: Samba")
    const tomHeader = trimmed.match(/^Tom\s*:\s*(.+)$/i);
    if (tomHeader) {
      detectedKey = parseToneString(tomHeader[1]).key;
      i++;
      continue;
    }

    const capoHeader = trimmed.match(/^Capo(?:traste)?\s*:\s*(.+)$/i);
    if (capoHeader) {
      detectedCapo = parseCapoString(capoHeader[1]);
      i++;
      continue;
    }

    const genreHeader = trimmed.match(/^G[eê]nero\s*:\s*(.+)$/i);
    if (genreHeader) {
      detectedGenre = normalizeGenre(genreHeader[1]);
      i++;
      continue;
    }

    // Skip tablature lines
    if (TAB_LINE_REGEX.test(line)) {
      i++;
      continue;
    }

    // Bracket section header: [Refrão] or [Intro] C  G  Am  F
    const bracketMatch = line.match(BRACKET_SECTION_REGEX);
    if (bracketMatch) {
      const label = bracketMatch[1].trim();
      const rest = bracketMatch[2].trim();

      if (/^tab\b/i.test(label)) {
        i++;
        continue;
      }

      blocks.push({ type: "section", label });

      if (rest && isRawChordLine(rest)) {
        blocks.push({
          type: "chords_only",
          chords: extractChordsFromPlainLine(rest).map((c) => c.chord),
        });
      }
      i++;
      continue;
    }

    // Plain section header: "Refrão:", "Intro:", etc.
    const rawSectionMatch = trimmed.match(RAW_SECTION_LABEL_REGEX);
    if (rawSectionMatch) {
      blocks.push({ type: "section", label: rawSectionMatch[1].trim() });
      i++;
      continue;
    }

    // Chord line
    if (isRawChordLine(line)) {
      const chords = extractChordsFromPlainLine(line);
      const next = rawLines[i + 1];
      const nextTrimmed = next?.trim() ?? "";

      const nextIsLyric =
        Boolean(nextTrimmed) &&
        !TAB_LINE_REGEX.test(next) &&
        !BRACKET_SECTION_REGEX.test(next) &&
        !RAW_SECTION_LABEL_REGEX.test(nextTrimmed) &&
        !isRawChordLine(next);

      if (nextIsLyric) {
        blocks.push({
          type: "lyric_line",
          chords,
          lyric: next.replace(/\s+$/, ""),
        });
        i += 2;
        continue;
      }

      blocks.push({
        type: "chords_only",
        chords: chords.map((c) => c.chord),
      });
      i++;
      continue;
    }

    // Plain lyric line without chords above
    blocks.push({
      type: "lyric_line",
      chords: [],
      lyric: line.replace(/\s+$/, ""),
    });
    i++;
  }

  return {
    blocks,
    detectedKey: detectedKey ?? inferKeyFromBlocks(blocks),
    detectedCapo,
    detectedGenre,
  };
}
