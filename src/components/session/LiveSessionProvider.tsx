"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/navigation";
import type {
  AccidentalPreference,
  PlaylistWithSongs,
  SongSummary,
} from "@/lib/types";
import type { ScrollSpeedSetting } from "@/lib/storage/localUserStore";
import {
  acceptSuggestion as reduceAcceptSuggestion,
  addSongToQueue as reduceAddSongToQueue,
  addSuggestion as reduceAddSuggestion,
  applyKeyChange as reduceApplyKeyChange,
  applySongChange as reduceApplySongChange,
  createInitialSessionState,
  generateSessionCode,
  moveQueueItem as reduceMoveQueueItem,
  normalizeSessionCode,
  removeSongFromQueue as reduceRemoveSongFromQueue,
  shouldActAsFallbackSnapshotProvider,
} from "@/lib/session/sessionReducer";
import {
  createSessionTransport,
  type SessionTransport,
  type SessionTransportMode,
} from "@/lib/session/transport";
import type {
  LiveSessionState,
  SessionKeyChange,
  SessionParticipant,
  SessionPlaybackState,
  SessionProfile,
  SessionQueueItem,
  SessionRole,
  SessionSuggestion,
} from "@/lib/session/types";
import { inferAccidentalPreference } from "@/lib/music/transpose";

const PROFILE_STORAGE_KEY = "cifronio:session:profile:v1";
const ACTIVE_SESSION_KEY = "cifronio:session:active:v1";
const HOST_SNAPSHOT_KEY_PREFIX = "cifronio:session:snapshot:";

function makeClientId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function makeSuggestionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `sug-${crypto.randomUUID()}`;
  }
  return `sug-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function readStoredProfile(): SessionProfile {
  if (typeof window === "undefined") {
    return { clientId: "ssr", name: "Músico", instrument: "" };
  }
  try {
    const raw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SessionProfile>;
      if (parsed.clientId) {
        return {
          clientId: parsed.clientId,
          name: (parsed.name ?? "").trim() || "Músico",
          instrument: (parsed.instrument ?? "").trim(),
        };
      }
    }
  } catch {
    // Ignore storage errors
  }
  const fresh: SessionProfile = {
    clientId: makeClientId(),
    name: "Músico",
    instrument: "",
  };
  try {
    window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(fresh));
  } catch {
    // Ignore storage errors
  }
  return fresh;
}

function writeStoredProfile(profile: SessionProfile): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore
  }
}

function saveActiveSessionMeta(code: string, role: SessionRole): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      ACTIVE_SESSION_KEY,
      JSON.stringify({ code: normalizeSessionCode(code), role })
    );
  } catch {
    // Ignore
  }
}

function clearActiveSessionMeta(code?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(ACTIVE_SESSION_KEY);
    if (code) {
      window.sessionStorage.removeItem(
        `${HOST_SNAPSHOT_KEY_PREFIX}${normalizeSessionCode(code)}`
      );
    }
  } catch {
    // Ignore
  }
}

function readActiveSessionMeta(): { code: string; role: SessionRole } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(ACTIVE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { code?: string; role?: SessionRole };
    if (parsed.code && (parsed.role === "host" || parsed.role === "follower")) {
      return { code: normalizeSessionCode(parsed.code), role: parsed.role };
    }
  } catch {
    // Ignore
  }
  return null;
}

function saveHostSnapshotCache(state: LiveSessionState): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      `${HOST_SNAPSHOT_KEY_PREFIX}${normalizeSessionCode(state.code)}`,
      JSON.stringify(state)
    );
  } catch {
    // Ignore
  }
}

function readHostSnapshotCache(code: string): LiveSessionState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(
      `${HOST_SNAPSHOT_KEY_PREFIX}${normalizeSessionCode(code)}`
    );
    if (!raw) return null;
    return JSON.parse(raw) as LiveSessionState;
  } catch {
    return null;
  }
}

export interface CreateSessionOptions {
  song?: SongSummary | null;
  playlist?: PlaylistWithSongs | null;
  semitones?: number;
  accidentalPref?: AccidentalPreference;
}

export interface LiveSessionContextValue {
  profile: SessionProfile;
  session: LiveSessionState | null;
  role: SessionRole | null;
  participants: SessionParticipant[];
  isConnected: boolean;
  connectionError: string | null;
  isSynced: boolean;
  transportMode: SessionTransportMode;
  dismissedSuggestionIds: Set<string>;
  keyChangeBanner: SessionKeyChange | null;
  sessionModalOpen: boolean;
  queueDrawerOpen: boolean;
  syncTick: number;
  // Profile & UI actions
  updateProfile: (name: string, instrument: string) => void;
  openSessionModal: () => void;
  closeSessionModal: () => void;
  openQueueDrawer: () => void;
  closeQueueDrawer: () => void;
  // Session lifecycle
  createSession: (options?: CreateSessionOptions) => Promise<string>;
  joinSession: (
    code: string,
    profileOverride?: { name?: string; instrument?: string }
  ) => Promise<void>;
  leaveSession: () => Promise<void>;
  // Sync toggle
  setIsSynced: (synced: boolean) => void;
  syncNow: () => void;
  // Song & key synchronization
  changeSong: (
    song: SongSummary,
    opts?: {
      queueIndex?: number;
      semitones?: number;
      accidentalPref?: AccidentalPreference;
    }
  ) => void;
  changeKey: (
    semitones: number,
    accidentalPref: AccidentalPreference,
    songSlug: string | null
  ) => void;
  broadcastPlayback: (partial: {
    mode: "chord" | "scroll";
    activeChordIndex?: number | null;
    scrollRatio?: number;
    isScrolling?: boolean;
    scrollSpeed?: ScrollSpeedSetting;
    liveBpm?: number | null;
    immediate?: boolean;
  }) => void;
  // Collaborative queue (all musicians can edit & reorder)
  addToQueue: (song: SongSummary, transposeSemitones?: number) => void;
  removeFromQueue: (itemId: string) => void;
  reorderQueue: (fromIndex: number, toIndex: number) => void;
  importPlaylistToQueue: (playlist: PlaylistWithSongs) => void;
  playQueueIndex: (index: number) => void;
  playNextInQueue: () => void;
  playPrevInQueue: () => void;
  // Suggestions
  suggestSong: (song: SongSummary) => void;
  acceptSuggestion: (suggestionId: string) => void;
  dismissSuggestion: (suggestionId: string) => void;
}

const LiveSessionContext = createContext<LiveSessionContextValue | null>(null);

export function LiveSessionProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();

  const [profile, setProfile] = useState<SessionProfile>({
    clientId: "ssr",
    name: "Músico",
    instrument: "",
  });
  const [session, setSession] = useState<LiveSessionState | null>(null);
  const [role, setRole] = useState<SessionRole | null>(null);
  const [participants, setParticipants] = useState<SessionParticipant[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [isSynced, setIsSyncedState] = useState(true);
  const [transportMode, setTransportMode] =
    useState<SessionTransportMode>("local");
  const [dismissedSuggestionIds, setDismissedSuggestionIds] = useState<
    Set<string>
  >(() => new Set());
  const [keyChangeBanner, setKeyChangeBanner] =
    useState<SessionKeyChange | null>(null);
  const [sessionModalOpen, setSessionModalOpen] = useState(false);
  const [queueDrawerOpen, setQueueDrawerOpen] = useState(false);
  const [syncTick, setSyncTick] = useState(0);

  const transportRef = useRef<SessionTransport | null>(null);
  const sessionRef = useRef<LiveSessionState | null>(null);
  const roleRef = useRef<SessionRole | null>(null);
  const participantsRef = useRef<SessionParticipant[]>([]);
  const profileRef = useRef<SessionProfile>(profile);
  const isSyncedRef = useRef(true);
  const snapshotReceivedRef = useRef(false);
  const joinedAtRef = useRef<number>(Date.now());
  const keyBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPlaybackSendRef = useRef<number>(0);
  const lastSentScrollRatioRef = useRef<number | null>(null);
  const lastSentIsScrollingRef = useRef<boolean | null>(null);
  const playbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPlaybackRef = useRef<SessionPlaybackState | null>(null);
  const restoringRef = useRef(false);

  sessionRef.current = session;
  roleRef.current = role;
  participantsRef.current = participants;
  profileRef.current = profile;
  isSyncedRef.current = isSynced;

  const displayLabel = useCallback((p: SessionProfile) => {
    return p.instrument ? `${p.name} (${p.instrument})` : p.name;
  }, []);

  const showKeyChangeBanner = useCallback((kc: SessionKeyChange) => {
    setKeyChangeBanner(kc);
    if (keyBannerTimerRef.current) clearTimeout(keyBannerTimerRef.current);
    keyBannerTimerRef.current = setTimeout(() => {
      setKeyChangeBanner(null);
    }, 3500);
  }, []);

  const buildParticipant = useCallback(
    (
      p: SessionProfile,
      r: SessionRole,
      synced: boolean
    ): SessionParticipant => ({
      ...p,
      role: r,
      isSynced: r === "host" ? true : synced,
      joinedAt: joinedAtRef.current,
    }),
    []
  );

  const disconnectTransport = useCallback(async () => {
    if (playbackTimerRef.current) {
      clearTimeout(playbackTimerRef.current);
      playbackTimerRef.current = null;
    }
    const tr = transportRef.current;
    transportRef.current = null;
    if (tr) {
      await tr.disconnect();
    }
    setIsConnected(false);
    setConnectionError(null);
    setParticipants([]);
    lastSentScrollRatioRef.current = null;
    lastSentIsScrollingRef.current = null;
  }, []);

  const connectWithRole = useCallback(
    async (
      code: string,
      targetRole: SessionRole,
      initialState: LiveSessionState | null,
      activeProfile: SessionProfile
    ) => {
      const normalized = normalizeSessionCode(code);
      await disconnectTransport();

      joinedAtRef.current = Date.now();
      snapshotReceivedRef.current = targetRole === "host";
      roleRef.current = targetRole;
      setRole(targetRole);
      setIsSyncedState(true);
      isSyncedRef.current = true;
      setDismissedSuggestionIds(new Set());

      if (initialState) {
        sessionRef.current = initialState;
        setSession(initialState);
        if (targetRole === "host") {
          saveHostSnapshotCache(initialState);
        }
      } else if (targetRole === "follower") {
        const placeholder = createInitialSessionState(normalized, "", null, []);
        sessionRef.current = placeholder;
        setSession(placeholder);
      }

      const transport = createSessionTransport(normalized);
      transportRef.current = transport;
      setTransportMode(transport.mode);

      const selfParticipant = buildParticipant(activeProfile, targetRole, true);

      await transport.connect(selfParticipant, {
        onStatusChange: (connected, error) => {
          setIsConnected(connected);
          setConnectionError(connected ? null : (error ?? null));
        },
        onPresenceChange: (list) => {
          participantsRef.current = list;
          setParticipants(list);
        },
        onEvent: (event, payload) => {
          const current = sessionRef.current;
          const myRole = roleRef.current;
          const myId = profileRef.current.clientId;

          if (event === "state:request") {
            const p = payload as { requesterId: string };
            if (!current || p.requesterId === myId) return;
            const hasUsefulState = Boolean(
              current.currentSongSlug || current.queue.length > 0
            );
            const canRespondAsHost = myRole === "host";
            const canRespondAsFallback =
              hasUsefulState &&
              shouldActAsFallbackSnapshotProvider(participantsRef.current, myId);
            if (canRespondAsHost || canRespondAsFallback) {
              void transport.send("state:snapshot", {
                state: current,
                targetId: p.requesterId,
              });
            }
            return;
          }

          if (event === "state:snapshot") {
            const p = payload as { state: LiveSessionState; targetId?: string };
            if (p.targetId && p.targetId !== myId) return;
            if (myRole === "follower" || !snapshotReceivedRef.current) {
              snapshotReceivedRef.current = true;
              sessionRef.current = p.state;
              setSession(p.state);
            }
            return;
          }

          if (event === "song:change") {
            if (!current) return;
            const p = payload as Parameters<typeof reduceApplySongChange>[1];
            const next = reduceApplySongChange(current, p);
            sessionRef.current = next;
            setSession(next);
            if (myRole === "host") saveHostSnapshotCache(next);
            return;
          }

          if (event === "key:change") {
            if (!current) return;
            const p = payload as SessionKeyChange;
            const next = reduceApplyKeyChange(current, p);
            sessionRef.current = next;
            setSession(next);
            showKeyChangeBanner(p);
            if (myRole === "host") saveHostSnapshotCache(next);
            return;
          }

          if (event === "beat:sync") {
            if (!current) return;
            const p = payload as SessionPlaybackState;
            if (p.senderId === myId) return;
            const next: LiveSessionState = {
              ...current,
              playback: p,
              updatedAt: Math.max(current.updatedAt, p.updatedAt),
            };
            sessionRef.current = next;
            setSession(next);
            return;
          }

          if (event === "queue:update") {
            if (!current) return;
            const p = payload as {
              queue: SessionQueueItem[];
              currentQueueIndex: number;
              updatedAt: number;
            };
            const next: LiveSessionState = {
              ...current,
              queue: p.queue,
              currentQueueIndex: p.currentQueueIndex,
              updatedAt: p.updatedAt,
            };
            sessionRef.current = next;
            setSession(next);
            if (myRole === "host") saveHostSnapshotCache(next);
            return;
          }

          if (event === "suggestion:new") {
            if (!current) return;
            const p = payload as { suggestion: SessionSuggestion };
            const next = reduceAddSuggestion(current, p.suggestion);
            sessionRef.current = next;
            setSession(next);
            if (myRole === "host") saveHostSnapshotCache(next);
            return;
          }

          if (event === "suggestion:accept") {
            if (!current) return;
            const p = payload as {
              suggestionId: string;
              queue: SessionQueueItem[];
              currentQueueIndex: number;
              updatedAt: number;
            };
            const next: LiveSessionState = {
              ...current,
              queue: p.queue,
              currentQueueIndex: p.currentQueueIndex,
              suggestions: current.suggestions.filter(
                (s) => s.id !== p.suggestionId
              ),
              updatedAt: p.updatedAt,
            };
            sessionRef.current = next;
            setSession(next);
            if (myRole === "host") saveHostSnapshotCache(next);
            return;
          }
        },
      });

      saveActiveSessionMeta(normalized, targetRole);

      if (targetRole === "follower") {
        void transport.send("state:request", {
          requesterId: activeProfile.clientId,
        });
        // Single retry after 1.2s in case the host finished subscribing slightly later
        setTimeout(() => {
          if (
            !snapshotReceivedRef.current &&
            transportRef.current === transport &&
            roleRef.current === "follower"
          ) {
            void transport.send("state:request", {
              requesterId: activeProfile.clientId,
            });
          }
        }, 1200);
      }
    },
    [buildParticipant, disconnectTransport, showKeyChangeBanner]
  );

  // Hydrate profile and auto-restore active session on page reload
  useEffect(() => {
    const stored = readStoredProfile();
    profileRef.current = stored;
    setProfile(stored);

    if (restoringRef.current) return;
    restoringRef.current = true;

    const meta = readActiveSessionMeta();
    if (meta) {
      const cached =
        meta.role === "host" ? readHostSnapshotCache(meta.code) : null;
      void connectWithRole(meta.code, meta.role, cached, stored);
    }

    return () => {
      if (keyBannerTimerRef.current) clearTimeout(keyBannerTimerRef.current);
      if (playbackTimerRef.current) clearTimeout(playbackTimerRef.current);
    };
  }, [connectWithRole]);

  // Prefetch the next song in the session queue for near-instant transitions
  useEffect(() => {
    if (!session || session.queue.length === 0) return;
    const nextIdx =
      session.currentQueueIndex >= 0
        ? session.currentQueueIndex + 1
        : 0;
    const nextItem = session.queue[nextIdx];
    if (nextItem && nextItem.song.slug !== session.currentSongSlug) {
      try {
        router.prefetch(`/cifra/${nextItem.song.slug}`);
      } catch {
        // Ignore prefetch issues
      }
    }
  }, [session?.queue, session?.currentQueueIndex, session?.currentSongSlug, router]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateProfile = useCallback(
    (name: string, instrument: string) => {
      const cleanName = name.trim() || "Músico";
      const cleanInst = instrument.trim();
      const next: SessionProfile = {
        ...profileRef.current,
        name: cleanName,
        instrument: cleanInst,
      };
      profileRef.current = next;
      setProfile(next);
      writeStoredProfile(next);

      if (transportRef.current && roleRef.current) {
        void transportRef.current.updatePresence(
          buildParticipant(next, roleRef.current, isSyncedRef.current)
        );
      }
    },
    [buildParticipant]
  );

  const createSession = useCallback(
    async (options?: CreateSessionOptions): Promise<string> => {
      const activeProfile = profileRef.current;
      const code = generateSessionCode();
      const now = Date.now();

      const initialQueue: SessionQueueItem[] = [];
      if (options?.playlist) {
        options.playlist.songs.forEach((item, idx) => {
          initialQueue.push({
            id: `q-${now}-${idx}`,
            song: item.song,
            addedBy: displayLabel(activeProfile),
            transposeSemitones: item.transpose_semitones,
            addedAt: now + idx,
          });
        });
      } else if (options?.song) {
        initialQueue.push({
          id: `q-${now}-0`,
          song: options.song,
          addedBy: displayLabel(activeProfile),
          transposeSemitones: options.semitones ?? 0,
          addedAt: now,
        });
      }

      const initialSong =
        options?.song ??
        (initialQueue.length > 0 ? initialQueue[0].song : null);

      const initialState = createInitialSessionState(
        code,
        activeProfile.clientId,
        initialSong,
        initialQueue,
        options?.semitones ?? 0,
        options?.accidentalPref
      );

      await connectWithRole(code, "host", initialState, activeProfile);
      return code;
    },
    [connectWithRole, displayLabel]
  );

  const joinSession = useCallback(
    async (
      rawCode: string,
      profileOverride?: { name?: string; instrument?: string }
    ): Promise<void> => {
      const code = normalizeSessionCode(rawCode);
      if (code.length < 4) return;

      let activeProfile = profileRef.current;
      if (profileOverride) {
        activeProfile = {
          ...activeProfile,
          name: profileOverride.name?.trim() || activeProfile.name || "Músico",
          instrument:
            profileOverride.instrument !== undefined
              ? profileOverride.instrument.trim()
              : activeProfile.instrument,
        };
        profileRef.current = activeProfile;
        setProfile(activeProfile);
        writeStoredProfile(activeProfile);
      }

      await connectWithRole(code, "follower", null, activeProfile);
    },
    [connectWithRole]
  );

  const leaveSession = useCallback(async () => {
    const code = sessionRef.current?.code;
    await disconnectTransport();
    clearActiveSessionMeta(code);
    sessionRef.current = null;
    roleRef.current = null;
    setSession(null);
    setRole(null);
    setIsSyncedState(true);
    setQueueDrawerOpen(false);
    setSessionModalOpen(false);
    setDismissedSuggestionIds(new Set());
  }, [disconnectTransport]);

  const setIsSynced = useCallback(
    (synced: boolean) => {
      isSyncedRef.current = synced;
      setIsSyncedState(synced);
      if (transportRef.current && roleRef.current) {
        void transportRef.current.updatePresence(
          buildParticipant(profileRef.current, roleRef.current, synced)
        );
      }
      if (synced) {
        setSyncTick((t) => t + 1);
      }
    },
    [buildParticipant]
  );

  const syncNow = useCallback(() => {
    setIsSynced(true);
    const current = sessionRef.current;
    if (current?.currentSongSlug && typeof window !== "undefined") {
      const targetPath = `/cifra/${current.currentSongSlug}`;
      if (window.location.pathname !== targetPath) {
        router.push(targetPath);
      }
    }
  }, [router, setIsSynced]);

  const changeSong = useCallback(
    (
      song: SongSummary,
      opts?: {
        queueIndex?: number;
        semitones?: number;
        accidentalPref?: AccidentalPreference;
      }
    ) => {
      const current = sessionRef.current;
      if (!current) return;

      const queueIdx =
        opts?.queueIndex !== undefined
          ? opts.queueIndex
          : current.queue.findIndex(
              (item) => item.song.id === song.id || item.song.slug === song.slug
            );
      const queueSemi =
        queueIdx >= 0 && queueIdx < current.queue.length
          ? current.queue[queueIdx].transposeSemitones
          : 0;

      const payload = {
        song,
        queueIndex: queueIdx >= 0 ? queueIdx : undefined,
        semitones: opts?.semitones ?? queueSemi,
        accidentalPref:
          opts?.accidentalPref ?? inferAccidentalPreference(song.original_key),
        changedBy: displayLabel(profileRef.current),
        updatedAt: Date.now(),
      };

      const next = reduceApplySongChange(current, payload);
      sessionRef.current = next;
      setSession(next);
      if (roleRef.current === "host") saveHostSnapshotCache(next);
      void transportRef.current?.send("song:change", payload);
    },
    [displayLabel]
  );

  const changeKey = useCallback(
    (
      semitones: number,
      accidentalPref: AccidentalPreference,
      songSlug: string | null
    ) => {
      const current = sessionRef.current;
      if (!current) return;

      const keyChange: SessionKeyChange = {
        semitones,
        accidentalPref,
        changedBy: displayLabel(profileRef.current),
        songSlug: songSlug ?? current.currentSongSlug,
        updatedAt: Date.now(),
      };

      const next = reduceApplyKeyChange(current, keyChange);
      sessionRef.current = next;
      setSession(next);
      showKeyChangeBanner(keyChange);
      if (roleRef.current === "host") saveHostSnapshotCache(next);
      void transportRef.current?.send("key:change", keyChange);
    },
    [displayLabel, showKeyChangeBanner]
  );

  const broadcastPlayback = useCallback(
    (partial: {
      mode: "chord" | "scroll";
      activeChordIndex?: number | null;
      scrollRatio?: number;
      isScrolling?: boolean;
      scrollSpeed?: ScrollSpeedSetting;
      liveBpm?: number | null;
      immediate?: boolean;
    }) => {
      const current = sessionRef.current;
      if (!current || roleRef.current !== "host") return;

      const nextPlayback: SessionPlaybackState = {
        mode: partial.mode,
        activeChordIndex:
          partial.activeChordIndex !== undefined
            ? partial.activeChordIndex
            : current.playback.activeChordIndex,
        scrollRatio:
          partial.scrollRatio !== undefined
            ? Math.max(0, Math.min(1, partial.scrollRatio))
            : current.playback.scrollRatio,
        isScrolling:
          partial.isScrolling !== undefined
            ? partial.isScrolling
            : current.playback.isScrolling,
        scrollSpeed: partial.scrollSpeed ?? current.playback.scrollSpeed,
        liveBpm:
          partial.liveBpm !== undefined
            ? partial.liveBpm
            : current.playback.liveBpm,
        updatedAt: Date.now(),
        senderId: profileRef.current.clientId,
      };

      const nextState: LiveSessionState = {
        ...current,
        playback: nextPlayback,
        updatedAt: nextPlayback.updatedAt,
      };
      sessionRef.current = nextState;

      // Skip redundant micro-scroll broadcasts to save Realtime fan-out quota
      if (
        !partial.immediate &&
        nextPlayback.mode === "scroll" &&
        lastSentScrollRatioRef.current !== null &&
        Math.abs(nextPlayback.scrollRatio - lastSentScrollRatioRef.current) < 0.005 &&
        lastSentIsScrollingRef.current === nextPlayback.isScrolling
      ) {
        return;
      }

      const now = Date.now();
      const elapsed = now - lastPlaybackSendRef.current;
      const THROTTLE_MS = 600;

      const sendNow = (payload: SessionPlaybackState) => {
        lastPlaybackSendRef.current = Date.now();
        lastSentScrollRatioRef.current = payload.scrollRatio;
        lastSentIsScrollingRef.current = payload.isScrolling;
        void transportRef.current?.send("beat:sync", payload);
      };

      if (partial.immediate || elapsed >= THROTTLE_MS) {
        if (playbackTimerRef.current) {
          clearTimeout(playbackTimerRef.current);
          playbackTimerRef.current = null;
        }
        pendingPlaybackRef.current = null;
        sendNow(nextPlayback);
      } else {
        pendingPlaybackRef.current = nextPlayback;
        if (!playbackTimerRef.current) {
          playbackTimerRef.current = setTimeout(() => {
            playbackTimerRef.current = null;
            if (pendingPlaybackRef.current) {
              const payload = pendingPlaybackRef.current;
              pendingPlaybackRef.current = null;
              sendNow(payload);
            }
          }, THROTTLE_MS - elapsed);
        }
      }
    },
    []
  );

  const commitQueueUpdate = useCallback(
    (next: LiveSessionState) => {
      sessionRef.current = next;
      setSession(next);
      if (roleRef.current === "host") saveHostSnapshotCache(next);
      void transportRef.current?.send("queue:update", {
        queue: next.queue,
        currentQueueIndex: next.currentQueueIndex,
        updatedAt: next.updatedAt,
        updatedBy: displayLabel(profileRef.current),
      });
    },
    [displayLabel]
  );

  const addToQueue = useCallback(
    (song: SongSummary, transposeSemitones = 0) => {
      const current = sessionRef.current;
      if (!current) return;
      const next = reduceAddSongToQueue(
        current,
        song,
        displayLabel(profileRef.current),
        transposeSemitones
      );
      commitQueueUpdate(next);
    },
    [commitQueueUpdate, displayLabel]
  );

  const removeFromQueue = useCallback(
    (itemId: string) => {
      const current = sessionRef.current;
      if (!current) return;
      const next = reduceRemoveSongFromQueue(current, itemId);
      commitQueueUpdate(next);
    },
    [commitQueueUpdate]
  );

  const reorderQueue = useCallback(
    (fromIndex: number, toIndex: number) => {
      const current = sessionRef.current;
      if (!current) return;
      const next = reduceMoveQueueItem(current, fromIndex, toIndex);
      if (next !== current) {
        commitQueueUpdate(next);
      }
    },
    [commitQueueUpdate]
  );

  const importPlaylistToQueue = useCallback(
    (playlist: PlaylistWithSongs) => {
      const current = sessionRef.current;
      if (!current || playlist.songs.length === 0) return;

      let next = current;
      const addedBy = displayLabel(profileRef.current);
      playlist.songs.forEach((item) => {
        next = reduceAddSongToQueue(
          next,
          item.song,
          addedBy,
          item.transpose_semitones
        );
      });
      commitQueueUpdate(next);
    },
    [commitQueueUpdate, displayLabel]
  );

  const playQueueIndex = useCallback(
    (index: number) => {
      const current = sessionRef.current;
      if (!current || index < 0 || index >= current.queue.length) return;
      const item = current.queue[index];

      if (roleRef.current === "host" || isSyncedRef.current) {
        changeSong(item.song, {
          queueIndex: index,
          semitones: item.transposeSemitones,
          accidentalPref: inferAccidentalPreference(item.song.original_key),
        });
      }
      router.push(`/cifra/${item.song.slug}`);
    },
    [changeSong, router]
  );

  const playNextInQueue = useCallback(() => {
    const current = sessionRef.current;
    if (!current || current.queue.length === 0) return;
    const nextIdx =
      current.currentQueueIndex >= 0 ? current.currentQueueIndex + 1 : 0;
    if (nextIdx < current.queue.length) {
      playQueueIndex(nextIdx);
    }
  }, [playQueueIndex]);

  const playPrevInQueue = useCallback(() => {
    const current = sessionRef.current;
    if (!current || current.queue.length === 0) return;
    const prevIdx = current.currentQueueIndex - 1;
    if (prevIdx >= 0) {
      playQueueIndex(prevIdx);
    }
  }, [playQueueIndex]);

  const suggestSong = useCallback((song: SongSummary) => {
    const current = sessionRef.current;
    if (!current) return;
    const suggestion: SessionSuggestion = {
      id: makeSuggestionId(),
      song,
      suggestedBy: {
        clientId: profileRef.current.clientId,
        name: profileRef.current.name,
        instrument: profileRef.current.instrument,
      },
      createdAt: Date.now(),
    };
    const next = reduceAddSuggestion(current, suggestion);
    sessionRef.current = next;
    setSession(next);
    if (roleRef.current === "host") saveHostSnapshotCache(next);
    void transportRef.current?.send("suggestion:new", { suggestion });
  }, []);

  const acceptSuggestion = useCallback(
    (suggestionId: string) => {
      const current = sessionRef.current;
      if (!current) return;
      const acceptedBy = displayLabel(profileRef.current);
      const { nextState, acceptedItem } = reduceAcceptSuggestion(
        current,
        suggestionId,
        acceptedBy
      );
      if (!acceptedItem) return;

      sessionRef.current = nextState;
      setSession(nextState);
      if (roleRef.current === "host") saveHostSnapshotCache(nextState);
      void transportRef.current?.send("suggestion:accept", {
        suggestionId,
        acceptedBy,
        queue: nextState.queue,
        currentQueueIndex: nextState.currentQueueIndex,
        updatedAt: nextState.updatedAt,
      });
    },
    [displayLabel]
  );

  const dismissSuggestion = useCallback((suggestionId: string) => {
    setDismissedSuggestionIds((prev) => {
      const next = new Set(prev);
      next.add(suggestionId);
      return next;
    });
  }, []);

  const value = useMemo<LiveSessionContextValue>(
    () => ({
      profile,
      session,
      role,
      participants,
      isConnected,
      connectionError,
      isSynced,
      transportMode,
      dismissedSuggestionIds,
      keyChangeBanner,
      sessionModalOpen,
      queueDrawerOpen,
      syncTick,
      updateProfile,
      openSessionModal: () => setSessionModalOpen(true),
      closeSessionModal: () => setSessionModalOpen(false),
      openQueueDrawer: () => setQueueDrawerOpen(true),
      closeQueueDrawer: () => setQueueDrawerOpen(false),
      createSession,
      joinSession,
      leaveSession,
      setIsSynced,
      syncNow,
      changeSong,
      changeKey,
      broadcastPlayback,
      addToQueue,
      removeFromQueue,
      reorderQueue,
      importPlaylistToQueue,
      playQueueIndex,
      playNextInQueue,
      playPrevInQueue,
      suggestSong,
      acceptSuggestion,
      dismissSuggestion,
    }),
    [
      profile,
      session,
      role,
      participants,
      isConnected,
      connectionError,
      isSynced,
      transportMode,
      dismissedSuggestionIds,
      keyChangeBanner,
      sessionModalOpen,
      queueDrawerOpen,
      syncTick,
      updateProfile,
      createSession,
      joinSession,
      leaveSession,
      setIsSynced,
      syncNow,
      changeSong,
      changeKey,
      broadcastPlayback,
      addToQueue,
      removeFromQueue,
      reorderQueue,
      importPlaylistToQueue,
      playQueueIndex,
      playNextInQueue,
      playPrevInQueue,
      suggestSong,
      acceptSuggestion,
      dismissSuggestion,
    ]
  );

  return (
    <LiveSessionContext.Provider value={value}>
      {children}
    </LiveSessionContext.Provider>
  );
}

export function useLiveSession(): LiveSessionContextValue {
  const ctx = useContext(LiveSessionContext);
  if (!ctx) {
    throw new Error("useLiveSession must be used inside LiveSessionProvider");
  }
  return ctx;
}
