import { Link } from '@tanstack/react-router';
import type {
  DecouplingUnavailableReason,
  RunMetricsDto,
  TrainingLoadUnavailableReason,
  Vo2MaxUnavailableReason,
} from '../../api/generated/types.gen';
import type { ActivitySport } from '../../lib/format';

/** Why a derived metric is missing, in plain words, and what the athlete can do to get one. */
export interface AbsenceCopy {
  /** "Short cause: detail.", such as "Not steady: pace varied too much." */
  readonly reason: string;
  /** One sentence the athlete can act on. */
  readonly fix: string;
  /** Where the fix is made, when it is a page of the app; the fix then links there. */
  readonly fixAt?: '/settings' | '/activities/import';
}

const HEART_RATE_FIX = 'Wear a heart-rate monitor for the whole Run.';
const PACE_FIX = 'Record Runs with GPS or a foot pod.';

/**
 * Why a Run has no **Aerobic Decoupling** (GLOSSARY.md: at least 30 minutes of Moving Time, a 30-second rolling
 * Grade-Adjusted Pace varying by less than 12%, heart rate on 80% of each half).
 */
export const DECOUPLING_ABSENCE: Readonly<Record<DecouplingUnavailableReason, AbsenceCopy>> = {
  NO_PACE_DATA: { reason: 'No pace: the Run recorded too little moving pace.', fix: PACE_FIX },
  NO_HEART_RATE: {
    reason: 'Too little heart rate: it covers under 80% of your moving time.',
    fix: HEART_RATE_FIX,
  },
  TOO_SHORT: {
    reason: 'Too short: under 30 min of moving time.',
    fix: 'Steady runs of 30 min or more give a value.',
  },
  HEART_RATE_GAP_IN_HALF: {
    reason: 'Heart-rate gap: one half of the Run lost heart rate.',
    fix: 'Check your heart-rate strap fits snugly and is charged.',
  },
  NOT_STEADY: {
    reason: 'Not steady: pace varied too much.',
    fix: 'Steady runs of 30 min or more give a value.',
  },
};

/**
 * Why a Run has no **VO2max Estimate** (GLOSSARY.md). Each of these makes a Run count for nothing in Effective
 * VO2max, so Race Prognosis does not move with it.
 */
export const VO2MAX_ABSENCE: Readonly<Record<Vo2MaxUnavailableReason, AbsenceCopy>> = {
  NO_ACTIVITY_DETAILS: {
    reason: 'No recorded data: this Run was logged by hand.',
    fix: 'Import Runs from your watch’s files to get an estimate.',
    fixAt: '/activities/import',
  },
  NO_PACE_DATA: { reason: 'No pace: the Run has no moving pace.', fix: PACE_FIX },
  NO_HEART_RATE_THRESHOLDS: {
    reason: 'No heart-rate Thresholds: Max and Resting HR are missing or under 20 bpm apart.',
    fix: 'Add Max and Resting HR in Settings.',
    fixAt: '/settings',
  },
  NO_HEART_RATE: {
    reason: 'Too little heart rate: it covers under 80% of your moving time.',
    fix: HEART_RATE_FIX,
  },
  TOO_SHORT: {
    reason: 'Too short: under 20 min of moving time.',
    fix: 'Steady runs of 20 min or more give a value.',
  },
  TOO_HILLY: {
    reason: 'Too hilly: more than 20 m of climb per km.',
    fix: 'Flatter steady runs give a value.',
  },
  NOT_STEADY: {
    reason: 'Not steady: pace varied too much.',
    fix: 'Steady runs of 20 min or more give a value.',
  },
  INTENSITY_TOO_LOW: {
    reason: 'Too easy: heart rate stayed under halfway from Resting to Max HR.',
    fix: 'Steady runs at a moderate effort give a value.',
  },
  TOO_FEW_SEGMENTS: {
    reason: 'Too little steady running: under 10 usable minutes.',
    fix: 'Longer steady runs at a moderate effort give a value.',
  },
  OUT_OF_RANGE: {
    reason: 'Implausible: the estimate fell outside 20–90 ml/kg/min.',
    fix: 'Check your Max and Resting HR in Settings.',
    fixAt: '/settings',
  },
};

/**
 * Why an Activity has no **Training Load** (GLOSSARY.md: no Activity Details, no usable stream, a missing Threshold,
 * or heart-rate Thresholds that contradict each other).
 */
export const TRAINING_LOAD_ABSENCE: Readonly<Record<TrainingLoadUnavailableReason, AbsenceCopy>> = {
  NO_ACTIVITY_DETAILS: {
    reason: 'No recorded data: this activity was logged by hand.',
    fix: 'Import activities from your watch’s files to score them.',
    fixAt: '/activities/import',
  },
  NO_THRESHOLDS: {
    reason: 'Missing Thresholds: none it could use are set.',
    fix: 'Add your threshold pace, or Max and Resting HR, in Settings.',
    fixAt: '/settings',
  },
  INCONSISTENT_THRESHOLDS: {
    reason:
      'Thresholds disagree: Max HR and lactate threshold heart rate (LTHR) must be above Resting HR.',
    fix: 'Correct them in Settings.',
    fixAt: '/settings',
  },
  NO_USABLE_STREAM: {
    reason: 'No usable heart rate or power: neither covers 80% of the recording.',
    fix: 'Wear a heart-rate monitor for the whole activity.',
  },
};

const NO_USABLE_HEART_RATE: AbsenceCopy = {
  reason: 'No usable heart rate: it covers under 80% of the recording.',
  fix: TRAINING_LOAD_ABSENCE.NO_USABLE_STREAM.fix,
};

/** Power counts toward Training Load (RSS) only for these sports (GLOSSARY.md: Training Load Method). */
const RSS_SPORTS: ReadonlySet<ActivitySport> = new Set(['RUN', 'WALK', 'HIKE']);

/**
 * Why an Activity of `sport` has no Training Load, blaming only what that sport is scored from: threshold pace counts
 * for Runs alone, and power for Runs, Walks and Hikes.
 */
export function trainingLoadAbsence(
  reason: TrainingLoadUnavailableReason,
  sport: ActivitySport,
): AbsenceCopy {
  const copy = TRAINING_LOAD_ABSENCE[reason];
  if (sport === 'RUN') return copy;
  const usesPower = RSS_SPORTS.has(sport);
  if (reason === 'NO_THRESHOLDS') {
    return {
      ...copy,
      fix: usesPower
        ? 'Add your critical power, or Max and Resting HR, in Settings.'
        : 'Add Max and Resting HR in Settings.',
    };
  }
  return reason === 'NO_USABLE_STREAM' && !usesPower ? NO_USABLE_HEART_RATE : copy;
}

/**
 * Why a Run has no **Normalized Graded Pace** or **Efficiency Factor**, or null when it has the metric. The API sends
 * no reason for these two, but each has a single cause: NGP needs only pace, and EF needs NGP and heart rate on 80% of
 * Moving Time, the same checks that come first for Aerobic Decoupling.
 */
export function paceMetricAbsence(
  metric: 'ngp' | 'ef',
  { ngpMetersPerSecond, efficiencyFactor }: RunMetricsDto,
): AbsenceCopy | null {
  if (ngpMetersPerSecond === null) return DECOUPLING_ABSENCE.NO_PACE_DATA;
  return metric === 'ef' && efficiencyFactor === null ? DECOUPLING_ABSENCE.NO_HEART_RATE : null;
}

const NOTE_CLASS = 'mt-1 block text-xs font-medium normal-case text-slate-600 dark:text-slate-400';

/** The reason under a missing value, then its fix, linked to the page that fixes it. */
export function AbsenceNote({ copy }: { readonly copy: AbsenceCopy }) {
  return (
    <span className={NOTE_CLASS}>
      <span>{copy.reason}</span>{' '}
      {copy.fixAt ? (
        <Link
          to={copy.fixAt}
          className="font-semibold text-blue-700 underline dark:text-blue-300 hover:text-blue-900 dark:hover:text-blue-200"
        >
          {copy.fix}
        </Link>
      ) : (
        <span>{copy.fix}</span>
      )}
    </span>
  );
}
