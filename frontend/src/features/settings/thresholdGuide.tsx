import type { ThresholdKind } from '../../api/generated/types.gen';
import type { Explainer } from '../explainers/explainer';
import { Term } from '../explainers/Term';
import type { TermId } from '../explainers/terms';

/** What one kind of Threshold is, how an athlete can measure it, and what it lets Stridehearth work out. */
export interface ThresholdGuide {
  readonly label: string;
  /** The `Term` that defines it. */
  readonly termId: TermId;
  /** At most 20 words. */
  readonly whatItIs: string;
  /** A common field test, not a lab protocol; at most 30 words. */
  readonly howToMeasure: string;
  /**
   * What it unlocks, checked against the code: Training Load Methods in `TrainingLoadCalculator`, Zones in
   * `Zones`, Load Focus in GLOSSARY.md's Polarized Load Focus, VO2max in GLOSSARY.md's VO2max Estimate.
   * Shown as plain text, so a term a runner may not know carries a short gloss in brackets.
   */
  readonly unlocks: readonly string[];
  /** Another Threshold it unlocks them only together with. */
  readonly together?: ThresholdKind;
}

export const THRESHOLD_GUIDE: Readonly<Record<ThresholdKind, ThresholdGuide>> = {
  // VO2max Estimate needs both heart-rate Thresholds; Effective VO2max, and so Race Prognosis, needs the
  // estimates. HRSS needs resting and max heart rate (TrainingLoadCalculator).
  MAX_HR: {
    label: 'Max HR',
    termId: 'max-hr',
    whatItIs: 'The highest heart rate you can reach.',
    howToMeasure:
      'The highest reading at the end of a hard race or uphill repeats. Age formulas are often wrong by 10 or more bpm.',
    unlocks: [
      'VO2max (aerobic fitness)',
      'Race Prognosis (predicted race times)',
      'heart-rate Training Load',
    ],
    together: 'RESTING_HR',
  },
  RESTING_HR: {
    label: 'Resting HR',
    termId: 'resting-hr',
    whatItIs: 'Your heart rate fully at rest.',
    howToMeasure:
      'Lie still when you wake, before getting up, and read your heart rate. Average a few mornings.',
    unlocks: [
      'VO2max (aerobic fitness)',
      'Race Prognosis (predicted race times)',
      'heart-rate Training Load',
    ],
    together: 'MAX_HR',
  },
  // Heart-rate Zones are percentages of LTHR. HRSS does not need it (it takes LTHR as 85% of heart-rate
  // reserve without one), so only the explainer's L3 says LTHR makes heart-rate Training Load more exact.
  LTHR: {
    label: 'LTHR',
    termId: 'lthr',
    whatItIs:
      'Lactate-threshold heart rate: the highest heart rate you can hold for about an hour.',
    howToMeasure:
      'Run 30 minutes alone, as hard as you can evenly. Your average heart rate over the last 20 minutes is close to your LTHR.',
    unlocks: ['heart-rate Zones', 'Load Focus by heart rate'],
  },
  // Pace Zones are percentages of threshold pace; rTSS needs it; Critical Speed proposes it.
  THRESHOLD_PACE: {
    label: 'Threshold pace',
    termId: 'threshold-pace',
    whatItIs: 'The pace you could race for about an hour.',
    howToMeasure:
      'Use a recent 10K to Half Marathon race pace, or a 30-minute time trial. Stridehearth suggests one from your Critical Speed.',
    unlocks: ['pace Zones', 'pace Training Load', 'Load Focus by pace'],
  },
  // RSS needs a power stream and critical power; a Critical Power fit proposes it.
  CRITICAL_POWER: {
    label: 'Critical power',
    termId: 'cp',
    whatItIs: 'The running power, in watts, you can hold without steadily tiring.',
    howToMeasure:
      'Needs a running power meter. Stridehearth suggests one from your best power efforts.',
    unlocks: ['power Training Load'],
  },
};

/** "a", "a and b", "a, b and c". */
function listOf(items: readonly string[]): string {
  return items.length < 2
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** What an unset Threshold would unlock, such as "Not set: unlocks pace Zones, … and Load Focus by pace." */
export function unsetText(kind: ThresholdKind): string {
  const guide = THRESHOLD_GUIDE[kind];
  const together = guide.together ? `, with ${THRESHOLD_GUIDE[guide.together].label}` : '';
  return `Not set: unlocks ${listOf(guide.unlocks)}${together}.`;
}

/** The **Threshold** explainer of the Settings Thresholds card; copy follows GLOSSARY.md's Threshold. */
export const thresholdsExplainer: Explainer = {
  id: 'thresholds',
  title: 'Thresholds',
  subtitle: 'What your Zones, Training Load and aerobic fitness (VO2max) are measured against.',
  whatItShows: (
    <p>
      Five values about your body, each in force from its date. Heart rates are personal, not
      scores: a higher one is not fitter. A faster threshold pace or a higher critical power is.
    </p>
  ),
  howToRead: (
    <ul>
      <li>
        <Term id="max-hr" /> and <Term id="resting-hr" />: <Term id="vo2max" />, Race Prognosis
        (predicted race times) and heart-rate Training Load.
      </li>
      <li>
        <Term id="lthr" />: heart-rate Zones, heart-rate Load Focus (your easy-to-hard mix), a more
        exact heart-rate Training Load.
      </li>
      <li>
        <Term id="threshold-pace">Threshold pace</Term>: pace Zones, pace Training Load and Load
        Focus by pace.
      </li>
      <li>
        <Term id="cp">Critical power</Term>: Training Load from a running power meter.
      </li>
    </ul>
  ),
  whatToDo: (
    <p>
      Start with LTHR or Threshold pace so your Zones appear. The hints in Settings are common field
      tests, not lab tests: a close value is fine. Update one after a race, or accept a suggestion.
    </p>
  ),
  whatItNeeds: (
    <p>A heart-rate monitor for the heart rates, and a running power meter for critical power.</p>
  ),
  terms: ['max-hr', 'resting-hr', 'vo2max', 'lthr', 'threshold-pace', 'cp'],
};

/**
 * What each of Friel's five running Zones is for, Z1 first. Friel names them recovery, aerobic, tempo,
 * sub-threshold and above threshold. Heart-rate Z4 ends at LTHR but pace Z4 a little past threshold pace, so
 * it is "close to threshold" for both.
 */
export const ZONE_PURPOSES: readonly string[] = [
  'recovery',
  'aerobic endurance (most easy running)',
  'tempo',
  'close to threshold',
  'hard intervals',
];
