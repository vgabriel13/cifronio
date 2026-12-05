import { NextResponse } from "next/server";
import { deleteSong, getSongById, updateSong } from "@/lib/data/repository";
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
    const song = await getSongById(id);
    if (!song) {
      return NextResponse.json(
        { error: "Cifra não encontrada." },
        { status: 404 }
      );
    }
    return NextResponse.json({ song });
  } catch (err) {
    console.error("[GET /api/songs/[id]]", err);
    return NextResponse.json(
      { error: "Erro ao buscar cifra." },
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
      title?: string;
      artist?: string;
      genre?: string;
      original_key?: string;
      capo?: number;
    };

    const updated = await updateSong(id, {
      title: body.title?.slice(0, 160),
      artist: body.artist?.slice(0, 120),
      genre: body.genre?.slice(0, 40),
      original_key: body.original_key?.slice(0, 8),
      capo: body.capo,
    });

    if (!updated) {
      return NextResponse.json(
        { error: "Cifra não encontrada." },
        { status: 404 }
      );
    }
    return NextResponse.json({ song: updated });
  } catch (err) {
    console.error("[PATCH /api/songs/[id]]", err);
    return NextResponse.json(
      { error: "Erro ao atualizar cifra." },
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
    await deleteSong(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[DELETE /api/songs/[id]]", err);
    return NextResponse.json(
      { error: "Erro ao excluir cifra." },
      { status: 500 }
    );
  }
}
