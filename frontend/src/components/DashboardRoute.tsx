import { useQuery, useSuspenseQuery } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import { dashboardQueryOptions } from '../api/dashboard';
import { loadFocusQueryOptions } from '../api/loadFocus';
import { criticalSpeedQueryOptions } from '../api/paceDuration';
import { pmcQueryOptions } from '../api/pmc';
import { racePrognosisQueryOptions } from '../api/racePrognosis';
import { queryState } from '../lib/queryState';
import { Dashboard } from './Dashboard';

const authenticatedApi = getRouteApi('/authenticated');

/**
 * The queries the Dashboard route loads and renders: the Personal Records, and only what its headline tiles
 * read. The tiles share these queries with the Analytics charts, so opening a chart from a tile reuses them.
 */
export const dashboardQueries = (userId: number | undefined) => ({
  dashboard: dashboardQueryOptions(userId),
  pmc: pmcQueryOptions(userId),
  loadFocus: loadFocusQueryOptions(userId),
  criticalSpeed: criticalSpeedQueryOptions(userId),
  racePrognosis: racePrognosisQueryOptions(userId),
});

export function DashboardRoute() {
  const { user } = authenticatedApi.useRouteContext();
  const queries = dashboardQueries(user.id);
  const { data } = useSuspenseQuery(queries.dashboard);
  // Not suspended: a headline that cannot be loaded fails only its own tile, never the Personal Records.
  // The loader has just fetched each, so mounting does not fetch it again; invalidation still refetches.
  const pmc = useQuery({ ...queries.pmc, refetchOnMount: false });
  const loadFocus = useQuery({ ...queries.loadFocus, refetchOnMount: false });
  const racePrognosis = useQuery({ ...queries.racePrognosis, refetchOnMount: false });
  const criticalSpeed = useQuery({ ...queries.criticalSpeed, refetchOnMount: false });
  return (
    <Dashboard
      personalRecordSlots={data.personalRecordSlots}
      headlines={{
        pmc: queryState(pmc),
        loadFocus: queryState(loadFocus),
        racePrognosis: queryState(racePrognosis),
        criticalSpeed: queryState(criticalSpeed),
      }}
    />
  );
}
