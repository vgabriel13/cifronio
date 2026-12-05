import { NextResponse } from "next/server";
import {
  addSongToPlaylist,
  removeSongFromPlaylist,
  reorderPlaylistSongs,
  updatePlaylistSongTranspose,
} from "@/lib/data/repository";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: playlistId } = await context.params;
    const body = (await request.json()) as {
      songId?: string;
      transpose_semitones?: number;
    };

    if (!body.songId) {
      return NextResponse.json(
        { error: "songId é obrigatório." },
        { status: 400 }
      );
    }

    const result = await addSongToPlaylist(
      playlistId,
      body.songId,
      body.transpose_semitones ?? 0
    );

    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/playlists/[id]/songs]", err);
    return NextResponse.json(
      { error: "Erro ao adicionar cifra ao repertório." },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: playlistId } = await context.params;
    const body = (await request.json()) as {
      songId?: string;
      transpose_semitones?: number;
      orderedSongIds?: string[];
    };

    if (Array.isArray(body.orderedSongIds)) {
      await reorderPlaylistSongs(playlistId, body.orderedSongIds);
      return NextResponse.json({ ok: true });
    }

    if (body.songId && typeof body.transpose_semitones === "number") {
      await updatePlaylistSongTranspose(
        playlistId,
        body.songId,
        body.transpose_semitones
      );
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json(
      { error: "Payload inválido para atualização do repertório." },
      { status: 400 }
    );
  } catch (err) {
    console.error("[PATCH /api/playlists/[id]/songs]", err);
    return NextResponse.json(
      { error: "Erro ao atualizar música no repertório." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id: playlistId } = await context.params;
    const { searchParams } = new URL(request.url);
    const songId = searchParams.get("songId");

    if (!songId) {
      return NextResponse.json(
        { error: "songId é obrigatório." },
        { status: 400 }
      );
    }

    await removeSongFromPlaylist(playlistId, songId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[DELETE /api/playlists/[id]/songs]", err);
    return NextResponse.json(
      { error: "Erro ao remover música do repertório." },
      { status: 500 }
    );
  }
}
