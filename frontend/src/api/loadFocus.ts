import { queryOptions } from '@tanstack/react-query';
import { validatedFetch } from './client';
import { dashboardQueryKey } from './dashboard';
import type { LoadFocusResponseDto } from './generated/types.gen';
import { zGetLoadFocusResponse } from './generated/zod.gen';

/** The athlete's **Polarized Load Focus** today: the 7 and 28 days ending today in their time zone. */
export async function getLoadFocus(): Promise<LoadFocusResponseDto> {
  return validatedFetch(zGetLoadFocusResponse, '/api/athlete/load-focus');
}

/**
 * Under the athlete's Dashboard key, so a change to their Activities or Thresholds, which invalidates the
 * Dashboard, also refreshes their Load Focus, and one athlete's is never served to the next.
 */
export const loadFocusQueryKey = (userId: number | undefined) =>
  [...dashboardQueryKey(userId), 'load-focus'] as const;

export const loadFocusQueryOptions = (userId: number | undefined) =>
  queryOptions({
    queryKey: loadFocusQueryKey(userId),
    queryFn: getLoadFocus,
  });
