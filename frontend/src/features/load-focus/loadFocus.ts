import type {
  IntensityDistribution,
  LoadFocusCorridorDto,
  LoadFocusResponseDto,
  LoadFocusWindowDto,
} from '../../api/generated/types.gen';

/** One Seiler zone's row in a Load Focus window: its share, its target corridor, and whether it is inside. */
export interface ZoneRow {
  readonly zone: 1 | 2 | 3;
  readonly name: string;
  readonly seconds: number;
  /** Share of the window's zoned time, 0–1; null without zoned time. */
  readonly share: number | null;
  readonly corridor: LoadFocusCorridorDto | undefined;
  readonly inCorridor: boolean;
}

const ZONE_NAMES = { 1: 'Easy', 2: 'Threshold', 3: 'High' } as const;

/** Display names of each **Intensity Distribution**, as GLOSSARY.md spells them. */
export const DISTRIBUTION_LABELS: Record<IntensityDistribution, string> = {
  POLARIZED: 'Polarized',
  PYRAMIDAL: 'Pyramidal',
  THRESHOLD_HEAVY: 'Threshold-heavy',
};

/** The three zone rows of [window], each against its corridor from [corridors]. */
export function zoneRows(
  window: LoadFocusWindowDto,
  corridors: readonly LoadFocusCorridorDto[],
): ZoneRow[] {
  const zones = [
    [1, window.zone1Seconds, window.zone1Share],
    [2, window.zone2Seconds, window.zone2Share],
    [3, window.zone3Seconds, window.zone3Share],
  ] as const;
  return zones.map(([zone, seconds, share]) => {
    const corridor = corridors.find((c) => c.zone === zone);
    return {
      zone,
      name: ZONE_NAMES[zone],
      seconds,
      share,
      corridor,
      inCorridor:
        share !== null &&
        corridor !== undefined &&
        // Compared as shown (whole percents), so 85.4% reads as inside an 85% upper bound.
        Math.round(share * 100) >= Math.round(corridor.lowerShare * 100) &&
        Math.round(share * 100) <= Math.round(corridor.upperShare * 100),
    };
  });
}

/** A share as a whole percent, such as "80%"; a dash without one. */
export function formatShare(share: number | null): string {
  return share === null ? '–' : `${Math.round(share * 100)}%`;
}

/** A corridor as "75–85%", or "≤5%" when it starts at zero. */
export function formatCorridor(corridor: LoadFocusCorridorDto): string {
  const upper = Math.round(corridor.upperShare * 100);
  if (corridor.lowerShare === 0) return `≤${upper}%`;
  return `${Math.round(corridor.lowerShare * 100)}–${upper}%`;
}

/** Zoned time as hours and minutes, such as "4 h 05 min" or "45 min". */
export function formatZonedTime(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} min`;
  return `${hours} h ${String(rest).padStart(2, '0')} min`;
}

/** The window's total zoned time in seconds. */
export function zonedSeconds(window: LoadFocusWindowDto): number {
  return window.zone1Seconds + window.zone2Seconds + window.zone3Seconds;
}

/** Whether [row]'s share, as shown in whole percents, is above or below its corridor; `null` inside it. */
export function corridorMiss(row: ZoneRow): 'above' | 'below' | null {
  if (row.share === null || row.corridor === undefined || row.inCorridor) return null;
  return Math.round(row.share * 100) > Math.round(row.corridor.upperShare * 100)
    ? 'above'
    : 'below';
}

const MORE_HIGH_INTENSITY = 'Add one high-intensity session a week if you want speed.';

/**
 * The panel's insight (L2): one sentence on the latest 28-day window against the target corridors, or
 * `null` without zoned running, which the empty state explains. Too much zone 2 comes first, as the most
 * common mistake; then zone 3 below or above its corridor; otherwise the mix is close to the target.
 */
export function loadFocusInsight(focus: LoadFocusResponseDto): string | null {
  const window = focus.days.at(-1)?.twentyEightDay;
  if (!window) return null;
  const zoned = zonedSeconds(window);
  if (zoned === 0) return null;
  if (zoned < focus.minLabelledSeconds) {
    return `28 days: only ${formatZonedTime(zoned)} of zoned running. A label needs ${formatZonedTime(focus.minLabelledSeconds)}: record more Runs with heart rate or pace.`;
  }
  const [, threshold, high] = zoneRows(window, focus.corridors);
  // A full range, "0–5%", reads more easily in a sentence than the rows' compact "≤5%".
  const against = ({ corridor }: ZoneRow) =>
    corridor
      ? `, against a ${Math.round(corridor.lowerShare * 100)}–${Math.round(corridor.upperShare * 100)}% target`
      : '';
  if (threshold && corridorMiss(threshold) === 'above') {
    return `28 days: ${formatShare(threshold.share)} of your time is at threshold${against(threshold)}. Slow your easy runs down.`;
  }
  if (high && corridorMiss(high) === 'below') {
    return Math.round((high.share ?? 0) * 100) === 0
      ? `28 days: almost all easy running. ${MORE_HIGH_INTENSITY}`
      : `28 days: ${formatShare(high.share)} of your time is high intensity${against(high)}. ${MORE_HIGH_INTENSITY}`;
  }
  if (high && corridorMiss(high) === 'above') {
    return `28 days: ${formatShare(high.share)} of your time is high intensity${against(high)}. Keep more of your running easy.`;
  }
  const mix = window.distribution
    ? `${DISTRIBUTION_LABELS[window.distribution].toLowerCase()} `
    : '';
  return `28 days: a ${mix}mix, close to the target.`;
}
