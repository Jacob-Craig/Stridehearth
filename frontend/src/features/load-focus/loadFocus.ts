import type {
  IntensityDistribution,
  LoadFocusCorridorDto,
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
