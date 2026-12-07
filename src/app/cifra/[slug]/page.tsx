import { notFound } from "next/navigation";
import { CifraViewerClient } from "@/components/CifraViewerClient";
import {
  getPlaylistWithSongs,
  getSongBySlug,
  getSongCompanionData,
} from "@/lib/data/repository";
import type { SongNavMode } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function CifraPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{
    playlist?: string;
    artist?: string;
    genre?: string;
  }>;
}) {
  const { slug } = await params;
  const { playlist: playlistId, artist, genre } = await searchParams;

  const song = await getSongBySlug(slug);
  if (!song) {
    notFound();
  }

  let playlistContext: {
    playlist: NonNullable<Awaited<ReturnType<typeof getPlaylistWithSongs>>>;
    currentIndex: number;
    savedSemitones: number;
  } | null = null;

  let loadedPlaylist: Awaited<ReturnType<typeof getPlaylistWithSongs>> = null;
  if (playlistId && !playlistId.startsWith("local-")) {
    loadedPlaylist = await getPlaylistWithSongs(playlistId);
    if (loadedPlaylist) {
      const idx = loadedPlaylist.songs.findIndex(
        (item) => item.song_id === song.id
      );
      if (idx !== -1) {
        playlistContext = {
          playlist: loadedPlaylist,
          currentIndex: idx,
          savedSemitones: loadedPlaylist.songs[idx].transpose_semitones,
        };
      }
    }
  }

  const preferredMode: SongNavMode | null = playlistId
    ? "playlist"
    : artist
      ? "artist"
      : genre
        ? "genre"
        : null;

  const companion = await getSongCompanionData(song, {
    playlist: loadedPlaylist,
    preferredMode,
  });

  return (
    <CifraViewerClient
      song={song}
      playlistIdParam={playlistId ?? null}
      playlistContext={playlistContext}
      suggestions={companion.suggestions}
      navQueues={companion.queues}
      initialNavMode={companion.defaultNavMode}
    />
  );
}
