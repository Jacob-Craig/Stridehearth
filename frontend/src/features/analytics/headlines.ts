import type {
  CriticalSpeedResponseDto,
  IntensityDistribution,
  LoadFocusResponseDto,
  PmcResponseDto,
  RacePrognosisResponseDto,
} from '../../api/generated/types.gen';
import { zonedSeconds } from '../load-focus/loadFocus';
import { type FormZone, formZoneOf } from '../pmc/formZones';

/**
 * The single figures the Dashboard's headline tiles show, read from the responses the Analytics charts
 * already use: no endpoint of their own. Each is either the figure or the reason there is none, so a tile
 * can always say why it is empty.
 */

/** How many days back Fitness's trend is measured over. */
export const FITNESS_TREND_DAYS = 7;

export type FormHeadline =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'today';
      readonly form: number;
      readonly zone: FormZone;
      readonly fitness: number;
      /** Fitness today less Fitness {@link FITNESS_TREND_DAYS} days ago; null with fewer days than that. */
      readonly fitnessChange: number | null;
    };

/** The latest PMC day's Form and Form Zone, and Fitness with its change over the last week. */
export function formHeadline(pmc: PmcResponseDto): FormHeadline {
  const today = pmc.days.at(-1);
  if (!today) return { kind: 'none' };
  const weekAgo = pmc.days.at(-1 - FITNESS_TREND_DAYS);
  return {
    kind: 'today',
    form: today.tsb,
    zone: formZoneOf(today.tsb),
    fitness: today.ctl,
    fitnessChange: weekAgo ? today.ctl - weekAgo.ctl : null,
  };
}

export type FocusHeadline =
  | {
      readonly kind: 'labelled';
      readonly distribution: IntensityDistribution;
      readonly zonedSeconds: number;
    }
  /** No Run time in any zone over the last 28 days, usually because no Threshold places it. */
  | { readonly kind: 'unzoned' }
  /** Some zoned time, but less than a window needs to be labelled. */
  | { readonly kind: 'too-little'; readonly zonedSeconds: number; readonly minSeconds: number };

/** The 28-day Polarized Load Focus window's Intensity Distribution today, or why it has none. */
export function focusHeadline(focus: LoadFocusResponseDto): FocusHeadline {
  const window = focus.days.at(-1)?.twentyEightDay;
  const zoned = window ? zonedSeconds(window) : 0;
  if (!window || zoned === 0) return { kind: 'unzoned' };
  if (window.distribution === null) {
    return { kind: 'too-little', zonedSeconds: zoned, minSeconds: focus.minLabelledSeconds };
  }
  return { kind: 'labelled', distribution: window.distribution, zonedSeconds: zoned };
}

export type PrognosisHeadline =
  | { readonly kind: 'today'; readonly fiveKSeconds: number; readonly halfSeconds: number }
  /** A prognosis existed, but there is none today: no qualifying run recently. */
  | { readonly kind: 'stale'; readonly lastDay: string }
  | { readonly kind: 'none' };

/** Today's predicted 5K and Half Marathon finish times, or why there are none. */
export function prognosisHeadline(prognosis: RacePrognosisResponseDto): PrognosisHeadline {
  const current = prognosis.current;
  const fiveK = current?.predictions.find((p) => p.distance === 'FIVE_K');
  const half = current?.predictions.find((p) => p.distance === 'HALF_MARATHON');
  if (fiveK && half) {
    return {
      kind: 'today',
      fiveKSeconds: fiveK.predictedSeconds,
      halfSeconds: half.predictedSeconds,
    };
  }
  const lastDay = prognosis.days.at(-1)?.day;
  return lastDay ? { kind: 'stale', lastDay } : { kind: 'none' };
}

export type CriticalSpeedHeadline =
  | {
      readonly kind: 'model';
      /** Critical Speed in m/s. */
      readonly speed: number;
      /** D′ in metres. */
      readonly dPrime: number;
    }
  /** Fewer than 3 Peak Efforts between 2 and 20 minutes in the window. */
  | { readonly kind: 'too-few'; readonly windowDays: number }
  /** Enough efforts, but they do not fit a model, often because some were not all-out. */
  | { readonly kind: 'poor-fit' };

/** Today's running Critical Speed model, or why there is none. */
export function criticalSpeedHeadline(cs: CriticalSpeedResponseDto): CriticalSpeedHeadline {
  const fit = cs.pace;
  if (fit.status === 'MODEL' && fit.criticalValue !== null && fit.reserveCapacity !== null) {
    return { kind: 'model', speed: fit.criticalValue, dPrime: fit.reserveCapacity };
  }
  if (fit.status === 'POOR_FIT' || fit.status === 'NON_PHYSICAL') return { kind: 'poor-fit' };
  return { kind: 'too-few', windowDays: cs.windowDays };
}
