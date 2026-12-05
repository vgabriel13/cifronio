import { AppHeader } from "@/components/AppHeader";
import { CatalogClient } from "@/components/CatalogClient";
import {
  getStorageMode,
  listPlaylists,
  listSongs,
} from "@/lib/data/repository";

export const dynamic = "force-dynamic";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ genre?: string; artist?: string }>;
}) {
  const [{ genre, artist }, songs, playlists] = await Promise.all([
    searchParams,
    listSongs(),
    listPlaylists(),
  ]);

  return (
    <div className="min-h-dvh">
      <AppHeader storageMode={getStorageMode()} />
      <main>
        <CatalogClient
          initialSongs={songs}
          initialPlaylists={playlists}
          initialGenre={genre || "Todos"}
          initialArtist={artist || "Todos"}
        />
      </main>
    </div>
  );
}
