import type { RunMetricsDto } from '../../api/generated/types.gen';
import { formatVo2max, MISSING } from '../../lib/format';
import { Term } from '../explainers/Term';
import { AbsenceNote, VO2MAX_ABSENCE } from './metricAbsence';

const NOTE_CLASS = 'mt-1 block text-xs font-medium text-slate-500 dark:text-slate-400';

/**
 * A Run's **VO2max Estimate** in ml/kg/min: the value times its day's **Correction Factor**, with the
 * uncorrected value in its `Term` popover; the uncorrected value, labelled, until the Correction Factor is known;
 * or a dash with the reason there is none and its fix, which links to the page that makes it.
 */
export function Vo2maxValue({
  runMetrics,
}: {
  readonly runMetrics: Pick<
    RunMetricsDto,
    'vo2maxEstimate' | 'vo2maxEstimateRaw' | 'vo2maxUnavailableReason'
  >;
}) {
  const {
    vo2maxEstimate: corrected,
    vo2maxEstimateRaw: raw,
    vo2maxUnavailableReason: reason,
  } = runMetrics;
  if (corrected != null && raw != null) {
    return (
      <Term
        id="vo2max"
        detail={`Before adjusting to match your race results: ${formatVo2max(raw)} ml/kg/min.`}
      >
        {formatVo2max(corrected)}
      </Term>
    );
  }
  if (raw != null) {
    return (
      <>
        {formatVo2max(raw)}
        <span className={NOTE_CLASS}>
          <Term
            id="correction-factor"
            detail="It is not known yet for this day, so the estimate is shown as measured."
          >
            Uncorrected
          </Term>
        </span>
      </>
    );
  }
  return (
    <>
      {MISSING}
      {reason && <AbsenceNote copy={VO2MAX_ABSENCE[reason]} />}
    </>
  );
}
