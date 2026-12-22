import { describe, expect, it } from "vitest";
import type { SongSummary } from "@/lib/types";
import {
  acceptSuggestion,
  addSongToQueue,
  addSuggestion,
  applyKeyChange,
  applySongChange,
  buildSessionNavQueue,
  createInitialSessionState,
  formatSessionCode,
  generateSessionCode,
  moveQueueItem,
  normalizeSessionCode,
  removeSongFromQueue,
  shouldActAsFallbackSnapshotProvider,
} from "../sessionReducer";

const songA: SongSummary = {
  id: "song-a",
  slug: "musica-a",
  title: "Música A",
  artist: "Artista 1",
  genre: "MPB",
  original_key: "C",
  capo: 0,
  created_at: "2026-01-01T00:00:00Z",
};

const songB: SongSummary = {
  id: "song-b",
  slug: "musica-b",
  title: "Música B",
  artist: "Artista 2",
  genre: "Rock",
  original_key: "G",
  capo: 0,
  created_at: "2026-01-01T00:00:00Z",
};

const songC: SongSummary = {
  id: "song-c",
  slug: "musica-c",
  title: "Música C",
  artist: "Artista 3",
  genre: "Pop",
  original_key: "Dm",
  capo: 2,
  created_at: "2026-01-01T00:00:00Z",
};

describe("sessionReducer", () => {
  it("generates, normalizes and formats session codes cleanly", () => {
    const code = generateSessionCode();
    expect(code).toMatch(/^[A-Z2-9]{6}$/);
    expect(normalizeSessionCode(" ab-c 123 ")).toBe("ABC123");
    expect(formatSessionCode("abc123")).toBe("ABC-123");
  });

  it("adds, removes and reorders queue items while preserving currentQueueIndex", () => {
    let state = createInitialSessionState("ABC123", "host-1", songA);
    state = addSongToQueue(state, songA, "Maestro", 0, 1000);
    state = addSongToQueue(state, songB, "João", 0, 1001);
    state = addSongToQueue(state, songC, "Maria", 0, 1002);

    expect(state.queue).toHaveLength(3);
    expect(state.currentQueueIndex).toBe(0);

    // Move currently playing song (index 0 -> 2)
    state = moveQueueItem(state, 0, 2, 1003);
    expect(state.queue.map((i) => i.song.id)).toEqual(["song-b", "song-c", "song-a"]);
    expect(state.currentQueueIndex).toBe(2);

    // Move item from before current to after current? Here current is 2, move 0 -> 2
    state = moveQueueItem(state, 0, 2, 1004);
    expect(state.queue.map((i) => i.song.id)).toEqual(["song-c", "song-a", "song-b"]);
    expect(state.currentQueueIndex).toBe(1);

    // Remove item before current -> index shifts left
    const firstId = state.queue[0].id;
    state = removeSongFromQueue(state, firstId, 1005);
    expect(state.queue.map((i) => i.song.id)).toEqual(["song-a", "song-b"]);
    expect(state.currentQueueIndex).toBe(0);
  });

  it("applies key changes globally and syncs the queue item transpose", () => {
    let state = createInitialSessionState("ABC123", "host-1", songA);
    state = addSongToQueue(state, songA, "Maestro", 0, 1000);
    state = addSongToQueue(state, songB, "João", 0, 1001);

    state = applyKeyChange(state, {
      semitones: 2,
      accidentalPref: "sharp",
      changedBy: "João (Teclado)",
      songSlug: "musica-a",
      updatedAt: 2000,
    });

    expect(state.currentSemitones).toBe(2);
    expect(state.currentAccidentalPref).toBe("sharp");
    expect(state.lastKeyChange?.changedBy).toBe("João (Teclado)");
    expect(state.queue[0].transposeSemitones).toBe(2);
    expect(state.queue[1].transposeSemitones).toBe(0);
  });

  it("deduplicates recent suggestions and moves accepted suggestion into queue", () => {
    let state = createInitialSessionState("ABC123", "host-1", songA);
    state = addSuggestion(state, {
      id: "sug-1",
      song: songB,
      suggestedBy: { clientId: "c1", name: "Ana", instrument: "Voz" },
      createdAt: 5000,
    });
    // Same song within 10s -> ignored
    state = addSuggestion(state, {
      id: "sug-2",
      song: songB,
      suggestedBy: { clientId: "c2", name: "Bob", instrument: "Baixo" },
      createdAt: 9000,
    });
    expect(state.suggestions).toHaveLength(1);

    const { nextState, acceptedItem } = acceptSuggestion(
      state,
      "sug-1",
      "Maestro",
      12000
    );
    expect(acceptedItem).not.toBeNull();
    expect(nextState.suggestions).toHaveLength(0);
    expect(nextState.queue).toHaveLength(1);
    expect(nextState.queue[0].song.id).toBe("song-b");
  });

  it("resets playback on song change and builds session nav queue", () => {
    let state = createInitialSessionState("XYZ789", "host-1", songA);
    state = addSongToQueue(state, songA, "Maestro", 0, 100);
    state = addSongToQueue(state, songB, "Maestro", 0, 101);
    state = {
      ...state,
      playback: {
        ...state.playback,
        mode: "chord",
        activeChordIndex: 14,
        scrollRatio: 0.65,
        isScrolling: true,
      },
    };

    state = applySongChange(state, {
      song: songB,
      semitones: -1,
      accidentalPref: "flat",
      changedBy: "Maestro",
      updatedAt: 200,
    });

    expect(state.currentSongSlug).toBe("musica-b");
    expect(state.currentQueueIndex).toBe(1);
    expect(state.currentSemitones).toBe(-1);
    expect(state.playback.activeChordIndex).toBeNull();
    expect(state.playback.scrollRatio).toBe(0);
    expect(state.playback.isScrolling).toBe(false);

    const nav = buildSessionNavQueue(state, "musica-b");
    expect(nav).not.toBeNull();
    expect(nav?.mode).toBe("session");
    expect(nav?.label).toBe("Sessão XYZ-789");
    expect(nav?.prev?.slug).toBe("musica-a");
    expect(nav?.next).toBeNull();
  });

  it("elects the oldest follower as fallback snapshot provider only when host is absent", () => {
    const host = {
      clientId: "host-1",
      name: "Maestro",
      instrument: "Violão",
      role: "host" as const,
      isSynced: true,
      joinedAt: 100,
    };
    const f1 = {
      clientId: "f-b",
      name: "Ana",
      instrument: "Voz",
      role: "follower" as const,
      isSynced: true,
      joinedAt: 200,
    };
    const f2 = {
      clientId: "f-a",
      name: "Beto",
      instrument: "Baixo",
      role: "follower" as const,
      isSynced: true,
      joinedAt: 200,
    };
    const f3 = {
      clientId: "f-c",
      name: "Caio",
      instrument: "Cavaquinho",
      role: "follower" as const,
      isSynced: true,
      joinedAt: 300,
    };

    // Host present -> nobody acts as fallback
    expect(shouldActAsFallbackSnapshotProvider([host, f1, f2], "f-a")).toBe(false);
    expect(shouldActAsFallbackSnapshotProvider([host, f1, f2], "host-1")).toBe(false);

    // Host absent -> earliest joinedAt (tie-break by clientId: f-a before f-b)
    expect(shouldActAsFallbackSnapshotProvider([f3, f1, f2], "f-a")).toBe(true);
    expect(shouldActAsFallbackSnapshotProvider([f3, f1, f2], "f-b")).toBe(false);
    expect(shouldActAsFallbackSnapshotProvider([f3, f1, f2], "f-c")).toBe(false);

    // Empty or unknown clientId -> false
    expect(shouldActAsFallbackSnapshotProvider([], "f-a")).toBe(false);
    expect(shouldActAsFallbackSnapshotProvider([f1], "")).toBe(false);
  });
});
