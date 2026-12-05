import { NextResponse } from "next/server";
import {
  createPlaylist,
  getStorageMode,
  listPlaylists,
} from "@/lib/data/repository";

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
  try {
    const body = (await request.json()) as {
      name?: string;
      description?: string;
    };

    if (!body.name?.trim()) {
      return NextResponse.json(
        { error: "O nome do repertório é obrigatório." },
        { status: 400 }
      );
    }

    const playlist = await createPlaylist(body.name, body.description ?? "");
    return NextResponse.json({ playlist }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/playlists]", err);
    return NextResponse.json(
      { error: "Falha ao criar repertório." },
      { status: 500 }
    );
  }
}
