/**
 * Deterministic PRNG utilities so every playback and offline stage export
 * produces the exact same microtiming, velocity, and round-robin sequence
 * for a given song seed.
 */

/**
 * FNV-1a 32-bit hash returning an unsigned integer seed from a song ID.
 */
export function deriveSongSeed(songId: string): number {
  let hash = 0x811c9dc5;
  const input = songId || "cifronio-default";
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Mulberry32 deterministic PRNG returning uniform floats in [0, 1).
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
