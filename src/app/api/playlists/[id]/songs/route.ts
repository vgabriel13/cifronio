import { NextResponse } from "next/server";
import {
  addSongToPlaylist,
  removeSongFromPlaylist,
  reorderPlaylistSongs,
  updatePlaylistSongTranspose,
} from "@/lib/data/repository";
import { requireWriteAuth } from "@/lib/security/auth";
import { validateUuidLike } from "@/lib/security/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const authError = requireWriteAuth(request);
  if (authError) return authError;

  try {
    const { id: playlistId } = await context.params;
    if (!validateUuidLike(playlistId)) {
      return NextResponse.json({ error: "ID inválido." }, { status: 400 });
    }

    const body = (await request.json()) as {
      songId?: string;
      transpose_semitones?: number;
    };

    if (!body.songId || !validateUuidLike(body.songId)) {
      return NextResponse.json(
        { error: "songId inválido ou ausente." },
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
  const authError = requireWriteAuth(request);
  if (authError) return authError;

  try {
    const { id: playlistId } = await context.params;
    if (!validateUuidLike(playlistId)) {
      return NextResponse.json({ error: "ID inválido." }, { status: 400 });
    }

    const body = (await request.json()) as {
      songId?: string;
      transpose_semitones?: number;
      orderedSongIds?: string[];
    };

    if (Array.isArray(body.orderedSongIds)) {
      if (
        body.orderedSongIds.length > 500 ||
        !body.orderedSongIds.every((sid) => validateUuidLike(sid))
      ) {
        return NextResponse.json(
          { error: "Lista de músicas inválida." },
          { status: 400 }
        );
      }
      await reorderPlaylistSongs(playlistId, body.orderedSongIds);
      return NextResponse.json({ ok: true });
    }

    if (
      body.songId &&
      validateUuidLike(body.songId) &&
      typeof body.transpose_semitones === "number"
    ) {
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
  const authError = requireWriteAuth(request);
  if (authError) return authError;

  try {
    const { id: playlistId } = await context.params;
    const { searchParams } = new URL(request.url);
    const songId = searchParams.get("songId");

    if (!validateUuidLike(playlistId) || !songId || !validateUuidLike(songId)) {
      return NextResponse.json(
        { error: "Parâmetros inválidos." },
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
