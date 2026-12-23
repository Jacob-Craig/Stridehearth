/**
 * The **Pace-Duration Curve**'s insight (L2): one plain sentence about the athlete's own Critical Speed (or
 * Critical Power) model, or why they have none and what fixes it. Copy follows GLOSSARY.md's Critical Speed,
 * D′, Critical Power and W′; pure, so every branch is unit tested.
 */
import type {
  CriticalSpeedFitDto,
  CriticalSpeedPointDto,
  PeakEffortsResponseDto,
} from '../../api/generated/types.gen';
import { formatPdcValue, type PdcMode } from './paceDurationSeries';

export interface PaceDurationInsight {
  readonly text: string;
  /** Whether the fix is more or harder Runs, so the panel links to Import. */
  readonly needsEfforts: boolean;
}

/** The duration the 90-day and All-Time curves are compared at: the longest the model is fitted to. */
const GAP_AT_SECONDS = 1200;
/** How far, as a share of the All-Time best, the 90-day best must fall short before the insight says so. */
const GAP_THRESHOLD = 0.05;

/**
 * The insight for [mode], or `null` when there is nothing to say: no peaks at all (the empty state explains
 * that) or no fit yet (it is loading or failed, which the panel says itself).
 */
export function paceDurationInsight(
  peaks: PeakEffortsResponseDto,
  fit: CriticalSpeedFitDto | null,
  mode: PdcMode,
): PaceDurationInsight | null {
  const slots = mode === 'pace' ? peaks.pace : peaks.power;
  if (!fit || !slots.some((slot) => slot.allTime)) return null;
  const name = mode === 'pace' ? 'Critical Speed' : 'Critical Power';

  if (fit.status === 'MODEL' && fit.criticalValue !== null) {
    const meaning =
      mode === 'pace'
        ? 'the fastest pace you can hold without steadily tiring'
        : 'the highest power you can hold without steadily tiring';
    const gap = twentyMinuteGap(peaks, mode);
    const gapClause =
      gap === null
        ? ''
        : `, and your recent 20-minute best is ${gap}% ${mode === 'pace' ? 'slower' : 'lower'} than your all-time best`;
    return {
      text: `${name} ${formatPdcValue(mode, fit.criticalValue)}: ${meaning}${gapClause}.`,
      needsEfforts: false,
    };
  }

  const noModel = `No ${name} model yet:`;
  const reason = (() => {
    switch (fit.status) {
      case 'INSUFFICIENT_POINTS':
        // 3 of the 2, 3, 5, 10 and 20 minute bests need a Run of 5 minutes or more: shorter Runs give at most two.
        return `${noModel} it needs a Run of 5 minutes or more, with ${mode === 'pace' ? 'speed' : 'power'} data, in the last 90 days.`;
      case 'POOR_FIT':
        return `${noModel} your 2–20 minute bests of the last 90 days don’t fit one well. Add a few all-out 3–10 minute efforts.`;
      default:
        // The API says only that the fit was not physical; refitting its points tells which rule refused it.
        return fittedSlope(fit.points) > 0
          ? `${noModel} your hardest efforts look like steady runs. Add a few hard 3–10 minute efforts.`
          : `${noModel} your 2–20 minute bests give an impossible ${name} of zero or less. Add hard 3–10 minute efforts.`;
    }
  })();
  return { text: reason, needsEfforts: true };
}

/** The 90-day best at 20 minutes as a whole-percent shortfall of the All-Time one, when more than 5%. */
function twentyMinuteGap(peaks: PeakEffortsResponseDto, mode: PdcMode): number | null {
  const slot = (mode === 'pace' ? peaks.pace : peaks.power).find(
    (s) => s.durationSeconds === GAP_AT_SECONDS,
  );
  if (!slot?.recent || !slot.allTime || slot.allTime.value <= 0) return null;
  const shortfall = 1 - slot.recent.value / slot.allTime.value;
  return shortfall > GAP_THRESHOLD ? Math.round(shortfall * 100) : null;
}

/**
 * The least-squares slope of distance (or work) on time over [points], as the backend's fitter computes it: the
 * Critical Speed (or Power) the fit came to. Zero when the points cannot give one.
 */
function fittedSlope(points: readonly CriticalSpeedPointDto[]): number {
  if (points.length < 2) return 0;
  const t = points.map((p) => p.durationSeconds);
  const d = points.map((p) => p.durationSeconds * p.value);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const tBar = mean(t);
  const dBar = mean(d);
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < t.length; i++) {
    sxx += (t[i]! - tBar) ** 2;
    sxy += (t[i]! - tBar) * (d[i]! - dBar);
  }
  return sxx > 0 ? sxy / sxx : 0;
}
