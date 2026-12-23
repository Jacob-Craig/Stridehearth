/**
 * The **Form Zones** shaded behind Form (TSB) on the **Performance Management Chart**, and the **ACWR
 * Corridor** shaded behind the Acute:Chronic Workload Ratio. Pure constants, shared by the chart, its
 * readout and its explainer so the shading, the zone name and the copy can never disagree.
 */

export type FormZoneId = 'high-risk' | 'optimal' | 'grey' | 'fresh' | 'transition';

export interface FormZone {
  readonly id: FormZoneId;
  readonly label: string;
  /** Inclusive lower bound of Form. */
  readonly min: number;
  /** Exclusive upper bound of Form. */
  readonly max: number;
  /** What a Form in this zone means for training, in one plain line. */
  readonly meaning: string;
}

/** Half-open bands `[min, max)` from the lowest Form to the highest, with no gaps or overlaps. */
export const FORM_ZONES: readonly FormZone[] = [
  {
    id: 'high-risk',
    label: 'High Risk',
    min: Number.NEGATIVE_INFINITY,
    max: -30,
    meaning: 'Carrying a lot of fatigue. Add easy days.',
  },
  {
    id: 'optimal',
    label: 'Optimal',
    min: -30,
    max: -10,
    meaning: 'A productive training block. Fitness is building.',
  },
  {
    id: 'grey',
    label: 'Grey',
    min: -10,
    max: 5,
    meaning: 'Neither building Fitness hard nor resting.',
  },
  {
    id: 'fresh',
    label: 'Fresh',
    min: 5,
    max: 25,
    meaning: 'Well rested. A good window to race.',
  },
  {
    id: 'transition',
    label: 'Transition',
    min: 25,
    max: Number.POSITIVE_INFINITY,
    meaning: 'Very rested. Fitness fades if this lasts for weeks.',
  },
];

/** The **Form Zone** a Form (TSB) value falls in. */
export function formZoneOf(tsb: number): FormZone {
  return FORM_ZONES.find((zone) => tsb >= zone.min && tsb < zone.max) ?? FORM_ZONES[0]!;
}

/** A zone's range of Form in words, such as "-30 up to -10": each boundary belongs to the zone above. */
export function formatZoneRange(zone: FormZone): string {
  if (!Number.isFinite(zone.min)) return `below ${zone.max}`;
  if (!Number.isFinite(zone.max)) return `${zone.min} and above`;
  return `${zone.min} up to ${zone.max}`;
}

/** The ACWR range, both ends inclusive, in which load is rising no faster than the athlete is adapted to. */
export const ACWR_CORRIDOR = { min: 0.8, max: 1.3 } as const;

/** The ACWR Corridor as the chart labels it: "0.80–1.30". */
export const ACWR_CORRIDOR_LABEL = `${ACWR_CORRIDOR.min.toFixed(2)}–${ACWR_CORRIDOR.max.toFixed(2)}`;
