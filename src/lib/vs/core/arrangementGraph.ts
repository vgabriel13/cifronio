import type { VsTimeline } from "@/lib/vs/types";
import { DEFAULT_PPQ } from "@/lib/vs/core/temporalCore";

export type ArrangementSectionType =
  | "intro"
  | "verso"
  | "pre_refrao"
  | "refrao"
  | "solo"
  | "ponte"
  | "final"
  | "interludio";

export interface ArrangementNode {
  id: string;
  type: ArrangementSectionType;
  label: string;
  startTick: number;
  endTick: number;
  energy: number;
  loopable: boolean;
  exitQuantize: "bar" | "beat";
  nextSectionId: string | null;
}

export interface VoiceGuideCue {
  /** Absolute tick where the cue should be spoken (leadBars before target section). */
  triggerTick: number;
  /** Absolute tick where the announced section begins. */
  targetTick: number;
  targetSectionId: string;
  text: string;
}

export function classifySectionType(label: string): ArrangementSectionType {
  const lower = label.trim().toLowerCase();
  if (/pr[eé][\s-]?refr[aã]o|pre[\s-]?chorus|subida/.test(lower)) {
    return "pre_refrao";
  }
  if (/refr[aã]o|chorus/.test(lower)) return "refrao";
  if (/solo/.test(lower)) return "solo";
  if (/ponte|bridge/.test(lower)) return "ponte";
  if (/interl[uú]dio/.test(lower)) return "interludio";
  if (/intro/.test(lower)) return "intro";
  if (/final|outro|coda/.test(lower)) return "final";
  return "verso";
}

function buildAnnouncementText(type: ArrangementSectionType, label: string): string {
  switch (type) {
    case "refrao":
      return "Refrão em 1, 2, 3, 4";
    case "solo":
      return "Solo em 1, 2, 3, 4";
    case "ponte":
      return "Ponte em 1, 2, 3, 4";
    case "pre_refrao":
      return "Pré-refrão em 1, 2, 3, 4";
    case "final":
      return "Final";
    case "intro":
      return "Intro";
    case "interludio":
      return "Interlúdio";
    default:
      return label.length <= 18 ? `${label} em 1, 2, 3, 4` : "Verso em 1, 2, 3, 4";
  }
}

/**
 * Models the song's sections as a playable graph with loopability,
 * exit quantization, and transitions.
 */
export function buildArrangementGraph(
  timeline: VsTimeline,
  ppq = DEFAULT_PPQ
): ArrangementNode[] {
  return timeline.sections.map((sec, idx) => {
    const type = classifySectionType(sec.label);
    const next = timeline.sections[idx + 1] ?? null;
    return {
      id: sec.id,
      type,
      label: sec.label,
      startTick: Math.round(sec.startBeat * ppq),
      endTick: Math.round(sec.endBeat * ppq),
      energy: sec.energy,
      loopable: type === "refrao" || type === "solo" || type === "intro",
      exitQuantize: "bar",
      nextSectionId: next?.id ?? null,
    };
  });
}

/**
 * Generates voice guide cues `leadBars` before each relevant section transition.
 */
export function buildVoiceGuideCues(
  nodes: ArrangementNode[],
  ticksPerBar: number,
  leadBars = 1
): VoiceGuideCue[] {
  const cues: VoiceGuideCue[] = [];
  const leadTicks = Math.max(0, Math.round(leadBars * ticksPerBar));

  for (let i = 1; i < nodes.length; i++) {
    const node = nodes[i];
    const prev = nodes[i - 1];
    // Skip redundant announcements if consecutive sections share identical non-climax labels
    if (prev.label.toLowerCase() === node.label.toLowerCase() && node.type !== "refrao") {
      continue;
    }
    const triggerTick = Math.max(0, node.startTick - leadTicks);
    cues.push({
      triggerTick,
      targetTick: node.startTick,
      targetSectionId: node.id,
      text: buildAnnouncementText(node.type, node.label),
    });
  }

  return cues;
}
