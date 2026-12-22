import type { AccidentalPreference, SongNavQueue, SongSummary } from "@/lib/types";
import { inferAccidentalPreference } from "@/lib/music/transpose";
import type {
  LiveSessionState,
  SessionKeyChange,
  SessionParticipant,
  SessionPlaybackState,
  SessionQueueItem,
  SessionSuggestion,
  SongChangePayload,
} from "./types";

const SESSION_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_SUGGESTIONS = 20;
const SUGGESTION_DEDUP_MS = 10_000;

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

export function generateSessionCode(): string {
  let code = "";
  const hasCrypto =
    typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function";

  if (hasCrypto) {
    const bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    for (let i = 0; i < 6; i++) {
      code += SESSION_CODE_CHARS[bytes[i] % SESSION_CODE_CHARS.length];
    }
    return code;
  }

  for (let i = 0; i < 6; i++) {
    code +=
      SESSION_CODE_CHARS[Math.floor(Math.random() * SESSION_CODE_CHARS.length)];
  }
  return code;
}

export function normalizeSessionCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
}

export function formatSessionCode(code: string): string {
  const clean = normalizeSessionCode(code);
  if (clean.length <= 3) return clean;
  return `${clean.slice(0, 3)}-${clean.slice(3, 6)}`;
}

export function createIdlePlayback(senderId: string, now = Date.now()): SessionPlaybackState {
  return {
    mode: "scroll",
    activeChordIndex: null,
    scrollRatio: 0,
    isScrolling: false,
    scrollSpeed: "dynamic",
    liveBpm: null,
    updatedAt: now,
    senderId,
  };
}

export function createInitialSessionState(
  code: string,
  hostId: string,
  initialSong?: SongSummary | null,
  initialQueue: SessionQueueItem[] = [],
  initialSemitones = 0,
  initialAccidentalPref?: AccidentalPreference
): LiveSessionState {
  const now = Date.now();
  const normalizedCode = normalizeSessionCode(code);

  let currentQueueIndex = -1;
  if (initialSong && initialQueue.length > 0) {
    currentQueueIndex = initialQueue.findIndex(
      (item) => item.song.id === initialSong.id || item.song.slug === initialSong.slug
    );
  }

  const accPref =
    initialAccidentalPref ??
    (initialSong ? inferAccidentalPreference(initialSong.original_key) : "sharp");

  return {
    code: normalizedCode,
    hostId,
    currentSongSlug: initialSong?.slug ?? null,
    currentSongId: initialSong?.id ?? null,
    currentSongTitle: initialSong?.title ?? null,
    currentSemitones: initialSemitones,
    currentAccidentalPref: accPref,
    lastKeyChange: null,
    playback: createIdlePlayback(hostId, now),
    queue: initialQueue,
    currentQueueIndex,
    suggestions: [],
    updatedAt: now,
  };
}

export function addSongToQueue(
  state: LiveSessionState,
  song: SongSummary,
  addedBy: string,
  transposeSemitones = 0,
  now = Date.now()
): LiveSessionState {
  const newItem: SessionQueueItem = {
    id: makeId("q"),
    song,
    addedBy,
    transposeSemitones,
    addedAt: now,
  };

  const nextQueue = [...state.queue, newItem];
  let nextIndex = state.currentQueueIndex;

  if (nextIndex === -1 && state.currentSongId) {
    if (state.currentSongId === song.id || state.currentSongSlug === song.slug) {
      nextIndex = nextQueue.length - 1;
    }
  }

  return {
    ...state,
    queue: nextQueue,
    currentQueueIndex: nextIndex,
    updatedAt: now,
  };
}

export function removeSongFromQueue(
  state: LiveSessionState,
  itemId: string,
  now = Date.now()
): LiveSessionState {
  const idx = state.queue.findIndex((item) => item.id === itemId);
  if (idx === -1) return state;

  const nextQueue = state.queue.filter((item) => item.id !== itemId);
  let nextIndex = state.currentQueueIndex;

  if (nextQueue.length === 0) {
    nextIndex = -1;
  } else if (idx < state.currentQueueIndex) {
    nextIndex = state.currentQueueIndex - 1;
  } else if (idx === state.currentQueueIndex) {
    nextIndex = Math.min(idx, nextQueue.length - 1);
  }

  return {
    ...state,
    queue: nextQueue,
    currentQueueIndex: nextIndex,
    updatedAt: now,
  };
}

export function moveQueueItem(
  state: LiveSessionState,
  fromIndex: number,
  toIndex: number,
  now = Date.now()
): LiveSessionState {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= state.queue.length ||
    toIndex >= state.queue.length
  ) {
    return state;
  }

  const nextQueue = [...state.queue];
  const [moved] = nextQueue.splice(fromIndex, 1);
  nextQueue.splice(toIndex, 0, moved);

  let nextIndex = state.currentQueueIndex;
  if (state.currentQueueIndex === fromIndex) {
    nextIndex = toIndex;
  } else if (
    fromIndex < state.currentQueueIndex &&
    toIndex >= state.currentQueueIndex
  ) {
    nextIndex = state.currentQueueIndex - 1;
  } else if (
    fromIndex > state.currentQueueIndex &&
    toIndex <= state.currentQueueIndex
  ) {
    nextIndex = state.currentQueueIndex + 1;
  }

  return {
    ...state,
    queue: nextQueue,
    currentQueueIndex: nextIndex,
    updatedAt: now,
  };
}

export function applySongChange(
  state: LiveSessionState,
  payload: SongChangePayload
): LiveSessionState {
  let nextQueueIndex = state.currentQueueIndex;
  if (
    typeof payload.queueIndex === "number" &&
    payload.queueIndex >= 0 &&
    payload.queueIndex < state.queue.length
  ) {
    nextQueueIndex = payload.queueIndex;
  } else {
    const foundIdx = state.queue.findIndex(
      (item) =>
        item.song.id === payload.song.id || item.song.slug === payload.song.slug
    );
    if (foundIdx !== -1) {
      nextQueueIndex = foundIdx;
    }
  }

  return {
    ...state,
    currentSongSlug: payload.song.slug,
    currentSongId: payload.song.id,
    currentSongTitle: payload.song.title,
    currentSemitones: payload.semitones,
    currentAccidentalPref: payload.accidentalPref,
    currentQueueIndex: nextQueueIndex,
    playback: createIdlePlayback(state.hostId, payload.updatedAt),
    updatedAt: payload.updatedAt,
  };
}

export function applyKeyChange(
  state: LiveSessionState,
  keyChange: SessionKeyChange
): LiveSessionState {
  const targetSlug = keyChange.songSlug ?? state.currentSongSlug;
  const isCurrentSong =
    !targetSlug || !state.currentSongSlug || targetSlug === state.currentSongSlug;

  const nextQueue = state.queue.map((item, idx) => {
    const matchesCurrentIdx =
      state.currentQueueIndex >= 0 && idx === state.currentQueueIndex;
    const matchesSlug = Boolean(targetSlug && item.song.slug === targetSlug);
    if (matchesCurrentIdx || matchesSlug) {
      return {
        ...item,
        transposeSemitones: keyChange.semitones,
      };
    }
    return item;
  });

  return {
    ...state,
    currentSemitones: isCurrentSong ? keyChange.semitones : state.currentSemitones,
    currentAccidentalPref: isCurrentSong
      ? keyChange.accidentalPref
      : state.currentAccidentalPref,
    lastKeyChange: keyChange,
    queue: nextQueue,
    updatedAt: keyChange.updatedAt,
  };
}

export function addSuggestion(
  state: LiveSessionState,
  suggestion: SessionSuggestion
): LiveSessionState {
  const isDuplicate = state.suggestions.some(
    (existing) =>
      existing.id === suggestion.id ||
      (existing.song.id === suggestion.song.id &&
        Math.abs(suggestion.createdAt - existing.createdAt) < SUGGESTION_DEDUP_MS)
  );
  if (isDuplicate) return state;

  const nextSuggestions = [suggestion, ...state.suggestions].slice(
    0,
    MAX_SUGGESTIONS
  );

  return {
    ...state,
    suggestions: nextSuggestions,
    updatedAt: Math.max(state.updatedAt, suggestion.createdAt),
  };
}

export function acceptSuggestion(
  state: LiveSessionState,
  suggestionId: string,
  acceptedBy: string,
  now = Date.now()
): { nextState: LiveSessionState; acceptedItem: SessionQueueItem | null } {
  const target = state.suggestions.find((s) => s.id === suggestionId);
  if (!target) {
    return { nextState: state, acceptedItem: null };
  }

  const remainingSuggestions = state.suggestions.filter(
    (s) => s.id !== suggestionId
  );
  const newItem: SessionQueueItem = {
    id: makeId("q"),
    song: target.song,
    addedBy: `${target.suggestedBy.name} (aceita por ${acceptedBy})`,
    transposeSemitones: 0,
    addedAt: now,
  };

  const nextQueue = [...state.queue, newItem];
  let nextIndex = state.currentQueueIndex;
  if (nextIndex === -1 && state.currentSongId === target.song.id) {
    nextIndex = nextQueue.length - 1;
  }

  return {
    nextState: {
      ...state,
      queue: nextQueue,
      currentQueueIndex: nextIndex,
      suggestions: remainingSuggestions,
      updatedAt: now,
    },
    acceptedItem: newItem,
  };
}

export function buildSessionNavQueue(
  state: LiveSessionState | null,
  currentSongSlug: string
): SongNavQueue | null {
  if (!state || state.queue.length === 0) return null;

  let currentIndex = state.currentQueueIndex;
  if (
    currentIndex < 0 ||
    currentIndex >= state.queue.length ||
    state.queue[currentIndex].song.slug !== currentSongSlug
  ) {
    currentIndex = state.queue.findIndex(
      (item) => item.song.slug === currentSongSlug
    );
  }

  const prevItem = currentIndex > 0 ? state.queue[currentIndex - 1] : null;
  const nextItem =
    currentIndex >= 0 && currentIndex < state.queue.length - 1
      ? state.queue[currentIndex + 1]
      : currentIndex === -1 && state.queue.length > 0
        ? state.queue[0]
        : null;

  return {
    mode: "session",
    label: `Sessão ${formatSessionCode(state.code)}`,
    currentIndex: Math.max(0, currentIndex),
    total: state.queue.length,
    prev: prevItem
      ? {
          slug: prevItem.song.slug,
          title: prevItem.song.title,
          artist: prevItem.song.artist,
          original_key: prevItem.song.original_key,
          href: `/cifra/${prevItem.song.slug}`,
        }
      : null,
    next: nextItem
      ? {
          slug: nextItem.song.slug,
          title: nextItem.song.title,
          artist: nextItem.song.artist,
          original_key: nextItem.song.original_key,
          href: `/cifra/${nextItem.song.slug}`,
        }
      : null,
  };
}

/**
 * Determines whether a follower should answer `state:request` with the current
 * session snapshot when no host is currently present in the room.
 * Picks the earliest-joined participant (tie-breaking lexicographically by clientId).
 */
export function shouldActAsFallbackSnapshotProvider(
  participants: SessionParticipant[],
  myClientId: string
): boolean {
  if (!myClientId || participants.length === 0) return false;
  if (participants.some((p) => p.role === "host")) return false;

  const sorted = [...participants].sort((a, b) => {
    if (a.joinedAt !== b.joinedAt) return a.joinedAt - b.joinedAt;
    return a.clientId.localeCompare(b.clientId);
  });
  return sorted[0]?.clientId === myClientId;
}
