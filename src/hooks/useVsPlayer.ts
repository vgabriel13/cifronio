"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Song } from "@/lib/types";
import type {
  SongVsConfig,
  SongVsPreset,
  VsAssistanceLevel,
  VsChannelId,
  VsChannelMix,
  VsCompingInstrument,
  VsPlaybackState,
  VsSubdivision,
  VsTimeSignature,
  VsTimeline,
} from "@/lib/vs/types";
import {
  getDefaultVsConfigForGenre,
  getStyleById,
  mergeVsConfig,
  toSongVsPreset,
} from "@/lib/vs/styles";
import { buildVsTimelineFromBlocks } from "@/lib/vs/timelineBuilder";
import { preloadTone, VsEngine } from "@/lib/vs/vsEngine";
import { getSongMemory, saveSongMemory } from "@/lib/storage/localUserStore";

export interface UseVsPlayerOptions {
  song: Song;
  semitones: number;
  onBeforeStart?: () => void;
}

export interface VsPlayerState {
  isEnabled: boolean;
  isPlaying: boolean;
  isStarting: boolean;
  isCountingIn: boolean;
  countInBeat: number;
  currentBeat: number;
  currentBar: number;
  activeChordIndex: number;
  config: SongVsConfig;
  timeline: VsTimeline;
  loopSectionId: string | null;
  editDurationsMode: boolean;
  customizerOpen: boolean;
  hasDbPreset: boolean;
  hasLocalOverride: boolean;
  isSavingDb: boolean;
  dbSaveFeedback: { type: "ok" | "error"; message: string } | null;
  error: string | null;
  // Activation
  enableVs: () => void;
  disableVs: () => void;
  toggleVs: () => void;
  // Transport
  play: (startFromChordSeqIndex?: number) => Promise<void>;
  pause: () => void;
  stop: () => void;
  togglePlay: () => Promise<void>;
  seekToChord: (seqIndex: number) => void;
  // Configuration
  setBpm: (bpm: number) => void;
  stepBpm: (delta: number) => void;
  tapTempo: () => void;
  setStyleId: (styleId: string) => void;
  setLevel: (level: VsAssistanceLevel) => void;
  setTimeSignature: (ts: VsTimeSignature) => void;
  setCountInBars: (bars: 0 | 1 | 2) => void;
  setSubdivision: (sub: VsSubdivision) => void;
  setSwing: (swing: number) => void;
  setDefaultBeatsPerChord: (beats: 2 | 4) => void;
  setCompingInstrument: (inst: VsCompingInstrument) => void;
  setVoiceGuideEnabled: (enabled: boolean) => void;
  updateChannelMix: (channel: VsChannelId, patch: Partial<VsChannelMix>) => void;
  setLoopSectionId: (sectionId: string | null) => void;
  setEditDurationsMode: (v: boolean) => void;
  setCustomizerOpen: (v: boolean) => void;
  cycleChordDuration: (seqIndex: number) => void;
  resetToDefaults: () => void;
  savePresetToDatabase: () => Promise<void>;
}

const DURATION_CYCLE = [2, 4, 8, 1] as const;

export function useVsPlayer({
  song,
  semitones,
  onBeforeStart,
}: UseVsPlayerOptions): VsPlayerState {
  // Opt-in: VS starts OFF so Tone.js is never loaded unless the user enables it.
  const [isEnabled, setIsEnabled] = useState(false);
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [editDurationsMode, setEditDurationsMode] = useState(false);
  const [loopSectionId, setLoopSectionIdState] = useState<string | null>(null);
  const [isStarting, setIsStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasLocalOverride, setHasLocalOverride] = useState(false);
  const [dbPresetOverride, setDbPresetOverride] = useState<SongVsPreset | null | undefined>(
    undefined
  );
  const [isSavingDb, setIsSavingDb] = useState(false);
  const [dbSaveFeedback, setDbSaveFeedback] = useState<{
    type: "ok" | "error";
    message: string;
  } | null>(null);

  const effectiveDbPreset =
    dbPresetOverride !== undefined ? dbPresetOverride : song.vs_config ?? null;

  const [config, setConfig] = useState<SongVsConfig>(() =>
    getDefaultVsConfigForGenre(song.genre)
  );

  const [playback, setPlayback] = useState<VsPlaybackState>({
    isPlaying: false,
    isCountingIn: false,
    countInBeat: 0,
    currentBeat: 0,
    currentBar: 0,
    activeChordIndex: -1,
  });

  const engineRef = useRef<VsEngine | null>(null);
  const tapTimesRef = useRef<number[]>([]);
  const hydratedSongIdRef = useRef<string | null>(null);

  // Hydrate per-song config: genre default <- DB preset <- local user override
  useEffect(() => {
    setDbPresetOverride(undefined);
    const genreBase = getDefaultVsConfigForGenre(song.genre);
    const localMem = getSongMemory(song.id);
    const localVs = localMem?.vsConfig ?? null;
    setHasLocalOverride(Boolean(localVs));
    const merged = mergeVsConfig(genreBase, song.vs_config ?? null, localVs);
    setConfig(merged);
    setLoopSectionIdState(null);
    setEditDurationsMode(false);
    setDbSaveFeedback(null);
    setError(null);
    hydratedSongIdRef.current = song.id;

    // Tear down any previous engine instance when switching songs
    if (engineRef.current) {
      engineRef.current.dispose();
      engineRef.current = null;
    }
    setPlayback({
      isPlaying: false,
      isCountingIn: false,
      countInBeat: 0,
      currentBeat: 0,
      currentBar: 0,
      activeChordIndex: -1,
    });
  }, [song.id, song.genre, song.vs_config]);

  const timeline = useMemo(
    () => buildVsTimelineFromBlocks(song.content_blocks, config),
    [song.content_blocks, config]
  );

  const persistLocalConfig = useCallback(
    (next: SongVsConfig) => {
      if (hydratedSongIdRef.current !== song.id) return;
      saveSongMemory(song.id, { vsConfig: toSongVsPreset(next) });
      setHasLocalOverride(true);
    },
    [song.id]
  );

  const updateConfig = useCallback(
    (updater: (prev: SongVsConfig) => SongVsConfig) => {
      setConfig((prev) => {
        const next = updater(prev);
        persistLocalConfig(next);
        engineRef.current?.setConfig(next);
        return next;
      });
    },
    [persistLocalConfig]
  );

  // Keep engine synced with live timeline, semitones & loop section without stopping
  useEffect(() => {
    engineRef.current?.setTimeline(timeline);
  }, [timeline]);

  useEffect(() => {
    engineRef.current?.setSemitones(semitones);
  }, [semitones]);

  useEffect(() => {
    engineRef.current?.setLoopSection(loopSectionId);
  }, [loopSectionId]);

  // Cleanup engine on unmount
  useEffect(() => {
    return () => {
      if (engineRef.current) {
        engineRef.current.dispose();
        engineRef.current = null;
      }
    };
  }, []);

  const ensureEngine = useCallback(() => {
    if (!engineRef.current) {
      engineRef.current = new VsEngine(
        config,
        timeline,
        (nextState) => {
          setPlayback(nextState);
        },
        song.id
      );
      engineRef.current.setSemitones(semitones);
      engineRef.current.setLoopSection(loopSectionId);
    }
    return engineRef.current;
  }, [config, timeline, semitones, loopSectionId, song.id]);

  const disableVs = useCallback(() => {
    setIsEnabled(false);
    setCustomizerOpen(false);
    setEditDurationsMode(false);
    if (engineRef.current) {
      engineRef.current.dispose();
      engineRef.current = null;
    }
    setPlayback({
      isPlaying: false,
      isCountingIn: false,
      countInBeat: 0,
      currentBeat: 0,
      currentBar: 0,
      activeChordIndex: -1,
    });
  }, []);

  const play = useCallback(
    async (startFromChordSeqIndex?: number) => {
      setError(null);
      setIsStarting(true);
      try {
        onBeforeStart?.();
        const engine = ensureEngine();
        engine.setConfig(config);
        engine.setTimeline(timeline);
        engine.setSemitones(semitones);
        engine.setLoopSection(loopSectionId);
        await engine.play(startFromChordSeqIndex);
      } catch (err) {
        console.error("[useVsPlayer] Failed to start VS engine:", err);
        setError("Não foi possível iniciar o áudio do VS neste dispositivo.");
      } finally {
        setIsStarting(false);
      }
    },
    [onBeforeStart, ensureEngine, config, timeline, semitones, loopSectionId]
  );

  const enableVs = useCallback(() => {
    setError(null);
    setIsEnabled(true);
    // Start playback immediately inside the user's click gesture so audio unlocks and beats begin right away
    void preloadTone().catch(() => {});
    void play();
  }, [play]);

  const toggleVs = useCallback(() => {
    if (isEnabled) {
      disableVs();
    } else {
      enableVs();
    }
  }, [isEnabled, enableVs, disableVs]);

  const pause = useCallback(() => {
    engineRef.current?.pause();
  }, []);

  const stop = useCallback(() => {
    engineRef.current?.stop();
  }, []);

  const togglePlay = useCallback(async () => {
    if (playback.isPlaying) {
      pause();
    } else {
      await play();
    }
  }, [playback.isPlaying, pause, play]);

  const seekToChord = useCallback((seqIndex: number) => {
    engineRef.current?.seekToChord(seqIndex);
    setPlayback((prev) => ({
      ...prev,
      activeChordIndex: seqIndex,
    }));
  }, []);

  const setBpm = useCallback(
    (bpm: number) => {
      const clamped = Math.max(40, Math.min(220, Math.round(bpm)));
      setConfig((prev) => {
        const next = { ...prev, bpm: clamped };
        persistLocalConfig(next);
        engineRef.current?.setBpm(clamped);
        return next;
      });
    },
    [persistLocalConfig]
  );

  const stepBpm = useCallback(
    (delta: number) => {
      setConfig((prev) => {
        const clamped = Math.max(40, Math.min(220, Math.round(prev.bpm + delta)));
        const next = { ...prev, bpm: clamped };
        persistLocalConfig(next);
        engineRef.current?.setBpm(clamped);
        return next;
      });
    },
    [persistLocalConfig]
  );

  const tapTempo = useCallback(() => {
    const now = performance.now();
    const taps = tapTimesRef.current;
    if (taps.length > 0 && now - taps[taps.length - 1] > 2000) {
      tapTimesRef.current = [];
    }
    tapTimesRef.current.push(now);
    if (tapTimesRef.current.length > 6) {
      tapTimesRef.current.shift();
    }
    if (tapTimesRef.current.length >= 2) {
      const intervals: number[] = [];
      for (let i = 1; i < tapTimesRef.current.length; i++) {
        intervals.push(tapTimesRef.current[i] - tapTimesRef.current[i - 1]);
      }
      const avgMs = intervals.reduce((a, b) => a + b, 0) / intervals.length;
      if (avgMs > 0) {
        setBpm(60000 / avgMs);
      }
    }
  }, [setBpm]);

  const setStyleId = useCallback(
    (styleId: string) => {
      const style = getStyleById(styleId);
      updateConfig((prev) => ({
        ...prev,
        styleId: style.id,
        swing: style.defaultSwing,
        compingInstrument: style.defaultCompingInstrument,
      }));
    },
    [updateConfig]
  );

  const setLevel = useCallback(
    (level: VsAssistanceLevel) => {
      updateConfig((prev) => ({ ...prev, level }));
    },
    [updateConfig]
  );

  const setTimeSignature = useCallback(
    (timeSignature: VsTimeSignature) => {
      updateConfig((prev) => ({ ...prev, timeSignature }));
    },
    [updateConfig]
  );

  const setCountInBars = useCallback(
    (countInBars: 0 | 1 | 2) => {
      updateConfig((prev) => ({ ...prev, countInBars }));
    },
    [updateConfig]
  );

  const setSubdivision = useCallback(
    (subdivision: VsSubdivision) => {
      updateConfig((prev) => ({ ...prev, subdivision }));
    },
    [updateConfig]
  );

  const setSwing = useCallback(
    (swing: number) => {
      const clamped = Math.max(0, Math.min(0.5, Number(swing.toFixed(2))));
      updateConfig((prev) => ({ ...prev, swing: clamped }));
    },
    [updateConfig]
  );

  const setDefaultBeatsPerChord = useCallback(
    (defaultBeatsPerChord: 2 | 4) => {
      updateConfig((prev) => ({ ...prev, defaultBeatsPerChord }));
    },
    [updateConfig]
  );

  const setCompingInstrument = useCallback(
    (compingInstrument: VsCompingInstrument) => {
      updateConfig((prev) => ({ ...prev, compingInstrument }));
    },
    [updateConfig]
  );

  const setVoiceGuideEnabled = useCallback(
    (voiceGuideEnabled: boolean) => {
      updateConfig((prev) => ({ ...prev, voiceGuideEnabled }));
    },
    [updateConfig]
  );

  const updateChannelMix = useCallback(
    (channel: VsChannelId, patch: Partial<VsChannelMix>) => {
      updateConfig((prev) => ({
        ...prev,
        mixer: {
          ...prev.mixer,
          [channel]: {
            ...prev.mixer[channel],
            ...patch,
          },
        },
      }));
    },
    [updateConfig]
  );

  const setLoopSectionId = useCallback((sectionId: string | null) => {
    setLoopSectionIdState(sectionId);
    engineRef.current?.setLoopSection(sectionId);
  }, []);

  const cycleChordDuration = useCallback(
    (seqIndex: number) => {
      updateConfig((prev) => {
        const current =
          prev.chordDurationOverrides[seqIndex] ?? prev.defaultBeatsPerChord;
        const idx = DURATION_CYCLE.indexOf(
          current as (typeof DURATION_CYCLE)[number]
        );
        const nextVal = DURATION_CYCLE[(idx + 1) % DURATION_CYCLE.length];
        const nextOverrides = { ...prev.chordDurationOverrides };
        if (nextVal === prev.defaultBeatsPerChord) {
          delete nextOverrides[seqIndex];
        } else {
          nextOverrides[seqIndex] = nextVal;
        }
        return { ...prev, chordDurationOverrides: nextOverrides };
      });
    },
    [updateConfig]
  );

  const resetToDefaults = useCallback(() => {
    const genreBase = getDefaultVsConfigForGenre(song.genre);
    const restored = mergeVsConfig(genreBase, effectiveDbPreset, null);
    setConfig(restored);
    setHasLocalOverride(false);
    setLoopSectionIdState(null);
    saveSongMemory(song.id, { vsConfig: undefined });
    engineRef.current?.setConfig(restored);
  }, [song.id, song.genre, effectiveDbPreset]);

  const savePresetToDatabase = useCallback(async () => {
    setIsSavingDb(true);
    setDbSaveFeedback(null);
    try {
      const preset = toSongVsPreset(config);
      const res = await fetch(`/api/songs/${encodeURIComponent(song.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vs_config: preset }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Não foi possível salvar no banco.");
      }
      setDbPresetOverride(preset);
      setDbSaveFeedback({
        type: "ok",
        message: "Padrão salvo na música!",
      });
    } catch (err) {
      setDbSaveFeedback({
        type: "error",
        message:
          err instanceof Error
            ? err.message
            : "Erro ao salvar padrão no banco.",
      });
    } finally {
      setIsSavingDb(false);
    }
  }, [config, song.id]);

  return {
    isEnabled,
    isPlaying: playback.isPlaying,
    isStarting,
    isCountingIn: playback.isCountingIn,
    countInBeat: playback.countInBeat,
    currentBeat: playback.currentBeat,
    currentBar: playback.currentBar,
    activeChordIndex: playback.activeChordIndex,
    config,
    timeline,
    loopSectionId,
    editDurationsMode,
    customizerOpen,
    hasDbPreset: Boolean(effectiveDbPreset),
    hasLocalOverride,
    isSavingDb,
    dbSaveFeedback,
    error,
    enableVs,
    disableVs,
    toggleVs,
    play,
    pause,
    stop,
    togglePlay,
    seekToChord,
    setBpm,
    stepBpm,
    tapTempo,
    setStyleId,
    setLevel,
    setTimeSignature,
    setCountInBars,
    setSubdivision,
    setSwing,
    setDefaultBeatsPerChord,
    setCompingInstrument,
    setVoiceGuideEnabled,
    updateChannelMix,
    setLoopSectionId,
    setEditDurationsMode,
    setCustomizerOpen,
    cycleChordDuration,
    resetToDefaults,
    savePresetToDatabase,
  };
}
