import { NextResponse } from "next/server";
import { parseCifraClubHtml, parseRawCifraText } from "@/lib/music/parser";
import { requireWriteAuth } from "@/lib/security/auth";
import {
  MAX_HTML_RESPONSE_BYTES,
  MAX_RAW_TEXT_BYTES,
  validateCifraClubUrl,
} from "@/lib/security/validation";

async function readResponseWithLimit(
  response: Response,
  maxBytes: number
): Promise<string> {
  const contentLength = Number(response.headers.get("content-length") || 0);
  if (contentLength > maxBytes) {
    throw new Error("RESPONSE_TOO_LARGE");
  }

  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      throw new Error("RESPONSE_TOO_LARGE");
    }
    return text;
  }

  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        reader.cancel().catch(() => {});
        throw new Error("RESPONSE_TOO_LARGE");
      }
      chunks.push(value);
    }
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8").decode(merged);
}

export async function POST(request: Request) {
  const authError = requireWriteAuth(request);
  if (authError) return authError;

  try {
    const body = (await request.json()) as {
      mode?: "url" | "raw";
      url?: string;
      rawText?: string;
      title?: string;
      artist?: string;
    };

    if (body.mode === "raw") {
      const rawText = (body.rawText ?? "").trim();
      if (!rawText) {
        return NextResponse.json(
          { error: "Cole o texto da cifra antes de converter." },
          { status: 400 }
        );
      }

      if (Buffer.byteLength(rawText, "utf8") > MAX_RAW_TEXT_BYTES) {
        return NextResponse.json(
          { error: "Texto da cifra excede o tamanho máximo permitido (120 KB)." },
          { status: 413 }
        );
      }

      const parsed = parseRawCifraText(rawText);
      if (parsed.blocks.length === 0) {
        return NextResponse.json(
          {
            error:
              "Não foi possível identificar linhas ou acordes no texto colado.",
          },
          { status: 422 }
        );
      }

      return NextResponse.json({
        title: (body.title?.trim() || "").slice(0, 160),
        artist: (body.artist?.trim() || "").slice(0, 120),
        genre: parsed.detectedGenre || "Outros",
        original_key: parsed.detectedKey || "C",
        capo: parsed.detectedCapo,
        source_url: null,
        content_blocks: parsed.blocks,
      });
    }

    // Default: URL mode (Cifra Club deterministic SSR HTML extraction with strict SSRF protection)
    const validated = validateCifraClubUrl(body.url ?? "");
    if (!validated.ok) {
      return NextResponse.json({ error: validated.error }, { status: 400 });
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);

    let currentUrl = validated.normalizedUrl;
    let response: Response;

    try {
      // Follow at most 2 validated same-domain HTTPS redirects (prevents redirect-based SSRF)
      let redirects = 0;
      while (true) {
        response = await fetch(currentUrl, {
          method: "GET",
          redirect: "manual",
          signal: controller.signal,
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            Accept:
              "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7",
          },
          cache: "no-store",
        });

        if (
          response.status >= 300 &&
          response.status < 400 &&
          response.headers.get("location") &&
          redirects < 2
        ) {
          const nextLocation = new URL(
            response.headers.get("location")!,
            currentUrl
          ).toString();
          const recheck = validateCifraClubUrl(nextLocation);
          if (!recheck.ok) {
            return NextResponse.json(
              { error: "Redirecionamento externo bloqueado por segurança." },
              { status: 400 }
            );
          }
          currentUrl = recheck.normalizedUrl;
          redirects++;
          continue;
        }
        break;
      }
    } catch (fetchErr) {
      clearTimeout(timeout);
      const isTimeout =
        fetchErr instanceof Error && fetchErr.name === "AbortError";
      return NextResponse.json(
        {
          error: isTimeout
            ? "Tempo esgotado ao buscar a página no Cifra Club. Tente novamente ou use o modo Texto Bruto."
            : "Não foi possível acessar o link do Cifra Club. Use o modo Texto Bruto como alternativa.",
        },
        { status: 502 }
      );
    } finally {
      clearTimeout(timeout);
    }

    if (!response.ok) {
      return NextResponse.json(
        {
          error: `O Cifra Club retornou status ${response.status}. Verifique o link ou cole a cifra no modo Texto Bruto.`,
        },
        { status: 502 }
      );
    }

    let html: string;
    try {
      html = await readResponseWithLimit(response, MAX_HTML_RESPONSE_BYTES);
    } catch {
      return NextResponse.json(
        { error: "Página excedeu o limite seguro de tamanho (2 MB)." },
        { status: 413 }
      );
    }

    const extracted = parseCifraClubHtml(html, currentUrl);

    if (extracted.content_blocks.length === 0) {
      return NextResponse.json(
        {
          error:
            "A página carregou, mas nenhuma cifra foi encontrada. Confirme se o link aponta para uma música específica (ex: cifraclub.com.br/artista/musica/) ou use o modo Texto Bruto.",
        },
        { status: 422 }
      );
    }

    return NextResponse.json(extracted);
  } catch (err) {
    console.error("[POST /api/extract]", err);
    return NextResponse.json(
      { error: "Erro interno ao processar a cifra." },
      { status: 500 }
    );
  }
}
