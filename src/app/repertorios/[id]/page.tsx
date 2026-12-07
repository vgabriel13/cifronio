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
  const isLocalId = id.startsWith("local-");

  const [playlist, allSongs] = await Promise.all([
    isLocalId ? Promise.resolve(null) : getPlaylistWithSongs(id),
    listSongs({ limit: 200 }),
  ]);

  return (
    <div className="min-h-dvh">
      <AppHeader storageMode={getStorageMode()} />
      <main>
        <PlaylistDetailClient
          playlistId={id}
          initialPlaylist={playlist}
          allSongs={allSongs}
        />
      </main>
    </div>
  );
}
