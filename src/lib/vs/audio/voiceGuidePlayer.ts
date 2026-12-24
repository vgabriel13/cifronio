/**
 * Lightweight pt-BR Voice Guide player for section cues ("Refrão em 1, 2, 3, 4")
 * and live key changes ("Sobe meio tom"). Uses the browser's built-in
 * SpeechSynthesis API (0 KB audio download) and fails silently if unavailable.
 */
export class VoiceGuidePlayer {
  private enabled = true;
  private lastCueKey: string | null = null;

  public setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.cancel();
    }
  }

  public reset(): void {
    this.lastCueKey = null;
    this.cancel();
  }

  public speak(text: string, dedupeKey?: string): void {
    if (!this.enabled) return;
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    if (dedupeKey && dedupeKey === this.lastCueKey) return;
    if (dedupeKey) this.lastCueKey = dedupeKey;

    try {
      const synth = window.speechSynthesis;
      synth.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "pt-BR";
      utterance.rate = 1.15;
      utterance.pitch = 1.0;
      utterance.volume = 0.9;
      synth.speak(utterance);
    } catch {
      // Ignore speech synthesis restrictions in headless/locked browsers
    }
  }

  public announceKeyChange(deltaSemitones: number): void {
    if (deltaSemitones === 0) return;
    const abs = Math.abs(deltaSemitones);
    const dir = deltaSemitones > 0 ? "Sobe" : "Desce";
    const unit = abs === 1 ? "meio tom" : abs === 2 ? "um tom" : `${abs} semitons`;
    this.speak(`${dir} ${unit}`);
  }

  public cancel(): void {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }
}
