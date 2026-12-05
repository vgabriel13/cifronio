import { AppHeader } from "@/components/AppHeader";
import { CatalogClient } from "@/components/CatalogClient";
import {
  getStorageMode,
  listPlaylists,
  listSongs,
} from "@/lib/data/repository";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [songs, playlists] = await Promise.all([listSongs(), listPlaylists()]);

  return (
    <div className="min-h-dvh">
      <AppHeader storageMode={getStorageMode()} />
      <main>
        <CatalogClient initialSongs={songs} initialPlaylists={playlists} />
      </main>
    </div>
  );
}
