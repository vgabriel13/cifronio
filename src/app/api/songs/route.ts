import { NextResponse } from "next/server";
import {
  createSong,
  getCatalogFacets,
  getStorageMode,
  listSongsPaginated,
} from "@/lib/data/repository";
import { requireWriteAuth } from "@/lib/security/auth";
import {
  validateCifraClubUrl,
  validateContentBlocks,
} from "@/lib/security/validation";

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
  const authError = requireWriteAuth(request);
  if (authError) return authError;

  try {
    const body = (await request.json()) as {
      title?: string;
      artist?: string;
      genre?: string;
      original_key?: string;
      capo?: number;
      source_url?: string | null;
      content_blocks?: unknown;
    };

    const title = (body.title ?? "").trim().slice(0, 160);
    const artist = (body.artist ?? "").trim().slice(0, 120);
    const genre = (body.genre ?? "Outros").trim().slice(0, 40);
    const originalKey = (body.original_key ?? "C").trim().slice(0, 8);

    if (!title || !artist) {
      return NextResponse.json(
        { error: "Título e Artista são obrigatórios." },
        { status: 400 }
      );
    }

    const validatedBlocks = validateContentBlocks(body.content_blocks);
    if (!validatedBlocks.ok) {
      return NextResponse.json(
        { error: validatedBlocks.error },
        { status: 400 }
      );
    }

    let safeSourceUrl: string | null = null;
    if (body.source_url) {
      const checkUrl = validateCifraClubUrl(body.source_url);
      if (checkUrl.ok) {
        safeSourceUrl = checkUrl.normalizedUrl;
      }
    }

    const song = await createSong({
      title,
      artist,
      genre,
      original_key: originalKey,
      capo: body.capo ?? 0,
      source_url: safeSourceUrl,
      content_blocks: validatedBlocks.blocks,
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
