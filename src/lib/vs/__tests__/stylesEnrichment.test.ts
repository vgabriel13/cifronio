import { describe, expect, it } from "vitest";
import {
  VS_STYLES,
  buildEnrichedVsPreset,
  getStyleById,
  normalizeDetectedBpm,
  selectStyleForGenreAndBpm,
} from "@/lib/vs/styles";
import { validateVsConfig } from "@/lib/security/validation";

describe("styles library & batch enrichment helpers", () => {
  it("provides 15 procedural substyles and keeps legacy samba_pagode alias", () => {
    expect(VS_STYLES.length).toBe(15);
    expect(getStyleById("samba_pagode").id).toBe("samba_raiz");
    expect(getStyleById("unknown_style").id).toBe("pop_rock");
  });

  it("selects Brazilian substyles based on genre and BPM", () => {
    expect(selectStyleForGenreAndBpm("Pagode", 86).id).toBe("pagode_romantico");
    expect(selectStyleForGenreAndBpm("Samba", 102).id).toBe("samba_raiz");
    expect(selectStyleForGenreAndBpm("Samba", 132).id).toBe("samba_enredo");

    expect(selectStyleForGenreAndBpm("Sertanejo", 92).id).toBe("sertanejo_balada");
    expect(selectStyleForGenreAndBpm("Sertanejo", 128).id).toBe("sertanejo_universitario");
    expect(selectStyleForGenreAndBpm("Forró", 112).id).toBe("forro_xote");
    expect(selectStyleForGenreAndBpm("Axé", 126).id).toBe("axe_swingueira");
    expect(selectStyleForGenreAndBpm("MPB", 98).id).toBe("mpb_groove");
    expect(selectStyleForGenreAndBpm("MPB", 124).id).toBe("bossa_nova");
    expect(selectStyleForGenreAndBpm("Pop Rock", 68).id).toBe("balada_6_8");
  });

  it("normalizes half-time and double-time BPM readings per genre", () => {
    expect(normalizeDetectedBpm(0, "Samba")).toBeNull();
    expect(normalizeDetectedBpm(-10, "Rock")).toBeNull();
    expect(normalizeDetectedBpm(196, "Samba")).toBe(98);
    expect(normalizeDetectedBpm(50, "Forró")).toBe(100);
  });

  it("builds valid presets accepted by validateVsConfig", () => {
    const preset = buildEnrichedVsPreset("Samba", 196);
    expect(preset.styleId).toBe("samba_raiz");
    expect(preset.bpm).toBe(98);

    const validation = validateVsConfig(preset);
    expect(validation.ok).toBe(true);
  });
});
