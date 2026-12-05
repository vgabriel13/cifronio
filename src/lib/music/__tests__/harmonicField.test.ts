import { describe, it, expect } from "vitest";
import {
  getEquivalentHarmonicFieldKeys,
  parseSongHarmonicField,
  rankRelatedSongs,
} from "../harmonicField";
import type { SongSummary } from "@/lib/types";

describe("harmonicField & related song suggestions", () => {
  it("maps major and relative minor keys to the same diatonic harmonic field", () => {
    const cField = parseSongHarmonicField("C");
    const amField = parseSongHarmonicField("Am");
    expect(cField?.harmonicFieldPc).toBe(0);
    expect(amField?.harmonicFieldPc).toBe(0);
    expect(cField?.fieldLabel).toBe("C / Am");
    expect(amField?.fieldLabel).toBe("C / Am");

    const gField = parseSongHarmonicField("G");
    const emField = parseSongHarmonicField("Em");
    expect(gField?.harmonicFieldPc).toBe(emField?.harmonicFieldPc);
    expect(emField?.fieldLabel).toBe("G / Em");

    const equiv = getEquivalentHarmonicFieldKeys("Em");
    expect(equiv).toContain("G");
    expect(equiv).toContain("Em");
  });

  it("ranks suggestions prioritizing same harmonic field + genre + artist with reasons", () => {
    const base: SongSummary = {
      id: "1",
      slug: "zeca-verdade",
      title: "Verdade",
      artist: "Zeca Pagodinho",
      genre: "Samba",
      original_key: "G",
      capo: 0,
      created_at: "2026-01-01T00:00:00Z",
    };

    const candidates: SongSummary[] = [
      base,
      {
        id: "2",
        slug: "zeca-maneiras",
        title: "Maneiras",
        artist: "Zeca Pagodinho",
        genre: "Samba",
        original_key: "Em", // relative minor of G + same artist + same genre!
        capo: 0,
        created_at: "2026-01-01T00:00:00Z",
      },
      {
        id: "3",
        slug: "fundo-amizade",
        title: "A Amizade",
        artist: "Fundo de Quintal",
        genre: "Samba",
        original_key: "G", // exact same key + same genre
        capo: 0,
        created_at: "2026-01-01T00:00:00Z",
      },
      {
        id: "4",
        slug: "rock-unrelated",
        title: "Unrelated Rock",
        artist: "Banda X",
        genre: "Rock",
        original_key: "C#", // distant key, different genre & artist
        capo: 0,
        created_at: "2026-01-01T00:00:00Z",
      },
    ];

    const ranked = rankRelatedSongs(base, candidates, 5);
    expect(ranked.length).toBe(2);
    expect(ranked[0].song.id).toBe("2");
    expect(ranked[0].reasons).toEqual(
      expect.arrayContaining(["same_artist", "same_genre", "same_harmonic_field"])
    );
    expect(ranked[1].song.id).toBe("3");
    expect(ranked[1].reasons).toEqual(
      expect.arrayContaining(["same_genre", "same_harmonic_field"])
    );
  });
});
