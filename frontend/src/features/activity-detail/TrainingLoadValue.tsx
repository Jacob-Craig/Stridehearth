import type { ActivityDetailDto, TrainingLoadMethod } from '../../api/generated/types.gen';
import { Term } from '../explainers/Term';
import type { TermId } from '../explainers/terms';
import { AbsenceNote, trainingLoadAbsence } from './metricAbsence';

const METHODS: Readonly<Record<TrainingLoadMethod, readonly [label: string, term: TermId]>> = {
  RSS: ['RSS', 'rss'],
  RTSS: ['rTSS', 'rtss'],
  HRSS: ['HRSS', 'hrss'],
};

/**
 * An Activity's **Training Load** as `87 · rTSS`, its **Training Load Method** a `Term`; or "No Training Load" with
 * the reason it has none and its fix, which links to the page that makes it.
 */
export function TrainingLoadValue({
  activity,
}: {
  readonly activity: Pick<
    ActivityDetailDto,
    'sport' | 'trainingLoad' | 'trainingLoadUnavailableReason'
  >;
}) {
  const { sport, trainingLoad, trainingLoadUnavailableReason: reason } = activity;
  if (trainingLoad) {
    const [label, term] = METHODS[trainingLoad.method];
    return (
      <>
        {Math.round(trainingLoad.value)} · <Term id={term}>{label}</Term>
      </>
    );
  }
  return (
    <>
      <span className="text-base">No Training Load</span>
      {reason && <AbsenceNote copy={trainingLoadAbsence(reason, sport)} />}
    </>
  );
}
