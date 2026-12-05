import { NextResponse } from "next/server";
import {
  createPlaylist,
  getStorageMode,
  listPlaylists,
} from "@/lib/data/repository";
import { requireWriteAuth } from "@/lib/security/auth";

export async function GET() {
  try {
    const playlists = await listPlaylists();
    return NextResponse.json({ playlists, storageMode: getStorageMode() });
  } catch (err) {
    console.error("[GET /api/playlists]", err);
    return NextResponse.json(
      { error: "Falha ao listar repertórios." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  const authError = requireWriteAuth(request);
  if (authError) return authError;

  try {
    const body = (await request.json()) as {
      name?: string;
      description?: string;
    };

    const name = (body.name ?? "").trim().slice(0, 100);
    const description = (body.description ?? "").trim().slice(0, 300);

    if (!name) {
      return NextResponse.json(
        { error: "O nome do repertório é obrigatório." },
        { status: 400 }
      );
    }

    const playlist = await createPlaylist(name, description);
    return NextResponse.json({ playlist }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/playlists]", err);
    return NextResponse.json(
      { error: "Falha ao criar repertório." },
      { status: 500 }
    );
  }
}
