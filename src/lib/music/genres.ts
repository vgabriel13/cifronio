export const COMMON_GENRES = [
  "Samba",
  "Pagode",
  "MPB",
  "Sertanejo",
  "Pop Rock",
  "Rock",
  "Gospel",
  "Forró",
  "Bossa Nova",
  "Reggae",
  "Axé",
  "Folk",
  "Pop",
  "Internacional",
  "Outros",
] as const;

const GENRE_ALIASES: Record<string, string> = {
  samba: "Samba",
  "samba-enredo": "Samba",
  "samba de raiz": "Samba",
  pagode: "Pagode",
  mpb: "MPB",
  sertanejo: "Sertanejo",
  "pop rock": "Pop Rock",
  poprock: "Pop Rock",
  rock: "Rock",
  "rock and roll": "Rock",
  "gospel/religioso": "Gospel",
  gospel: "Gospel",
  religioso: "Gospel",
  "forró": "Forró",
  forro: "Forró",
  "bossa nova": "Bossa Nova",
  reggae: "Reggae",
  "axé": "Axé",
  axe: "Axé",
  folk: "Folk",
  pop: "Pop",
  internacional: "Internacional",
};

export function normalizeGenre(raw?: string | null): string {
  const cleaned = (raw ?? "").trim();
  if (!cleaned) return "Outros";
  const mapped = GENRE_ALIASES[cleaned.toLowerCase()];
  if (mapped) return mapped;
  return cleaned;
}
