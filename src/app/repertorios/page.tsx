import { AppHeader } from "@/components/AppHeader";
import { PlaylistsClient } from "@/components/PlaylistsClient";
import { getStorageMode, listPlaylists } from "@/lib/data/repository";

export const dynamic = "force-dynamic";

export default async function RepertoriosPage() {
  const playlists = await listPlaylists();

  return (
    <div className="min-h-dvh">
      <AppHeader storageMode={getStorageMode()} />
      <main>
        <PlaylistsClient initialPlaylists={playlists} />
      </main>
    </div>
  );
}
