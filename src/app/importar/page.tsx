import { AppHeader } from "@/components/AppHeader";
import { ImportClient } from "@/components/ImportClient";
import { getStorageMode } from "@/lib/data/repository";

export const dynamic = "force-dynamic";

export default function ImportarPage() {
  return (
    <div className="min-h-dvh">
      <AppHeader storageMode={getStorageMode()} />
      <main>
        <ImportClient />
      </main>
    </div>
  );
}
