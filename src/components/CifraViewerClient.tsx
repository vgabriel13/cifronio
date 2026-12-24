"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Minus,
  Plus,
  RotateCcw,
  Play,
  Pause,
  Sun,
  Moon,
  ListPlus,
  Save,
  Check,
  Mic,
  MicOff,
  Loader2,
  AlertCircle,
  CheckCircle2,
  WrapText,
  Sparkles,
  User,
  Tag,
  ListMusic,
  Music2,
  SlidersHorizontal,
  Activity,
  Radio,
  Pencil,
} from "lucide-react";
import type {
  AccidentalPreference,
  PlaylistWithSongs,
  Song,
  SongNavMode,
  SongNavQueue,
  SongSummary,
} from "@/lib/types";
import { ChordSheetRenderer } from "@/components/ChordSheetRenderer";
import { AddToPlaylistSheet } from "@/components/AddToPlaylistSheet";
import { EditSongModal } from "@/components/EditSongModal";
import { SessionStatusBar } from "@/components/session/SessionStatusBar";
import { useLiveSession } from "@/components/session/LiveSessionProvider";
import { buildSessionNavQueue } from "@/lib/session/sessionReducer";
import { useTheme } from "@/components/ThemeProvider";
import { useChordAudioSync } from "@/hooks/useChordAudioSync";
import { useDynamicBeatScroll } from "@/hooks/useDynamicBeatScroll";
import { useViewportProfile } from "@/hooks/useViewportProfile";
import { useWakeLock } from "@/hooks/useWakeLock";
import { useVsPlayer } from "@/hooks/useVsPlayer";
import { VsPlayerBar } from "@/components/vs/VsPlayerBar";
import { VsCustomizerDrawer } from "@/components/vs/VsCustomizerDrawer";
import type { FollowerSensitivity } from "@/lib/audio/chordFollower";
import {
  ALL_SCROLL_SPEEDS,
  formatScrollSpeedLabel,
  stepScrollSpeed,
} from "@/lib/scroll/adaptiveScroll";
import {
  getGlobalViewerPrefs,
  getLocalPlaylistById,
  getSongMemory,
  saveGlobalViewerPrefs,
  saveSongMemory,
  subscribeLocalStore,
  updateLocalPlaylistSongTranspose,
  type ScrollSpeedSetting,
} from "@/lib/storage/localUserStore";
import {
  parseSongHarmonicField,
  type SuggestedSong,
} from "@/lib/music/harmonicField";
import {
  formatSemitoneDelta,
  inferAccidentalPreference,
  transposeChord,
  transposeKey,
} from "@/lib/music/transpose";

interface PlaylistContextState {
  playlist: PlaylistWithSongs;
  currentIndex: number;
  savedSemitones: number;
}

interface CifraViewerClientProps {
  song: Song;
  playlistIdParam?: string | null;
  playlistContext?: PlaylistContextState | null;
  suggestions?: SuggestedSong[];
  navQueues?: Partial<Record<SongNavMode, SongNavQueue>>;
  initialNavMode?: SongNavMode | null;
}

const SENSITIVITY_LABELS: Record<FollowerSensitivity, string> = {
  low: "Baixa",
  medium: "Média",
  high: "Alta",
};

const EXECUTION_PROFILE_LABELS = {
  strum: "Batida",
  fingerstyle: "Dedilhado",
  noisy: "Ruidoso",
} as const;

function buildPlaylistNavQueue(
  playlist: PlaylistWithSongs,
  currentIndex: number
): SongNavQueue {
  const prevItem = currentIndex > 0 ? playlist.songs[currentIndex - 1] : null;
  const nextItem =
    currentIndex >= 0 && currentIndex < playlist.songs.length - 1
      ? playlist.songs[currentIndex + 1]
      : null;
  const encodedId = encodeURIComponent(playlist.id);

  return {
    mode: "playlist",
    label: playlist.name,
    currentIndex,
    total: playlist.songs.length,
    prev: prevItem
      ? {
          slug: prevItem.song.slug,
          title: prevItem.song.title,
          artist: prevItem.song.artist,
          original_key: prevItem.song.original_key,
          href: `/cifra/${prevItem.song.slug}?playlist=${encodedId}`,
        }
      : null,
    next: nextItem
      ? {
          slug: nextItem.song.slug,
          title: nextItem.song.title,
          artist: nextItem.song.artist,
          original_key: nextItem.song.original_key,
          href: `/cifra/${nextItem.song.slug}?playlist=${encodedId}`,
        }
      : null,
  };
}

export function CifraViewerClient({
  song: initialSong,
  playlistIdParam = null,
  playlistContext: serverPlaylistContext = null,
  suggestions = [],
  navQueues: serverNavQueues = {},
  initialNavMode = null,
}: CifraViewerClientProps) {
  const router = useRouter();
  const { theme, toggleTheme } = useTheme();
  const viewport = useViewportProfile();
  const live = useLiveSession();

  const [song, setSong] = useState<Song>(initialSong);
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);

  useWakeLock(true);

  useEffect(() => {
    setSong(initialSong);
  }, [initialSong]);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/session")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data && data.authenticated) {
          setIsAdminAuthenticated(true);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const songSummary = useMemo<SongSummary>(
    () => ({
      id: song.id,
      slug: song.slug,
      title: song.title,
      artist: song.artist,
      genre: song.genre,
      original_key: song.original_key,
      capo: song.capo,
      created_at: song.created_at,
    }),
    [
      song.id,
      song.slug,
      song.title,
      song.artist,
      song.genre,
      song.original_key,
      song.capo,
      song.created_at,
    ]
  );

  // Resolve local device playlist context if opened from a local repertório
  const [resolvedPlaylistCtx, setResolvedPlaylistCtx] =
    useState<PlaylistContextState | null>(serverPlaylistContext);

  useEffect(() => {
    if (!playlistIdParam) {
      setResolvedPlaylistCtx(serverPlaylistContext);
      return;
    }
    const syncLocalPl = () => {
      const local = getLocalPlaylistById(playlistIdParam);
      if (local) {
        const idx = local.songs.findIndex((item) => item.song_id === song.id);
        if (idx !== -1) {
          setResolvedPlaylistCtx({
            playlist: local,
            currentIndex: idx,
            savedSemitones: local.songs[idx].transpose_semitones,
          });
          return;
        }
      }
      setResolvedPlaylistCtx(serverPlaylistContext);
    };
    syncLocalPl();
    return subscribeLocalStore(syncLocalPl);
  }, [playlistIdParam, song.id, serverPlaylistContext]);

  const initialSemitones = resolvedPlaylistCtx?.savedSemitones ?? 0;
  const [semitones, setSemitones] = useState<number>(initialSemitones);
  const [savedPlaylistSemitones, setSavedPlaylistSemitones] =
    useState<number>(initialSemitones);
  const [accidentalPref, setAccidentalPref] = useState<AccidentalPreference>(
    () => inferAccidentalPreference(song.original_key)
  );
  const [fontSizePx, setFontSizePx] = useState<number>(14);
  const [userFontOverride, setUserFontOverride] = useState<boolean>(false);
  const [wrapToFit, setWrapToFit] = useState<boolean>(true);
  const [activeNavMode, setActiveNavMode] = useState<SongNavMode | null>(
    initialNavMode
  );
  const [suggestionFilter, setSuggestionFilter] = useState<
    "all" | "harmonic" | "artist" | "genre"
  >("all");

  // Scroll speed setting ("dynamic" by default!) + quick speed menu in header
  const [scrollSpeed, setScrollSpeed] = useState<ScrollSpeedSetting>("dynamic");
  const [showSpeedPicker, setShowSpeedPicker] = useState(false);

  // Collapsible bottom dock (starts COLLAPSED so chords/lyrics get maximum screen space!)
  const [footerExpanded, setFooterExpanded] = useState(false);

  // Hydrate per-song memory & global viewer preferences from localStorage
  const memoryHydratedRef = useRef<string | null>(null);
  useEffect(() => {
    const globalPrefs = getGlobalViewerPrefs();
    if (typeof globalPrefs.wrapToFit === "boolean") {
      setWrapToFit(globalPrefs.wrapToFit);
    }
    if (globalPrefs.userFontOverride && typeof globalPrefs.fontSizePx === "number") {
      setUserFontOverride(true);
      setFontSizePx(globalPrefs.fontSizePx);
    }

    const mem = getSongMemory(song.id);
    if (resolvedPlaylistCtx) {
      setSemitones(resolvedPlaylistCtx.savedSemitones);
      setSavedPlaylistSemitones(resolvedPlaylistCtx.savedSemitones);
    } else if (mem) {
      setSemitones(mem.semitones);
    } else {
      setSemitones(0);
    }

    if (mem?.accidentalPref) {
      setAccidentalPref(mem.accidentalPref);
    } else {
      setAccidentalPref(inferAccidentalPreference(song.original_key));
    }

    if (mem?.scrollSpeed !== undefined) {
      setScrollSpeed(mem.scrollSpeed);
    } else {
      setScrollSpeed("dynamic");
    }

    memoryHydratedRef.current = song.id;
  }, [song.id, song.original_key, resolvedPlaylistCtx?.savedSemitones]); // eslint-disable-line react-hooks/exhaustive-deps

  // Persist per-song memory locally whenever user adjusts key/accidentals/scrollSpeed
  useEffect(() => {
    if (memoryHydratedRef.current !== song.id) return;
    saveSongMemory(song.id, {
      semitones,
      accidentalPref,
      scrollSpeed,
    });
  }, [song.id, semitones, accidentalPref, scrollSpeed]);

  // Adapt font size automatically to viewport unless user explicitly overrides A-/A+
  useEffect(() => {
    if (!userFontOverride) {
      setFontSizePx(viewport.recommendedFontSizePx);
    }
  }, [viewport.recommendedFontSizePx, userFontOverride]);

  // Playlist sheet & save feedback
  const [showAddSheet, setShowAddSheet] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [manualSessionChordIdx, setManualSessionChordIdx] = useState<number | null>(null);
  const isApplyingRemoteScrollRef = useRef(false);
  const lastAppliedChordRef = useRef<number | null>(null);
  const lastBroadcastChordRef = useRef<number | null>(null);

  // Live microphone ML chord recognition & beat detector
  const audioSync = useChordAudioSync({
    blocks: song.content_blocks,
    semitones,
    capo: song.capo,
    accidentalPreference: accidentalPref,
  });

  // Procedural VS backing track (opt-in, off by default)
  const vs = useVsPlayer({
    song,
    semitones,
    onBeforeStart: () => {
      if (audioSync.isListening) {
        audioSync.stopListening();
      }
    },
  });

  const handleToggleListening = async () => {
    if (!audioSync.isListening && vs.isPlaying) {
      vs.pause();
    }
    await audioSync.toggleListening();
  };

  const vsActiveChordLabel = useMemo(() => {
    if (vs.activeChordIndex < 0) return null;
    const ev = vs.timeline.events.find((e) => e.seqIndex === vs.activeChordIndex);
    if (!ev) return null;
    return transposeChord(ev.symbol, semitones, accidentalPref);
  }, [vs.activeChordIndex, vs.timeline.events, semitones, accidentalPref]);

  // Smooth auto-scroll following active VS chord when VS is playing
  useEffect(() => {
    if (!vs.isEnabled || !vs.isPlaying || vs.activeChordIndex < 0) return;
    const el = document.querySelector<HTMLElement>(
      `[data-chord-seq="${vs.activeChordIndex}"]`
    );
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const upperBound = 120;
    const lowerBound = window.innerHeight - 200;
    if (rect.top < upperBound || rect.bottom > lowerBound) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [vs.isEnabled, vs.isPlaying, vs.activeChordIndex]);

  // Adaptive rhythm-aware scrolling (Dynamic default + 0.25x..2x)
  const dynamicScroll = useDynamicBeatScroll({
    blocks: song.content_blocks,
    speed: scrollSpeed,
    externalMicActive: audioSync.isListening,
    externalBpm: audioSync.detectedBpm,
    externalBeatConfidence: audioSync.beatConfidence,
    externalIsPlaying: audioSync.isAudioPlaying,
  });

  // Reset playback state when navigating between songs in a queue
  useEffect(() => {
    setActiveNavMode(
      live.session
        ? "session"
        : playlistIdParam
          ? "playlist"
          : initialNavMode
    );
    setSuggestionFilter("all");
    setShowSpeedPicker(false);
    setManualSessionChordIdx(null);
    lastAppliedChordRef.current = null;
    lastBroadcastChordRef.current = null;
    dynamicScroll.stopScrolling();
    audioSync.stopListening();
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [song.id, playlistIdParam, initialNavMode]); // eslint-disable-line react-hooks/exhaustive-deps

  // --- LIVE SESSION: Maestro song broadcast ---
  useEffect(() => {
    if (!live.session || live.role !== "host") return;
    if (live.session.currentSongSlug !== song.slug) {
      live.changeSong(songSummary, {
        semitones,
        accidentalPref,
      });
    }
  }, [live.session?.code, live.role, song.slug]); // eslint-disable-line react-hooks/exhaustive-deps

  // --- LIVE SESSION: Follower auto-follow song change ---
  useEffect(() => {
    if (!live.session || live.role !== "follower" || !live.isSynced) return;
    const targetSlug = live.session.currentSongSlug;
    if (targetSlug && targetSlug !== song.slug) {
      router.push(`/cifra/${targetSlug}`);
    }
  }, [live.session?.currentSongSlug, live.role, live.isSynced, song.slug, router]);

  // --- LIVE SESSION: Global key sync (ALL participants follow & can change) ---
  useEffect(() => {
    if (!live.session) return;
    if (
      live.session.currentSongSlug &&
      live.session.currentSongSlug !== song.slug
    ) {
      return;
    }
    if (live.session.currentSemitones !== semitones) {
      setSemitones(live.session.currentSemitones);
    }
    if (live.session.currentAccidentalPref !== accidentalPref) {
      setAccidentalPref(live.session.currentAccidentalPref);
    }
  }, [
    live.session?.currentSemitones,
    live.session?.currentAccidentalPref,
    live.session?.currentSongSlug,
    song.slug,
  ]); // eslint-disable-line react-hooks/exhaustive-deps

  // --- LIVE SESSION: Maestro broadcasts chord position (audio sync or manual click) ---
  useEffect(() => {
    if (!live.session || live.role !== "host") return;
    const activeIdx = audioSync.isListening
      ? audioSync.activeChordIndex
      : manualSessionChordIdx;
    if (activeIdx === null || activeIdx === lastBroadcastChordRef.current) return;
    lastBroadcastChordRef.current = activeIdx;
    live.broadcastPlayback({
      mode: "chord",
      activeChordIndex: activeIdx,
      liveBpm: audioSync.detectedBpm ?? dynamicScroll.liveBpm,
      isScrolling: dynamicScroll.isScrolling,
      scrollSpeed,
      immediate: true,
    });
  }, [
    live.session?.code,
    live.role,
    audioSync.isListening,
    audioSync.activeChordIndex,
    manualSessionChordIdx,
    audioSync.detectedBpm,
    dynamicScroll.liveBpm,
    dynamicScroll.isScrolling,
    scrollSpeed,
  ]); // eslint-disable-line react-hooks/exhaustive-deps

  // --- LIVE SESSION: Maestro broadcasts scroll ratio (throttled in provider) ---
  useEffect(() => {
    if (!live.session || live.role !== "host") return;
    const emitScroll = () => {
      const maxScroll = Math.max(
        1,
        document.documentElement.scrollHeight - window.innerHeight
      );
      const ratio = Math.max(0, Math.min(1, window.scrollY / maxScroll));
      live.broadcastPlayback({
        mode: "scroll",
        scrollRatio: ratio,
        isScrolling: dynamicScroll.isScrolling,
        scrollSpeed,
        liveBpm: dynamicScroll.liveBpm,
      });
    };
    window.addEventListener("scroll", emitScroll, { passive: true });
    return () => window.removeEventListener("scroll", emitScroll);
  }, [
    live.session?.code,
    live.role,
    dynamicScroll.isScrolling,
    scrollSpeed,
    dynamicScroll.liveBpm,
  ]); // eslint-disable-line react-hooks/exhaustive-deps

  // --- LIVE SESSION: Follower receives chord/scroll sync ---
  useEffect(() => {
    if (!live.session || live.role !== "follower" || !live.isSynced) return;
    if (
      live.session.currentSongSlug &&
      live.session.currentSongSlug !== song.slug
    ) {
      return;
    }

    const pb = live.session.playback;
    if (pb.mode === "chord" && pb.activeChordIndex !== null) {
      if (pb.activeChordIndex !== lastAppliedChordRef.current) {
        lastAppliedChordRef.current = pb.activeChordIndex;
        const el = document.querySelector(
          `[data-chord-seq="${pb.activeChordIndex}"]`
        );
        if (el) {
          isApplyingRemoteScrollRef.current = true;
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          setTimeout(() => {
            isApplyingRemoteScrollRef.current = false;
          }, 500);
        }
      }
      return;
    }

    if (pb.mode === "scroll") {
      const maxScroll = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight
      );
      const targetY = pb.scrollRatio * maxScroll;
      if (Math.abs(window.scrollY - targetY) > 12) {
        isApplyingRemoteScrollRef.current = true;
        window.scrollTo({ top: targetY, behavior: "smooth" });
        setTimeout(() => {
          isApplyingRemoteScrollRef.current = false;
        }, 350);
      }
    }
  }, [
    live.session?.playback.updatedAt,
    live.role,
    live.isSynced,
    live.syncTick,
    song.slug,
  ]); // eslint-disable-line react-hooks/exhaustive-deps

  // --- LIVE SESSION: Manual scroll breaks follower sync gracefully ---
  useEffect(() => {
    if (!live.session || live.role !== "follower" || !live.isSynced) return;
    const onManualIntent = () => {
      if (isApplyingRemoteScrollRef.current) return;
      live.setIsSynced(false);
    };
    window.addEventListener("wheel", onManualIntent, { passive: true });
    window.addEventListener("touchmove", onManualIntent, { passive: true });
    return () => {
      window.removeEventListener("wheel", onManualIntent);
      window.removeEventListener("touchmove", onManualIntent);
    };
  }, [live.session?.code, live.role, live.isSynced]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pause auto-scroll if audio sync auto-follow is turned on
  useEffect(() => {
    if (
      audioSync.isListening &&
      audioSync.autoFollowScroll &&
      dynamicScroll.isScrolling
    ) {
      dynamicScroll.stopScrolling();
    }
  }, [
    audioSync.isListening,
    audioSync.autoFollowScroll,
    dynamicScroll.isScrolling,
    dynamicScroll.stopScrolling,
  ]);

  // Close speed picker when clicking outside
  const speedPickerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!showSpeedPicker) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        speedPickerRef.current &&
        !speedPickerRef.current.contains(e.target as Node)
      ) {
        setShowSpeedPicker(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [showSpeedPicker]);

  const currentKey = transposeKey(song.original_key, semitones, accidentalPref);

  const stepTranspose = (delta: number) => {
    let next = semitones + delta;
    if (next > 11) next = -11;
    if (next < -11) next = 11;
    setSemitones(next);
    if (live.session) {
      live.changeKey(next, accidentalPref, song.slug);
    }
  };

  const resetTranspose = () => {
    setSemitones(0);
    if (live.session) {
      live.changeKey(0, accidentalPref, song.slug);
    }
  };

  const updateAccidentalPref = (pref: AccidentalPreference) => {
    setAccidentalPref(pref);
    if (live.session) {
      live.changeKey(semitones, pref, song.slug);
    }
  };

  const handleSaveTransposeToPlaylist = () => {
    if (!resolvedPlaylistCtx) return;
    updateLocalPlaylistSongTranspose(
      resolvedPlaylistCtx.playlist.id,
      song.id,
      semitones,
      resolvedPlaylistCtx.playlist
    );
    setSavedPlaylistSemitones(semitones);
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2000);
  };

  // Merge server navQueues with local playlist queue & live session queue
  const navQueues = useMemo(() => {
    const merged: Partial<Record<SongNavMode, SongNavQueue>> = {
      ...serverNavQueues,
    };
    const sessionQueue = buildSessionNavQueue(live.session, song.slug);
    if (sessionQueue) {
      merged.session = sessionQueue;
    }
    if (resolvedPlaylistCtx) {
      merged.playlist = buildPlaylistNavQueue(
        resolvedPlaylistCtx.playlist,
        resolvedPlaylistCtx.currentIndex
      );
    }
    return merged;
  }, [serverNavQueues, resolvedPlaylistCtx, live.session, song.slug]);

  const availableNavModes = useMemo(() => {
    const modes: SongNavMode[] = [];
    if (navQueues.session) modes.push("session");
    if (navQueues.playlist) modes.push("playlist");
    if (navQueues.artist) modes.push("artist");
    if (navQueues.genre) modes.push("genre");
    return modes;
  }, [navQueues]);

  const activeQueue: SongNavQueue | null =
    (activeNavMode && navQueues[activeNavMode]) ||
    (availableNavModes.length > 0
      ? navQueues[availableNavModes[0]] ?? null
      : null);

  const handleSessionOrLinkNav = (direction: "prev" | "next") => {
    if (
      activeQueue?.mode === "session" &&
      live.session &&
      (live.role === "host" || live.isSynced)
    ) {
      if (direction === "next") live.playNextInQueue();
      else live.playPrevInQueue();
      return;
    }
    const target = direction === "next" ? activeQueue?.next : activeQueue?.prev;
    if (target) router.push(target.href);
  };

  // Keyboard navigation (Left/Right arrows)
  useEffect(() => {
    if (!activeQueue) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "ArrowLeft" && activeQueue.prev) {
        handleSessionOrLinkNav("prev");
      } else if (e.key === "ArrowRight" && activeQueue.next) {
        handleSessionOrLinkNav("next");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeQueue, router, live.session, live.role, live.isSynced]); // eslint-disable-line react-hooks/exhaustive-deps

  const currentHarmonicField = useMemo(
    () => parseSongHarmonicField(currentKey),
    [currentKey]
  );

  const filteredSuggestions = useMemo(() => {
    if (suggestionFilter === "all") return suggestions.slice(0, 6);
    if (suggestionFilter === "harmonic") {
      return suggestions.filter((s) =>
        s.reasons.includes("same_harmonic_field")
      );
    }
    if (suggestionFilter === "artist") {
      return suggestions.filter((s) => s.reasons.includes("same_artist"));
    }
    return suggestions.filter((s) => s.reasons.includes("same_genre"));
  }, [suggestions, suggestionFilter]);

  const backHref = resolvedPlaylistCtx
    ? `/repertorios/${resolvedPlaylistCtx.playlist.id}`
    : activeNavMode === "artist"
      ? `/?artist=${encodeURIComponent(song.artist)}`
      : activeNavMode === "genre"
        ? `/?genre=${encodeURIComponent(song.genre)}`
        : "/";

  const speedIdx = ALL_SCROLL_SPEEDS.indexOf(scrollSpeed);

  return (
    <div className={footerExpanded ? "min-h-dvh pb-64" : "min-h-dvh pb-24"}>
      {/* Clean Sticky Header — Constant-use info + Quick Scroll Controls ONLY */}
      <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-stone-50/95 backdrop-blur-md dark:border-zinc-800/80 dark:bg-zinc-950/95">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-2.5 py-2 sm:px-3">
          {/* Left: Back + Title / Artist / Key */}
          <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
            <Link
              href={backHref}
              aria-label="Voltar"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-zinc-700 hover:bg-zinc-200/70 active:scale-95 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-bold leading-tight sm:text-base">
                {song.title}
              </h1>
              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                <Link
                  href={`/?artist=${encodeURIComponent(song.artist)}`}
                  className="truncate hover:text-orange-600 hover:underline dark:hover:text-orange-400"
                >
                  {song.artist}
                </Link>
                <span className="shrink-0 font-mono font-bold text-orange-600 dark:text-orange-400">
                  · {currentKey}
                </span>
                {song.capo > 0 && (
                  <span className="hidden shrink-0 rounded bg-amber-500/15 px-1 py-0.5 font-mono text-[10px] font-bold text-amber-700 dark:text-amber-400 sm:inline">
                    Capo {song.capo}ª
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Right: Admin edit (when unlocked) + Quick Auto-Scroll Control */}
          <div
            ref={speedPickerRef}
            className="relative flex shrink-0 items-center gap-1"
          >
            {isAdminAuthenticated && (
              <button
                type="button"
                onClick={() => setShowEditModal(true)}
                aria-label="Editar cifra"
                title="Editar metadados e letra/acordes (Admin)"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-300 bg-white text-zinc-700 transition hover:border-orange-500/50 hover:text-orange-600 active:scale-95 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:text-orange-400"
              >
                <Pencil className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={dynamicScroll.toggleScrolling}
              aria-label={
                dynamicScroll.isScrolling
                  ? "Pausar rolagem automática"
                  : "Iniciar rolagem automática"
              }
              className={`flex h-10 items-center gap-1.5 rounded-xl px-2.5 text-xs font-bold transition active:scale-95 ${
                dynamicScroll.isScrolling
                  ? "bg-orange-600 text-white shadow-xs"
                  : "border border-zinc-300 bg-white text-zinc-800 hover:border-orange-500/50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              }`}
            >
              {dynamicScroll.isScrolling ? (
                <Pause className="h-3.5 w-3.5 fill-current" />
              ) : (
                <Play className="h-3.5 w-3.5 fill-current" />
              )}
              <span className="hidden sm:inline">
                {dynamicScroll.isScrolling ? "Pausar" : "Rolar"}
              </span>
            </button>

            <div className="flex h-10 items-center rounded-xl border border-zinc-300 bg-white px-0.5 dark:border-zinc-700 dark:bg-zinc-900">
              <button
                type="button"
                onClick={() =>
                  setScrollSpeed((s) => stepScrollSpeed(s, -1))
                }
                disabled={speedIdx <= 0}
                aria-label="Diminuir velocidade da rolagem"
                className="flex h-8 w-7 items-center justify-center rounded-lg text-zinc-600 hover:bg-zinc-100 disabled:opacity-35 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setShowSpeedPicker((v) => !v)}
                aria-label="Escolher velocidade de rolagem"
                aria-expanded={showSpeedPicker}
                title="Escolher modo Dinâmico ou velocidade fixa (0,25x a 2x)"
                className={`flex h-8 items-center gap-1 rounded-lg px-2 font-mono text-[11px] font-bold transition ${
                  scrollSpeed === "dynamic"
                    ? "text-orange-600 dark:text-orange-400"
                    : "text-zinc-800 dark:text-zinc-100"
                }`}
              >
                {scrollSpeed === "dynamic" && (
                  <Activity
                    className={`h-3 w-3 shrink-0 ${
                      dynamicScroll.isListeningTempo && dynamicScroll.onBeatPulse
                        ? "scale-125 text-emerald-500"
                        : dynamicScroll.isScrolling
                          ? "animate-pulse text-orange-500"
                          : ""
                    }`}
                  />
                )}
                <span>
                  {scrollSpeed === "dynamic"
                    ? dynamicScroll.isScrolling && dynamicScroll.isCalibratingTempo
                      ? "Calib..."
                      : dynamicScroll.isScrolling && dynamicScroll.liveBpm
                        ? `${dynamicScroll.liveBpm} BPM`
                        : "Dinâm."
                    : formatScrollSpeedLabel(scrollSpeed)}
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setScrollSpeed((s) => stepScrollSpeed(s, 1))
                }
                disabled={speedIdx >= ALL_SCROLL_SPEEDS.length - 1}
                aria-label="Aumentar velocidade da rolagem"
                className="flex h-8 w-7 items-center justify-center rounded-lg text-zinc-600 hover:bg-zinc-100 disabled:opacity-35 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Compact Speed Selector Popover */}
            {showSpeedPicker && (
              <div className="absolute top-12 right-0 z-50 w-56 rounded-2xl border border-zinc-200 bg-white p-2.5 shadow-xl dark:border-zinc-800 dark:bg-zinc-900">
                <p className="mb-1.5 px-1 text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
                  Velocidade da Rolagem
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setScrollSpeed("dynamic");
                    setShowSpeedPicker(false);
                  }}
                  className={`mb-2 flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-bold transition ${
                    scrollSpeed === "dynamic"
                      ? "bg-orange-600 text-white"
                      : "border border-zinc-200 text-zinc-700 hover:border-orange-500/40 dark:border-zinc-700 dark:text-zinc-200"
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <Activity className="h-3.5 w-3.5" />
                    Dinâmica (ritmo/tela)
                  </span>
                  {scrollSpeed === "dynamic" && <Check className="h-3.5 w-3.5" />}
                </button>
                <div className="grid grid-cols-4 gap-1">
                  {ALL_SCROLL_SPEEDS.filter((s) => s !== "dynamic").map(
                    (spd) => (
                      <button
                        key={String(spd)}
                        type="button"
                        onClick={() => {
                          setScrollSpeed(spd);
                          setShowSpeedPicker(false);
                        }}
                        className={`h-8 rounded-lg font-mono text-[11px] font-bold transition ${
                          scrollSpeed === spd
                            ? "bg-orange-600 text-white"
                            : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-200 dark:hover:bg-zinc-700"
                        }`}
                      >
                        {formatScrollSpeedLabel(spd)}
                      </button>
                    )
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Audio Sync Error Banner */}
        {audioSync.error && (
          <div className="border-t border-red-500/30 bg-red-500/10 px-4 py-2 text-xs text-red-700 dark:text-red-300">
            <div className="mx-auto flex max-w-3xl items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{audioSync.error}</span>
            </div>
          </div>
        )}

        {/* Compact Live ML Audio Recognition HUD (only visible when "Ouvir" is ON) */}
        {audioSync.isListening && (
          <div className="border-t border-emerald-500/30 bg-emerald-500/8 px-3 py-1.5 dark:bg-emerald-950/35">
            <div className="mx-auto max-w-3xl space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  {/* Live input level indicator */}
                  <div
                    className="flex h-5 w-10 items-end gap-0.5 rounded bg-zinc-900/10 px-1 py-0.5 dark:bg-white/10"
                    title="Nível do microfone"
                  >
                    {[0.2, 0.4, 0.6, 0.8, 1].map((threshold, idx) => (
                      <span
                        key={idx}
                        className={`flex-1 rounded-xs transition-all ${
                          audioSync.rmsLevel >= threshold * 0.65
                            ? "bg-emerald-500"
                            : "bg-zinc-400/30"
                        }`}
                        style={{ height: `${(idx + 1) * 20}%` }}
                      />
                    ))}
                  </div>

                  {/* ML detected chord vs single note rejection vs ambient calibration feedback */}
                  <span className="rounded-lg bg-white/85 px-2 py-0.5 font-mono text-[11px] font-bold text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100">
                    {audioSync.isCalibrating
                      ? "Calibrando ruído da sala..."
                      : audioSync.detectedChordLabel
                        ? `Ouvido: ${audioSync.detectedChordLabel} (${Math.round(
                            audioSync.detectedChordConfidence * 100
                          )}%)`
                        : audioSync.rejectionReason === "single_note" &&
                            audioSync.detectedPitch
                          ? `Nota isolada (${audioSync.detectedPitch.noteName}) — toque o acorde`
                          : "Aguardando acorde..."}
                  </span>

                  {audioSync.detectedBpm && (
                    <span className="hidden rounded-lg bg-zinc-200/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 sm:inline">
                      {audioSync.detectedBpm} BPM
                    </span>
                  )}
                </div>

                {/* Expected chord & accuracy */}
                <div className="flex items-center gap-1.5">
                  {audioSync.expectedChord ? (
                    <span className="rounded-lg bg-orange-500/15 px-2 py-0.5 font-mono text-[11px] font-extrabold text-orange-700 dark:text-orange-300">
                      Esperado: {audioSync.expectedChord}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white">
                      <CheckCircle2 className="h-3 w-3" />
                      Concluída!
                    </span>
                  )}

                  <span className="font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                    {audioSync.matchedIndices.size}/{audioSync.timeline.length}
                  </span>
                </div>
              </div>

              {/* Compact confidence bar + inline tuning buttons */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="h-1.5 min-w-[100px] flex-1 overflow-hidden rounded-full bg-zinc-300/70 dark:bg-zinc-800">
                  <div
                    className={`h-full rounded-full transition-all duration-75 ${
                      audioSync.matchConfidence >= 0.62
                        ? "bg-emerald-500"
                        : "bg-orange-500"
                    }`}
                    style={{
                      width: `${Math.round(audioSync.matchConfidence * 100)}%`,
                    }}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      const order = ["strum", "fingerstyle", "noisy"] as const;
                      const next =
                        order[
                          (order.indexOf(audioSync.executionProfile) + 1) %
                            order.length
                        ];
                      audioSync.setExecutionProfile(next);
                    }}
                    className="rounded-md border border-zinc-300 bg-white/80 px-1.5 py-0.5 font-semibold text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                  >
                    Modo: {EXECUTION_PROFILE_LABELS[audioSync.executionProfile]}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const order: FollowerSensitivity[] = [
                        "low",
                        "medium",
                        "high",
                      ];
                      const next =
                        order[
                          (order.indexOf(audioSync.sensitivity) + 1) %
                            order.length
                        ];
                      audioSync.setSensitivity(next);
                    }}
                    className="rounded-md border border-zinc-300 bg-white/80 px-1.5 py-0.5 font-semibold text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                  >
                    Sensib.: {SENSITIVITY_LABELS[audioSync.sensitivity]}
                  </button>

                  {song.capo > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        audioSync.setApplyCapoOffset(!audioSync.applyCapoOffset)
                      }
                      className={`rounded-md border px-1.5 py-0.5 font-semibold ${
                        audioSync.applyCapoOffset
                          ? "border-amber-500/50 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                          : "border-zinc-300 bg-white/80 text-zinc-500 dark:border-zinc-700 dark:bg-zinc-900"
                      }`}
                    >
                      Capo +{song.capo}st
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      audioSync.setAutoFollowScroll(!audioSync.autoFollowScroll)
                    }
                    className={`rounded-md border px-1.5 py-0.5 font-semibold ${
                      audioSync.autoFollowScroll
                        ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                        : "border-zinc-300 bg-white/80 text-zinc-500 dark:border-zinc-700 dark:bg-zinc-900"
                    }`}
                  >
                    Seguir: {audioSync.autoFollowScroll ? "On" : "Off"}
                  </button>

                  <button
                    type="button"
                    onClick={audioSync.resetProgress}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-300 bg-white/80 px-1.5 py-0.5 font-semibold text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Reiniciar
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Live session status bar (when connected) */}
        <SessionStatusBar currentSongSlug={song.slug} currentSongKey={currentKey} />

        {/* Playlist context strip when opened from a repertório */}
        {resolvedPlaylistCtx && (
          <div className="border-t border-zinc-200/70 bg-orange-500/8 px-3 py-1 dark:border-zinc-800/70">
            <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 text-xs">
              <span className="truncate font-medium text-orange-800 dark:text-orange-300">
                Repertório: <strong>{resolvedPlaylistCtx.playlist.name}</strong>{" "}
                ({resolvedPlaylistCtx.currentIndex + 1}/
                {resolvedPlaylistCtx.playlist.songs.length})
              </span>
              {semitones !== savedPlaylistSemitones && (
                <button
                  type="button"
                  onClick={handleSaveTransposeToPlaylist}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-orange-600 px-2.5 py-1 text-[11px] font-bold text-white shadow-xs hover:bg-orange-500"
                >
                  <Save className="h-3 w-3" />
                  Salvar tom ({formatSemitoneDelta(semitones)})
                </button>
              )}
              {savedToast && (
                <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                  <Check className="h-3.5 w-3.5" />
                  Salvo!
                </span>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Main Monospace Chord Sheet */}
      <main
        className={`mx-auto max-w-3xl pt-4 ${
          viewport.tier === "xs" ? "px-2.5" : "px-3.5 sm:px-5"
        }`}
      >
        <ChordSheetRenderer
          blocks={song.content_blocks}
          semitones={semitones}
          accidentalPreference={accidentalPref}
          fontSizePx={fontSizePx}
          wrapToFit={wrapToFit}
          audioSync={{
            enabled: audioSync.isListening,
            activeChordIndex: audioSync.activeChordIndex,
            matchedIndices: audioSync.matchedIndices,
            onSelectChord: audioSync.jumpToChord,
          }}
          sessionSync={
            live.session
              ? {
                  enabled: true,
                  activeChordIndex:
                    live.role === "host"
                      ? manualSessionChordIdx
                      : live.isSynced && live.session.playback.mode === "chord"
                        ? live.session.playback.activeChordIndex
                        : null,
                  canSelect: live.role === "host",
                  onSelectChord: (seqIdx) => {
                    setManualSessionChordIdx(seqIdx);
                    lastBroadcastChordRef.current = seqIdx;
                    live.broadcastPlayback({
                      mode: "chord",
                      activeChordIndex: seqIdx,
                      liveBpm: dynamicScroll.liveBpm,
                      isScrolling: dynamicScroll.isScrolling,
                      scrollSpeed,
                      immediate: true,
                    });
                  },
                }
              : undefined
          }
          vsSync={
            vs.isEnabled
              ? {
                  enabled: true,
                  activeChordIndex: vs.activeChordIndex,
                  editDurationsMode: vs.editDurationsMode,
                  durationOverrides: vs.config.chordDurationOverrides,
                  defaultBeats: vs.config.defaultBeatsPerChord,
                  onSelectChord: vs.seekToChord,
                  onCycleChordDuration: vs.cycleChordDuration,
                }
              : undefined
          }
        />

        {/* Agile End-of-Song Next Card when in Live Session */}
        {live.session && navQueues.session?.next && (
          <div className="mt-6 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 shadow-xs dark:bg-emerald-950/35">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-wider uppercase text-emerald-700 dark:text-emerald-300">
                  <Radio className="h-3.5 w-3.5" />
                  Próxima na sessão ({navQueues.session.currentIndex + 2}/
                  {navQueues.session.total})
                </p>
                <p className="mt-0.5 truncate text-base font-bold">
                  {navQueues.session.next.title}
                </p>
                <p className="truncate text-xs text-zinc-600 dark:text-zinc-300">
                  {navQueues.session.next.artist} ·{" "}
                  <span className="font-mono font-bold text-orange-600 dark:text-orange-400">
                    {navQueues.session.next.original_key}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleSessionOrLinkNav("next")}
                className="flex h-12 shrink-0 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white shadow-sm transition hover:bg-emerald-500 active:scale-95"
              >
                Tocar próxima
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* End-of-Song Smart Suggestions (Same Harmonic Field / Artist / Genre) */}
        {suggestions.length > 0 && (
          <section className="mt-8 border-t border-zinc-200 pt-6 pb-4 dark:border-zinc-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-base font-bold">
                  <Sparkles className="h-4 w-4 text-orange-500" />
                  Próxima cifra sugerida
                </h2>
                <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                  Sugestões compatíveis para emendar na roda
                  {currentHarmonicField
                    ? ` · Campo harmônico ${currentHarmonicField.fieldLabel}`
                    : ""}
                </p>
              </div>
            </div>

            <div className="cifra-scroll mt-3 flex items-center gap-1.5 overflow-x-auto pb-1">
              {[
                { id: "all" as const, label: "Melhores" },
                { id: "harmonic" as const, label: "Mesmo Campo" },
                { id: "artist" as const, label: "Mesmo Artista" },
                { id: "genre" as const, label: "Mesmo Gênero" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSuggestionFilter(tab.id)}
                  className={`min-h-[34px] shrink-0 rounded-full px-3 text-xs font-semibold transition ${
                    suggestionFilter === tab.id
                      ? "bg-orange-600 text-white shadow-xs"
                      : "border border-zinc-200 bg-white text-zinc-600 hover:border-orange-500/40 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {filteredSuggestions.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-zinc-300 p-4 text-center text-xs text-zinc-500 dark:border-zinc-800">
                Nenhuma sugestão exata para este filtro. Tente
                &ldquo;Melhores&rdquo;.
              </p>
            ) : (
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {filteredSuggestions.map((item) => {
                  const href = item.reasons.includes("same_artist")
                    ? `/cifra/${item.song.slug}?artist=${encodeURIComponent(item.song.artist)}`
                    : `/cifra/${item.song.slug}?genre=${encodeURIComponent(item.song.genre)}`;

                  return (
                    <div
                      key={item.song.id}
                      className="flex min-h-[68px] items-center justify-between gap-2 rounded-2xl border border-zinc-200 bg-white p-2.5 pl-3 shadow-xs transition hover:border-orange-500/50 dark:border-zinc-800 dark:bg-zinc-900/70"
                    >
                      <Link
                        href={href}
                        className="flex min-w-0 flex-1 items-center gap-3 active:scale-[0.99]"
                      >
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-500/12 font-mono text-xs font-extrabold text-orange-600 dark:text-orange-400">
                          {item.song.original_key}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-bold">
                            {item.song.title}
                          </p>
                          <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                            {item.song.artist}
                          </p>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {item.reasons.includes("same_harmonic_field") && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                <Music2 className="h-2.5 w-2.5" />
                                Campo {item.harmonicFieldLabel}
                              </span>
                            )}
                            {item.reasons.includes("same_artist") && (
                              <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 dark:text-blue-300">
                                Mesmo artista
                              </span>
                            )}
                            {item.reasons.includes("same_genre") && (
                              <span className="rounded bg-zinc-200/80 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                                {item.song.genre}
                              </span>
                            )}
                          </div>
                        </div>
                      </Link>
                      {live.session ? (
                        <button
                          type="button"
                          onClick={() => live.suggestSong(item.song)}
                          title="Sugerir na sessão ao vivo"
                          aria-label={`Sugerir ${item.song.title} na sessão`}
                          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/12 text-emerald-700 transition hover:bg-emerald-600 hover:text-white active:scale-95 dark:text-emerald-300"
                        >
                          <Plus className="h-4 w-4" />
                        </button>
                      ) : (
                        <Link
                          href={href}
                          aria-label={`Abrir ${item.song.title}`}
                          className="flex h-10 w-8 shrink-0 items-center justify-center text-zinc-400"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </Link>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Collapsible Floating Bottom Stage Dock (Zero Duplicate Controls) */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-200/90 bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_24px_rgba(0,0,0,0.10)] backdrop-blur-md dark:border-zinc-800 dark:bg-zinc-950/95">
        {/* Optional VS Procedural Player Bar & Customizer Drawer (only when VS is enabled) */}
        <VsCustomizerDrawer
          vs={vs}
          isAdminAuthenticated={isAdminAuthenticated}
        />
        <VsPlayerBar vs={vs} activeChordLabel={vsActiveChordLabel} />
        <div className="mx-auto max-w-3xl px-3">
          {/* Compact Collapsed Handle Bar (always slim when collapsed ~48px) */}
          <div className="flex h-12 items-center justify-between gap-2">
            {/* Left: Slim Queue prev/next arrows OR current key summary */}
            <div className="flex min-w-0 items-center gap-1.5">
              {activeQueue ? (
                <>
                  {activeQueue.prev ? (
                    <button
                      type="button"
                      onClick={() => handleSessionOrLinkNav("prev")}
                      aria-label={`Anterior: ${activeQueue.prev.title}`}
                      title={`Anterior: ${activeQueue.prev.title}`}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-stone-50 text-zinc-700 hover:border-orange-500/40 active:scale-95 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
                    >
                      <ChevronLeft className="h-4 w-4 text-orange-500" />
                    </button>
                  ) : (
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200/50 text-zinc-300 dark:border-zinc-800/50 dark:text-zinc-700">
                      <ChevronLeft className="h-4 w-4" />
                    </span>
                  )}

                  {activeQueue.next ? (
                    <button
                      type="button"
                      onClick={() => handleSessionOrLinkNav("next")}
                      aria-label={`Próxima: ${activeQueue.next.title}`}
                      title={`Próxima: ${activeQueue.next.title}`}
                      className={`flex h-9 shrink-0 items-center gap-1 rounded-xl border px-2 text-xs font-bold transition active:scale-95 ${
                        activeQueue.mode === "session"
                          ? "border-emerald-500/45 bg-emerald-500/12 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                          : "border-zinc-200 bg-stone-50 text-zinc-700 hover:border-orange-500/40 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200"
                      }`}
                    >
                      {activeQueue.mode === "session" && (
                        <span className="max-w-[96px] truncate sm:max-w-[160px]">
                          {activeQueue.next.title}
                        </span>
                      )}
                      <ChevronRight
                        className={`h-4 w-4 shrink-0 ${
                          activeQueue.mode === "session"
                            ? "text-emerald-500"
                            : "text-orange-500"
                        }`}
                      />
                    </button>
                  ) : (
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200/50 text-zinc-300 dark:border-zinc-800/50 dark:text-zinc-700">
                      <ChevronRight className="h-4 w-4" />
                    </span>
                  )}
                </>
              ) : null}

              <span className="truncate font-mono text-xs font-bold text-zinc-700 dark:text-zinc-300">
                Tom{" "}
                <strong className="text-orange-600 dark:text-orange-400">
                  {currentKey}
                </strong>
                {semitones !== 0 ? ` (${formatSemitoneDelta(semitones)})` : ""}
              </span>
            </div>

            {/* Right: Quick VS Toggle + Expand / Collapse Toggle */}
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={vs.toggleVs}
                aria-pressed={vs.isEnabled}
                aria-label={
                  vs.isEnabled
                    ? "Desativar VS procedural"
                    : "Ativar VS procedural"
                }
                className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-xl px-2.5 text-xs font-bold transition active:scale-95 ${
                  vs.isEnabled
                    ? "bg-violet-600 text-white shadow-xs"
                    : "border border-zinc-300 bg-stone-50 text-zinc-700 hover:border-violet-500/50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                }`}
              >
                <Music2 className="h-3.5 w-3.5" />
                <span>VS</span>
              </button>

              <button
                type="button"
                onClick={() => setFooterExpanded((v) => !v)}
                aria-expanded={footerExpanded}
                aria-label={
                  footerExpanded
                    ? "Recolher painel de controles"
                    : "Expandir painel de controles"
                }
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-zinc-300 bg-stone-50 px-3 text-xs font-bold text-zinc-800 transition hover:border-orange-500/50 active:scale-95 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              >
                {audioSync.isListening && (
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                )}
                {vs.isEnabled && (
                  <span className="h-2 w-2 rounded-full bg-violet-500" />
                )}
                <SlidersHorizontal className="h-3.5 w-3.5 text-orange-500" />
                <span>{footerExpanded ? "Recolher" : "Controles"}</span>
                {footerExpanded ? (
                  <ChevronDown className="h-4 w-4 text-zinc-500" />
                ) : (
                  <ChevronUp className="h-4 w-4 text-zinc-500" />
                )}
              </button>
            </div>
          </div>

          {/* Expanded Panel: Single incidence of every secondary control */}
          {footerExpanded && (
            <div className="space-y-2.5 border-t border-zinc-200/80 pt-2.5 pb-3 dark:border-zinc-800">
              {/* Row 1: Transpose + Reset + #/b preference (single incidence) */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => stepTranspose(-1)}
                    aria-label="Baixar 1 semitom"
                    className="flex h-10 min-w-[44px] items-center justify-center rounded-xl border border-zinc-300 bg-stone-50 font-mono text-xs font-bold transition active:scale-95 dark:border-zinc-700 dark:bg-zinc-900"
                  >
                    -1
                  </button>

                  <div className="flex min-h-[40px] items-center gap-1 rounded-xl bg-orange-500/12 px-2.5 font-mono text-xs font-extrabold text-orange-700 dark:text-orange-400">
                    {semitones === 0 ? (
                      <span>Tom: {currentKey}</span>
                    ) : (
                      <span>
                        {song.original_key} → {currentKey} (
                        {formatSemitoneDelta(semitones)})
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => stepTranspose(1)}
                    aria-label="Subir 1 semitom"
                    className="flex h-10 min-w-[44px] items-center justify-center rounded-xl border border-zinc-300 bg-stone-50 font-mono text-xs font-bold transition active:scale-95 dark:border-zinc-700 dark:bg-zinc-900"
                  >
                    +1
                  </button>

                  {semitones !== 0 && (
                    <button
                      type="button"
                      onClick={resetTranspose}
                      aria-label="Restaurar tom original"
                      className="flex h-10 items-center gap-1 rounded-xl border border-zinc-300 px-2.5 text-xs font-bold text-zinc-700 hover:bg-zinc-100 active:scale-95 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* Single #/b selector */}
                <div
                  role="group"
                  aria-label="Preferência de acidentes"
                  className="flex h-10 items-center rounded-xl border border-zinc-300 bg-stone-50 p-0.5 font-mono text-xs font-bold dark:border-zinc-700 dark:bg-zinc-900"
                >
                  <button
                    type="button"
                    onClick={() => updateAccidentalPref("sharp")}
                    className={`h-full rounded-lg px-2.5 transition ${
                      accidentalPref === "sharp"
                        ? "bg-orange-600 text-white shadow-xs"
                        : "text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                    }`}
                  >
                    #
                  </button>
                  <button
                    type="button"
                    onClick={() => updateAccidentalPref("flat")}
                    className={`h-full rounded-lg px-2.5 transition ${
                      accidentalPref === "flat"
                        ? "bg-orange-600 text-white shadow-xs"
                        : "text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                    }`}
                  >
                    b
                  </button>
                </div>
              </div>

              {/* Row 2: Ouvir (single incidence) + Add to Playlist (single incidence) + Wrap + Font + Theme */}
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleToggleListening}
                    disabled={audioSync.isStarting}
                    aria-pressed={audioSync.isListening}
                    aria-label={
                      audioSync.isListening
                        ? "Desligar reconhecimento de áudio"
                        : "Ligar reconhecimento de áudio"
                    }
                    className={`flex h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition active:scale-95 ${
                      audioSync.isListening
                        ? "bg-emerald-600 text-white shadow-xs"
                        : "border border-zinc-300 bg-stone-50 text-zinc-800 hover:border-emerald-500/50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                    }`}
                  >
                    {audioSync.isStarting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : audioSync.isListening ? (
                      <Mic className="h-4 w-4 animate-pulse" />
                    ) : (
                      <MicOff className="h-4 w-4" />
                    )}
                    <span>{audioSync.isListening ? "Ouvindo" : "Ouvir"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={vs.toggleVs}
                    aria-pressed={vs.isEnabled}
                    aria-label={
                      vs.isEnabled
                        ? "Desativar VS procedural"
                        : "Ativar VS procedural"
                    }
                    className={`flex h-10 items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition active:scale-95 ${
                      vs.isEnabled
                        ? "bg-violet-600 text-white shadow-xs"
                        : "border border-zinc-300 bg-stone-50 text-zinc-800 hover:border-violet-500/50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                    }`}
                  >
                    <Music2 className="h-4 w-4" />
                    <span>{vs.isEnabled ? "VS On" : "VS"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowAddSheet(true)}
                    aria-label="Adicionar a um repertório"
                    className="flex h-10 items-center gap-1.5 rounded-xl border border-zinc-300 bg-stone-50 px-3 text-xs font-bold text-zinc-800 transition hover:border-orange-500/50 active:scale-95 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
                  >
                    <ListPlus className="h-4 w-4 text-orange-500" />
                    <span>Repertório</span>
                  </button>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setWrapToFit((v) => {
                        const next = !v;
                        saveGlobalViewerPrefs({ wrapToFit: next });
                        return next;
                      });
                    }}
                    aria-pressed={wrapToFit}
                    aria-label={
                      wrapToFit
                        ? "Desativar quebra adaptativa de linha"
                        : "Ativar quebra adaptativa de linha"
                    }
                    title={
                      wrapToFit
                        ? "Texto adaptado à tela (ativo)"
                        : "Modo linha original (scroll horizontal)"
                    }
                    className={`flex h-10 w-10 items-center justify-center rounded-xl transition active:scale-95 ${
                      wrapToFit
                        ? "bg-orange-500/15 text-orange-600 ring-1 ring-orange-500/40 dark:text-orange-400"
                        : "border border-zinc-300 bg-stone-50 text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                    }`}
                  >
                    <WrapText className="h-4 w-4" />
                  </button>

                  <div className="flex h-10 items-center rounded-xl border border-zinc-300 bg-stone-50 p-0.5 dark:border-zinc-700 dark:bg-zinc-900">
                    <button
                      type="button"
                      onClick={() => {
                        setUserFontOverride(true);
                        setFontSizePx((f) => {
                          const next = Math.max(11, f - 1);
                          saveGlobalViewerPrefs({
                            fontSizePx: next,
                            userFontOverride: true,
                          });
                          return next;
                        });
                      }}
                      aria-label="Diminuir fonte"
                      className="flex h-full min-w-[32px] items-center justify-center rounded-lg text-xs font-bold hover:bg-zinc-200/70 dark:hover:bg-zinc-800"
                    >
                      A-
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUserFontOverride(true);
                        setFontSizePx((f) => {
                          const next = Math.min(24, f + 1);
                          saveGlobalViewerPrefs({
                            fontSizePx: next,
                            userFontOverride: true,
                          });
                          return next;
                        });
                      }}
                      aria-label="Aumentar fonte"
                      className="flex h-full min-w-[32px] items-center justify-center rounded-lg text-sm font-bold hover:bg-zinc-200/70 dark:hover:bg-zinc-800"
                    >
                      A+
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={toggleTheme}
                    aria-label="Alternar tema claro e modo palco"
                    className="flex h-10 w-10 items-center justify-center rounded-xl border border-zinc-300 bg-stone-50 text-zinc-700 transition active:scale-95 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                  >
                    {theme === "dark" ? (
                      <Sun className="h-4 w-4 text-amber-400" />
                    ) : (
                      <Moon className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {/* Row 3: Continuous Song Passing Scope Switcher & Prev/Next Cards */}
              {activeQueue && (
                <div className="space-y-1.5 border-t border-zinc-200 pt-2 dark:border-zinc-800">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-1 overflow-x-auto">
                      {availableNavModes.map((m) => {
                        const isSelected = activeQueue.mode === m;
                        const Icon =
                          m === "session"
                            ? Radio
                            : m === "playlist"
                              ? ListMusic
                              : m === "artist"
                                ? User
                                : Tag;
                        const modeText =
                          m === "session"
                            ? "Sessão"
                            : m === "playlist"
                              ? "Repertório"
                              : m === "artist"
                                ? "Artista"
                                : "Gênero";
                        return (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setActiveNavMode(m)}
                            className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-2 font-semibold transition ${
                              isSelected
                                ? "bg-orange-500/15 text-orange-700 dark:text-orange-300"
                                : "text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-900"
                            }`}
                          >
                            <Icon className="h-3 w-3" />
                            {modeText}
                          </button>
                        );
                      })}
                    </div>
                    <span className="truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      {activeQueue.label} ({activeQueue.currentIndex + 1}/
                      {activeQueue.total})
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {activeQueue.prev ? (
                      <button
                        type="button"
                        onClick={() => handleSessionOrLinkNav("prev")}
                        className="flex min-h-[40px] items-center gap-1.5 rounded-xl bg-zinc-100 px-2.5 text-left text-xs font-semibold text-zinc-800 transition hover:bg-zinc-200 active:scale-[0.99] dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                      >
                        <ChevronLeft className="h-4 w-4 shrink-0 text-orange-500" />
                        <span className="truncate">
                          {activeQueue.prev.title}
                        </span>
                      </button>
                    ) : (
                      <div className="flex min-h-[40px] items-center justify-center rounded-xl bg-zinc-100/40 px-2.5 text-xs text-zinc-400 dark:bg-zinc-900/40">
                        Início ({activeQueue.label})
                      </div>
                    )}

                    {activeQueue.next ? (
                      <button
                        type="button"
                        onClick={() => handleSessionOrLinkNav("next")}
                        className="flex min-h-[40px] items-center justify-end gap-1.5 rounded-xl bg-zinc-100 px-2.5 text-right text-xs font-semibold text-zinc-800 transition hover:bg-zinc-200 active:scale-[0.99] dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                      >
                        <span className="truncate">
                          {activeQueue.next.title}
                        </span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-orange-500" />
                      </button>
                    ) : (
                      <div className="flex min-h-[40px] items-center justify-center rounded-xl bg-zinc-100/40 px-2.5 text-xs text-zinc-400 dark:bg-zinc-900/40">
                        Fim ({activeQueue.label})
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Add to Playlist Sheet (100% local device persistence) */}
      <AddToPlaylistSheet
        song={showAddSheet ? song : null}
        transposeSemitones={semitones}
        onClose={() => setShowAddSheet(false)}
      />

      {/* Admin Full Song Editor */}
      {isAdminAuthenticated && (
        <EditSongModal
          song={song}
          open={showEditModal}
          onClose={() => setShowEditModal(false)}
          onUpdated={(updated) => setSong(updated)}
        />
      )}
    </div>
  );
}
