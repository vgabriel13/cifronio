import { describe, expect, it } from "vitest";
import { parsePlaylistsBackupJson } from "../localUserStore";

describe("parsePlaylistsBackupJson", () => {
  it("parses valid backup payload and clamps out-of-range transpose semitones", () => {
    const raw = JSON.stringify({
      version: 1,
      exportedAt: "2026-12-22T00:00:00.000Z",
      playlists: [
        {
          id: "local-pl-1",
          name: "Roda de Sábado",
          description: "MPB & Pagode",
          created_at: "2026-12-01T12:00:00.000Z",
          songs: [
            {
              id: "pls-1",
              playlist_id: "local-pl-1",
              song_id: "song-1",
              transpose_semitones: 18,
              position: 0,
              song: {
                id: "song-1",
                slug: "artista-musica",
                title: "Música Teste",
                artist: "Artista",
                genre: "MPB",
                original_key: "C",
                capo: 2,
                created_at: "2026-12-01T00:00:00.000Z",
              },
            },
          ],
        },
      ],
      songMemory: {
        "song-1": {
          semitones: -20,
          accidentalPref: "flat",
          scrollSpeed: "dynamic",
          updatedAt: "2026-12-10T00:00:00.000Z",
        },
      },
    });

    const result = parsePlaylistsBackupJson(raw);
    expect(result.playlists).toHaveLength(1);
    expect(result.playlists[0].name).toBe("Roda de Sábado");
    expect(result.playlists[0].songs[0].transpose_semitones).toBe(11);
    expect(result.playlists[0].song_count).toBe(1);
    expect(result.songMemory["song-1"].semitones).toBe(-11);
    expect(result.songMemory["song-1"].accidentalPref).toBe("flat");
  });

  it("throws user-friendly errors on invalid JSON or missing playlists array", () => {
    expect(() => parsePlaylistsBackupJson("{not json")).toThrow(/JSON válido/i);
    expect(() => parsePlaylistsBackupJson('{"foo":"bar"}')).toThrow(/repertórios ausente/i);
  });
});
