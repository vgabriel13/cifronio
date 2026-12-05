import { NextResponse } from "next/server";
import {
  deletePlaylist,
  getPlaylistWithSongs,
  updatePlaylist,
} from "@/lib/data/repository";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const playlist = await getPlaylistWithSongs(id);
    if (!playlist) {
      return NextResponse.json(
        { error: "Repertório não encontrado." },
        { status: 404 }
      );
    }
    return NextResponse.json({ playlist });
  } catch (err) {
    console.error("[GET /api/playlists/[id]]", err);
    return NextResponse.json(
      { error: "Erro ao carregar repertório." },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await request.json()) as {
      name?: string;
      description?: string;
    };
    const updated = await updatePlaylist(id, body);
    if (!updated) {
      return NextResponse.json(
        { error: "Repertório não encontrado." },
        { status: 404 }
      );
    }
    return NextResponse.json({ playlist: updated });
  } catch (err) {
    console.error("[PATCH /api/playlists/[id]]", err);
    return NextResponse.json(
      { error: "Erro ao atualizar repertório." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    await deletePlaylist(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[DELETE /api/playlists/[id]]", err);
    return NextResponse.json(
      { error: "Erro ao excluir repertório." },
      { status: 500 }
    );
  }
}
