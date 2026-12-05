"use client";

import { useEffect, useState } from "react";

export type ViewportTier = "xs" | "sm" | "md" | "lg";

export interface ViewportProfile {
  width: number;
  tier: ViewportTier;
  recommendedFontSizePx: number;
  label: string;
}

export function classifyViewport(width: number): ViewportProfile {
  if (width < 360) {
    return {
      width,
      tier: "xs",
      recommendedFontSizePx: 13,
      label: "Compacto",
    };
  }
  if (width < 430) {
    return {
      width,
      tier: "sm",
      recommendedFontSizePx: 14,
      label: "Celular",
    };
  }
  if (width < 768) {
    return {
      width,
      tier: "md",
      recommendedFontSizePx: 15,
      label: "Mobile Grande",
    };
  }
  return {
    width,
    tier: "lg",
    recommendedFontSizePx: 16,
    label: "Tablet / Desktop",
  };
}

export function useViewportProfile(): ViewportProfile {
  const [profile, setProfile] = useState<ViewportProfile>(() =>
    classifyViewport(390)
  );

  useEffect(() => {
    const update = () => {
      setProfile(classifyViewport(window.innerWidth));
    };

    update();
    window.addEventListener("resize", update, { passive: true });
    window.addEventListener("orientationchange", update, { passive: true });
    window.visualViewport?.addEventListener("resize", update, { passive: true });

    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
      window.visualViewport?.removeEventListener("resize", update);
    };
  }, []);

  return profile;
}
