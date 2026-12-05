import { NextResponse } from "next/server";
import { deleteSong, getSongById, updateSong } from "@/lib/data/repository";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const song = await getSongById(id);
    if (!song) {
      return NextResponse.json({ error: "Cifra não encontrada." }, { status: 404 });
    }
    return NextResponse.json({ song });
  } catch (err) {
    console.error("[GET /api/songs/[id]]", err);
    return NextResponse.json({ error: "Erro ao buscar cifra." }, { status: 500 });
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await request.json()) as {
      title?: string;
      artist?: string;
      genre?: string;
      original_key?: string;
      capo?: number;
    };
    const updated = await updateSong(id, body);
    if (!updated) {
      return NextResponse.json({ error: "Cifra não encontrada." }, { status: 404 });
    }
    return NextResponse.json({ song: updated });
  } catch (err) {
    console.error("[PATCH /api/songs/[id]]", err);
    return NextResponse.json({ error: "Erro ao atualizar cifra." }, { status: 500 });
  }
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    await deleteSong(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[DELETE /api/songs/[id]]", err);
    return NextResponse.json({ error: "Erro ao excluir cifra." }, { status: 500 });
  }
}
