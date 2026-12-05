export function toSlug(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function buildSongSlug(artist: string, title: string): string {
  const artistSlug = toSlug(artist);
  const titleSlug = toSlug(title);
  if (artistSlug && titleSlug) return `${artistSlug}-${titleSlug}`;
  return titleSlug || artistSlug || `cifra-${Date.now()}`;
}
