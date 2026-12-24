export interface HumanizedNoteParams {
  velocity: number;
  timingOffsetSec: number;
}

/**
 * Applies subtle velocity dynamics scaled by section energy and slight
 * micro-timing jitter (±maxTimingJitterSec) so synthesized grooves feel alive.
 */
export function humanizeNote(
  baseVelocity: number,
  energy: number,
  maxTimingJitterSec = 0.006,
  rng: () => number = Math.random
): HumanizedNoteParams {
  const clampedEnergy = Math.max(0.2, Math.min(1, energy));
  const energyFactor = 0.68 + clampedEnergy * 0.36; // 0.75..1.04
  const velocityJitter = (rng() * 2 - 1) * 0.06;
  const velocity = Math.max(
    0.08,
    Math.min(1, baseVelocity * energyFactor + velocityJitter)
  );
  const timingOffsetSec = (rng() * 2 - 1) * Math.max(0, maxTimingJitterSec);

  return { velocity, timingOffsetSec };
}
