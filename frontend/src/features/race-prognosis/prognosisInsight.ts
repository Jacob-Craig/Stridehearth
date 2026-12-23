/**
 * The **Race Prognosis** card's insight (L2 of docs/ux/explainer-copy.md): one sentence from the athlete's
 * own prognosis that says what limits it or why it is missing.
 */
import type { RacePrognosisResponseDto } from '../../api/generated/types.gen';
import { formatDate } from '../../lib/format';

const FIVE_K_METERS = 5000;
const MARATHON_METERS = 42195;
/** The endurance penalty of a Marathon at 0% Marathon Shape (GLOSSARY.md, Race Prognosis). */
const MAX_PENALTY = 0.2;
/** The days an Effective VO2max, and so a prognosis, averages over (GLOSSARY.md). */
const WINDOW_DAYS = 30;
/** Below this Marathon Shape the insight names the marathon's penalty. */
const LOW_MARATHON_SHAPE_PCT = 70;

/**
 * GLOSSARY.md's Race Prognosis endurance penalty: 1 + 0.20 · (distance − 5 km) / 37.195 km ·
 * (1 − Marathon Shape / 100), so nothing for the 5K and up to 1.2 for the Marathon.
 */
export function enduranceFactor(meters: number, marathonShapePct: number): number {
  const reach = (meters - FIVE_K_METERS) / (MARATHON_METERS - FIVE_K_METERS);
  return 1 + MAX_PENALTY * reach * (1 - marathonShapePct / 100);
}

/**
 * Whether a Run on `runDay` is too old to be behind a missing prognosis whose last day was `lastDay`: that
 * day was the last to have a qualifying Run in its 30 days, so a Run up to 29 days before it may well have
 * counted. Only a later Run is known to have no VO2max Estimate. Both are local dates (`2026-03-01`).
 */
export function hasAgedOut(runDay: string, lastDay: string): boolean {
  const daysBefore = (Date.parse(lastDay) - Date.parse(runDay)) / 86_400_000;
  return daysBefore >= WINDOW_DAYS - 1;
}

export type PrognosisInsight =
  | {
      readonly kind: 'penalty';
      readonly text: string;
      /** The marathon's endurance penalty, in whole percent. */
      readonly penaltyPct: number;
      /** Marathon Shape as the card shows it, in whole percent. */
      readonly marathonShapePct: number;
    }
  | { readonly kind: 'current'; readonly text: string }
  /** No prognosis today, but one on `lastDay`. */
  | { readonly kind: 'stale'; readonly text: string; readonly lastDay: string }
  | { readonly kind: 'none'; readonly text: string };

export function prognosisInsight(prognosis: RacePrognosisResponseDto): PrognosisInsight {
  const { current, days } = prognosis;
  if (current === null) {
    const lastDay = days.at(-1)?.day;
    return lastDay === undefined
      ? {
          kind: 'none',
          text: 'No prognosis yet: it needs your Max HR and Resting HR, then one qualifying run.',
        }
      : {
          kind: 'stale',
          lastDay,
          text: `No prognosis since ${formatDate(lastDay)}: none of your runs in the last 30 days had a VO2max Estimate.`,
        };
  }
  if (current.marathonShapePct < LOW_MARATHON_SHAPE_PCT) {
    const penaltyPct = Math.round(
      (enduranceFactor(MARATHON_METERS, current.marathonShapePct) - 1) * 100,
    );
    const marathonShapePct = Math.round(current.marathonShapePct);
    return {
      kind: 'penalty',
      penaltyPct,
      marathonShapePct,
      text: `Your marathon time includes a +${penaltyPct}% endurance penalty because Marathon Shape is ${marathonShapePct}%; more weekly distance and long runs bring it down.`,
    };
  }
  return { kind: 'current', text: 'Based on your fitness over the last 30 days.' };
}
