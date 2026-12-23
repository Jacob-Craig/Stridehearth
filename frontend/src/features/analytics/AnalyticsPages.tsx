import { useQuery } from '@tanstack/react-query';
import { getRouteApi, Link } from '@tanstack/react-router';
import { match } from 'ts-pattern';
import { loadFocusQueryOptions } from '../../api/loadFocus';
import { criticalSpeedQueryOptions, peakEffortsQueryOptions } from '../../api/paceDuration';
import { personalRecordProgressionQueryOptions } from '../../api/personalRecords';
import { pmcQueryOptions } from '../../api/pmc';
import { racePrognosisQueryOptions } from '../../api/racePrognosis';
import { queryState } from '../../lib/queryState';
import { LoadFocusPanel } from '../load-focus/LoadFocusPanel';
import { PaceDurationCurve } from '../pace-duration/PaceDurationCurve';
import { PmcPanel } from '../pmc/PmcPanel';
import {
  PersonalRecordProgression,
  type ProgressionState,
} from '../pr-progression/PersonalRecordProgression';
import { RacePrognosisCard } from '../race-prognosis/RacePrognosisCard';
import { PageQuestion } from './AnalyticsLayout';

const authenticatedApi = getRouteApi('/authenticated');

/** The queries each Analytics page loads; each page prefetches only its own. */
export const analyticsQueries = (userId: number | undefined) => ({
  trainingLoad: {
    pmc: pmcQueryOptions(userId),
    loadFocus: loadFocusQueryOptions(userId),
  },
  performance: {
    peakEfforts: peakEffortsQueryOptions(userId),
    criticalSpeed: criticalSpeedQueryOptions(userId),
    progression: personalRecordProgressionQueryOptions(userId),
  },
  racing: {
    racePrognosis: racePrognosisQueryOptions(userId),
  },
});

// Every chart query below is used without suspense: one that cannot be loaded fails only its own panel,
// never the page. The loader has just fetched each, so mounting does not fetch it again; invalidation still
// refetches.

export function TrainingLoadRoute() {
  const { user } = authenticatedApi.useRouteContext();
  const queries = analyticsQueries(user.id).trainingLoad;
  const pmc = useQuery({ ...queries.pmc, refetchOnMount: false });
  const loadFocus = useQuery({ ...queries.loadFocus, refetchOnMount: false });
  return (
    <div className="space-y-6">
      <PageQuestion page="/analytics/training-load" />
      <PmcPanel pmc={{ data: pmc.data, isError: pmc.isError }} />
      <LoadFocusPanel loadFocus={queryState(loadFocus)} />
    </div>
  );
}

export function PerformanceRoute() {
  const { user } = authenticatedApi.useRouteContext();
  const queries = analyticsQueries(user.id).performance;
  const peakEfforts = useQuery({ ...queries.peakEfforts, refetchOnMount: false });
  const criticalSpeed = useQuery({ ...queries.criticalSpeed, refetchOnMount: false });
  const progression = useQuery({ ...queries.progression, refetchOnMount: false });
  return (
    <div className="space-y-6">
      <PageQuestion page="/analytics/performance" />
      <PaceDurationCurve
        peakEfforts={queryState(peakEfforts)}
        criticalSpeed={queryState(criticalSpeed)}
      />
      <PersonalRecordProgression
        progression={match(progression)
          .returnType<ProgressionState>()
          .with({ status: 'success' }, ({ data }) => ({
            status: 'success',
            progressions: data.progressions,
          }))
          .with({ status: 'error' }, ({ error }) => ({ status: 'error', error }))
          .otherwise(() => ({ status: 'pending' }))}
      />
    </div>
  );
}

export function RacingRoute() {
  const { user } = authenticatedApi.useRouteContext();
  return (
    <div className="space-y-6">
      <PageQuestion page="/analytics/racing" />
      {/* The card runs its own query, so typed race-day conditions are each their own request. */}
      <RacePrognosisCard userId={user.id} timeZone={user.timeZone} />
      <section
        aria-labelledby="plan-a-race-heading"
        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm"
      >
        <h2 id="plan-a-race-heading" className="text-lg font-bold">
          Plan a race
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          A Race Split Plan gives you a target time for every kilometre of a course, slower on the
          climbs. Open a past run on the course, then choose <strong>Split plan</strong>.
        </p>
        <Link
          to="/activities"
          className="mt-3 inline-block text-sm font-semibold text-blue-600 dark:text-blue-400 hover:underline"
        >
          Choose a run in Activities <span aria-hidden="true">→</span>
        </Link>
      </section>
    </div>
  );
}
