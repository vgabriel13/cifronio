import { NextResponse } from "next/server";
import { parseCifraClubHtml, parseRawCifraText } from "@/lib/music/parser";

const ALLOWED_HOSTS = new Set(["www.cifraclub.com.br", "cifraclub.com.br", "m.cifraclub.com.br"]);

export async function POST(request: Request) {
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

      const parsed = parseRawCifraText(rawText);
      if (parsed.blocks.length === 0) {
        return NextResponse.json(
          { error: "Não foi possível identificar linhas ou acordes no texto colado." },
          { status: 422 }
        );
      }

      return NextResponse.json({
        title: body.title?.trim() || "",
        artist: body.artist?.trim() || "",
        genre: parsed.detectedGenre || "Outros",
        original_key: parsed.detectedKey || "C",
        capo: parsed.detectedCapo,
        source_url: null,
        content_blocks: parsed.blocks,
      });
    }

    // Default: URL mode (Cifra Club deterministic SSR HTML extraction)
    const rawUrl = (body.url ?? "").trim();
    if (!rawUrl) {
      return NextResponse.json(
        { error: "Informe a URL da cifra no Cifra Club." },
        { status: 400 }
      );
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl.startsWith("http") ? rawUrl : `https://${rawUrl}`);
    } catch {
      return NextResponse.json(
        { error: "URL inválida. Verifique o endereço colado." },
        { status: 400 }
      );
    }

    if (!ALLOWED_HOSTS.has(parsedUrl.hostname.toLowerCase())) {
      return NextResponse.json(
        {
          error:
            "No modo URL, apenas links do cifraclub.com.br são suportados. Para outros sites, use a aba Texto Bruto.",
        },
        { status: 400 }
      );
    }

    // Normalize mobile subdomain to www for consistent SSR structure
    parsedUrl.hostname = "www.cifraclub.com.br";

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);

    let response: Response;
    try {
      response = await fetch(parsedUrl.toString(), {
        method: "GET",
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

    const html = await response.text();
    const extracted = parseCifraClubHtml(html, parsedUrl.toString());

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
