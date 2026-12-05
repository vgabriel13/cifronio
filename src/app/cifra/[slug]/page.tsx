import { notFound } from "next/navigation";
import { CifraViewerClient } from "@/components/CifraViewerClient";
import {
  getPlaylistWithSongs,
  getSongBySlug,
} from "@/lib/data/repository";

export const dynamic = "force-dynamic";

export default async function CifraPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ playlist?: string }>;
}) {
  const { slug } = await params;
  const { playlist: playlistId } = await searchParams;

  const song = await getSongBySlug(slug);
  if (!song) {
    notFound();
  }

  let playlistContext: {
    playlist: NonNullable<Awaited<ReturnType<typeof getPlaylistWithSongs>>>;
    currentIndex: number;
    savedSemitones: number;
  } | null = null;

  if (playlistId) {
    const playlist = await getPlaylistWithSongs(playlistId);
    if (playlist) {
      const idx = playlist.songs.findIndex((item) => item.song_id === song.id);
      if (idx !== -1) {
        playlistContext = {
          playlist,
          currentIndex: idx,
          savedSemitones: playlist.songs[idx].transpose_semitones,
        };
      }
    }
  }

  return <CifraViewerClient song={song} playlistContext={playlistContext} />;
}
