import type { PmcDayDto } from '../../api/generated/types.gen';

/**
 * Why a **Performance Management Chart** value is withheld on a day. The API sends only `null`, so the
 * reason is derived here by GLOSSARY.md's rules (as `PmcCalculator` applies them): ACWR is withheld for the
 * first 34 days after the first scored day and when its chronic window holds no load; Monotony, and with it
 * Strain, for the first 6 days and for a week of equal loads.
 */

/** Days before a day that ACWR's chronic window reaches back to: 7 + 28 − 1. */
const ACWR_LOOKBACK_DAYS = 34;
/** Days before a day that the week of Monotony reaches back to. */
const MONOTONY_LOOKBACK_DAYS = 6;

const DAY_MS = 86_400_000;

/** Whole calendar days from `firstDay` to `date`, both ISO dates. */
function daysSince(firstDay: string, date: string): number {
  return Math.round(
    (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${firstDay}T00:00:00Z`)) / DAY_MS,
  );
}

/** Why `day` has no ACWR, or null when it has one. `firstDay` is the athlete's first scored day. */
export function acwrWithheldReason(day: PmcDayDto, firstDay: string): string | null {
  if (day.acwr != null) return null;
  return daysSince(firstDay, day.date) < ACWR_LOOKBACK_DAYS
    ? 'Needs 5 weeks of training history.'
    : 'No load in the 4 weeks before last week.';
}

/** Why `day` has no Monotony, and so no Strain, or null when it has one. */
export function monotonyWithheldReason(day: PmcDayDto, firstDay: string): string | null {
  if (day.monotony != null) return null;
  return daysSince(firstDay, day.date) < MONOTONY_LOOKBACK_DAYS
    ? 'Needs a week of history.'
    : 'Undefined when every day of the week had the same load.';
}
