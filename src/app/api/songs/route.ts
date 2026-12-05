import { NextResponse } from "next/server";
import {
  createSong,
  getCatalogFacets,
  getStorageMode,
  listSongsPaginated,
} from "@/lib/data/repository";
import type { ContentBlock } from "@/lib/types";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q") ?? undefined;
    const genre = searchParams.get("genre") ?? undefined;
    const artist = searchParams.get("artist") ?? undefined;
    const limitParam = searchParams.get("limit");
    const offsetParam = searchParams.get("offset");
    const includeFacets = searchParams.get("facets") === "1";

    const limit = limitParam ? Number(limitParam) : 60;
    const offset = offsetParam ? Number(offsetParam) : 0;

    const [page, facets] = await Promise.all([
      listSongsPaginated({ q, genre, artist, limit, offset }),
      includeFacets ? getCatalogFacets() : Promise.resolve(undefined),
    ]);

    return NextResponse.json({
      songs: page.songs,
      total: page.total,
      limit: page.limit,
      offset: page.offset,
      hasMore: page.hasMore,
      ...(facets ? { facets } : {}),
      storageMode: getStorageMode(),
    });
  } catch (err) {
    console.error("[GET /api/songs]", err);
    return NextResponse.json(
      { error: "Falha ao listar cifras." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      title?: string;
      artist?: string;
      genre?: string;
      original_key?: string;
      capo?: number;
      source_url?: string | null;
      content_blocks?: ContentBlock[];
    };

    if (!body.title?.trim() || !body.artist?.trim()) {
      return NextResponse.json(
        { error: "Título e Artista são obrigatórios." },
        { status: 400 }
      );
    }

    if (!Array.isArray(body.content_blocks) || body.content_blocks.length === 0) {
      return NextResponse.json(
        { error: "A cifra precisa ter pelo menos um bloco de conteúdo." },
        { status: 400 }
      );
    }

    const song = await createSong({
      title: body.title,
      artist: body.artist,
      genre: body.genre || "Outros",
      original_key: body.original_key || "C",
      capo: body.capo ?? 0,
      source_url: body.source_url ?? null,
      content_blocks: body.content_blocks,
    });

    return NextResponse.json({ song }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/songs]", err);
    return NextResponse.json(
      { error: "Falha ao salvar cifra." },
      { status: 500 }
    );
  }
}
