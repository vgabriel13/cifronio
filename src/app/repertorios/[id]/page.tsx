import { notFound } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { PlaylistDetailClient } from "@/components/PlaylistDetailClient";
import {
  getPlaylistWithSongs,
  getStorageMode,
  listSongs,
} from "@/lib/data/repository";

export const dynamic = "force-dynamic";

export default async function RepertorioDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [playlist, allSongs] = await Promise.all([
    getPlaylistWithSongs(id),
    listSongs({ limit: 200 }),
  ]);

  if (!playlist) {
    notFound();
  }

  return (
    <div className="min-h-dvh">
      <AppHeader storageMode={getStorageMode()} />
      <main>
        <PlaylistDetailClient initialPlaylist={playlist} allSongs={allSongs} />
      </main>
    </div>
  );
}
