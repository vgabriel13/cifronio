import type { AccidentalPreference, SongSummary } from "@/lib/types";
import type { ScrollSpeedSetting } from "@/lib/storage/localUserStore";

export type SessionRole = "host" | "follower";

export interface SessionProfile {
  clientId: string;
  name: string;
  instrument: string;
}

export interface SessionParticipant extends SessionProfile {
  role: SessionRole;
  isSynced: boolean;
  joinedAt: number;
}

export interface SessionQueueItem {
  id: string;
  song: SongSummary;
  addedBy: string;
  transposeSemitones: number;
  addedAt: number;
}

export interface SessionSuggestion {
  id: string;
  song: SongSummary;
  suggestedBy: {
    clientId: string;
    name: string;
    instrument: string;
  };
  createdAt: number;
}

export interface SessionPlaybackState {
  mode: "chord" | "scroll";
  activeChordIndex: number | null;
  scrollRatio: number;
  isScrolling: boolean;
  scrollSpeed: ScrollSpeedSetting;
  liveBpm: number | null;
  updatedAt: number;
  senderId: string;
}

export interface SessionKeyChange {
  semitones: number;
  accidentalPref: AccidentalPreference;
  changedBy: string;
  songSlug: string | null;
  updatedAt: number;
}

export interface LiveSessionState {
  code: string;
  hostId: string;
  currentSongSlug: string | null;
  currentSongId: string | null;
  currentSongTitle: string | null;
  currentSemitones: number;
  currentAccidentalPref: AccidentalPreference;
  lastKeyChange: SessionKeyChange | null;
  playback: SessionPlaybackState;
  queue: SessionQueueItem[];
  currentQueueIndex: number;
  suggestions: SessionSuggestion[];
  updatedAt: number;
}

export interface SongChangePayload {
  song: SongSummary;
  queueIndex?: number;
  semitones: number;
  accidentalPref: AccidentalPreference;
  changedBy: string;
  updatedAt: number;
}

export interface QueueUpdatePayload {
  queue: SessionQueueItem[];
  currentQueueIndex: number;
  updatedAt: number;
  updatedBy: string;
}

export interface SuggestionAcceptPayload {
  suggestionId: string;
  acceptedBy: string;
  queue: SessionQueueItem[];
  currentQueueIndex: number;
  updatedAt: number;
}

export interface SessionEventMap {
  "state:request": { requesterId: string };
  "state:snapshot": { state: LiveSessionState; targetId?: string };
  "song:change": SongChangePayload;
  "key:change": SessionKeyChange;
  "beat:sync": SessionPlaybackState;
  "queue:update": QueueUpdatePayload;
  "suggestion:new": { suggestion: SessionSuggestion };
  "suggestion:accept": SuggestionAcceptPayload;
}

export type SessionEventName = keyof SessionEventMap;
