import type { ContentBlock } from "@/lib/types";

/**
 * Serializes structured `ContentBlock[]` back into plain text compatible with
 * `parseRawCifraText`, preserving section headers, chord-only lines, and
 * character-aligned chords above lyrics.
 */
export function serializeContentBlocksToRawText(blocks: ContentBlock[]): string {
  const lines: string[] = [];

  for (const block of blocks) {
    if (block.type === "section") {
      if (lines.length > 0 && lines[lines.length - 1] !== "") {
        lines.push("");
      }
      lines.push(`[${block.label}]`);
      continue;
    }

    if (block.type === "chords_only") {
      lines.push(block.chords.join("  "));
      continue;
    }

    if (block.type === "lyric_line") {
      if (block.chords.length > 0) {
        const sorted = [...block.chords].sort((a, b) => a.charIndex - b.charIndex);
        let chordLine = "";
        for (const item of sorted) {
          const targetIdx = Math.max(0, item.charIndex);
          if (chordLine.length < targetIdx) {
            chordLine += " ".repeat(targetIdx - chordLine.length);
          } else if (chordLine.length > 0 && !chordLine.endsWith(" ")) {
            chordLine += " ";
          }
          chordLine += item.chord;
        }
        lines.push(chordLine);
      }
      lines.push(block.lyric);
    }
  }

  return lines.join("\n").trim();
}
