import type { PmcDayDto } from '../../api/generated/types.gen';
import { ACWR_CORRIDOR, type FormZoneId, formZoneOf } from './formZones';

/** Days without Training Load from which the insight speaks of the lapse rather than of Form. */
const LAPSE_DAYS = 7;

/** What Form in each **Form Zone** means today, after "Form -18.0 (Optimal): ". */
const ZONE_READINGS: Readonly<Record<FormZoneId, string>> = {
  'high-risk': 'you’re carrying a lot of fatigue. Consider easier days.',
  optimal: 'a productive training block. Fitness is building.',
  grey: 'you’re neither building Fitness hard nor resting.',
  fresh: 'well rested. A good window to race.',
  transition: 'very rested. Fitness fades if this lasts for weeks.',
};

/**
 * The L2 insight of the **Performance Management Chart**: one sentence reading the athlete's latest day.
 * `recentDays` is the series up to and including `day`, oldest first. The first match wins: a week or more
 * without Training Load, then an ACWR above the ACWR Corridor, then Form by its **Form Zone**.
 */
export function pmcInsight(day: PmcDayDto, recentDays: readonly PmcDayDto[]): string {
  let unloaded = 0;
  while (unloaded < recentDays.length && recentDays.at(-1 - unloaded)!.trainingLoad === 0) {
    unloaded++;
  }
  if (unloaded >= LAPSE_DAYS) {
    return `No Training Load in the last ${unloaded} days: Fitness is slowly falling.`;
  }
  if (day.acwr != null && day.acwr > ACWR_CORRIDOR.max) {
    return `Load this week is ${day.acwr.toFixed(2)}× your recent average: you’re ramping up faster than usual.`;
  }
  const zone = formZoneOf(day.tsb);
  return `Form ${day.tsb.toFixed(1)} (${zone.label}): ${ZONE_READINGS[zone.id]}`;
}
