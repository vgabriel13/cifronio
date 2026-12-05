import { NextResponse } from "next/server";
import {
  deletePlaylist,
  getPlaylistWithSongs,
  updatePlaylist,
} from "@/lib/data/repository";
import { requireWriteAuth } from "@/lib/security/auth";
import { validateUuidLike } from "@/lib/security/validation";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    if (!validateUuidLike(id)) {
      return NextResponse.json({ error: "ID inválido." }, { status: 400 });
    }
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
  const authError = requireWriteAuth(request);
  if (authError) return authError;

  try {
    const { id } = await context.params;
    if (!validateUuidLike(id)) {
      return NextResponse.json({ error: "ID inválido." }, { status: 400 });
    }
    const body = (await request.json()) as {
      name?: string;
      description?: string;
    };
    const updated = await updatePlaylist(id, {
      name: body.name?.slice(0, 100),
      description: body.description?.slice(0, 300),
    });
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
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authError = requireWriteAuth(request);
  if (authError) return authError;

  try {
    const { id } = await context.params;
    if (!validateUuidLike(id)) {
      return NextResponse.json({ error: "ID inválido." }, { status: 400 });
    }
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
