import { AppHeader } from "@/components/AppHeader";
import { CatalogClient } from "@/components/CatalogClient";
import {
  getCatalogFacets,
  getStorageMode,
  listPlaylists,
  listSongsPaginated,
} from "@/lib/data/repository";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 60;

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ genre?: string; artist?: string }>;
}) {
  const { genre, artist } = await searchParams;
  const initialGenre = genre || "Todos";
  const initialArtist = artist || "Todos";

  const [initialPage, facets, playlists] = await Promise.all([
    listSongsPaginated({
      genre: initialGenre !== "Todos" ? initialGenre : undefined,
      artist: initialArtist !== "Todos" ? initialArtist : undefined,
      limit: PAGE_SIZE,
      offset: 0,
    }),
    getCatalogFacets(),
    listPlaylists(),
  ]);

  return (
    <div className="min-h-dvh">
      <AppHeader storageMode={getStorageMode()} />
      <main>
        <CatalogClient
          initialPage={initialPage}
          facets={facets}
          initialPlaylists={playlists}
          initialGenre={initialGenre}
          initialArtist={initialArtist}
        />
      </main>
    </div>
  );
}
