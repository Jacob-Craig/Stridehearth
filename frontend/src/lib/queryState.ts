import type { UseQueryResult } from '@tanstack/react-query';
import { match } from 'ts-pattern';
import type { QueryState } from '../features/pace-duration/PaceDurationCurve';

/** A query's result as a card sees it, so a failure stays inside that card. */
export function queryState<T>(query: UseQueryResult<T>): QueryState<T> {
  return match(query)
    .returnType<QueryState<T>>()
    .with({ status: 'success' }, ({ data }) => ({ status: 'success', data }))
    .with({ status: 'error' }, ({ error }) => ({ status: 'error', error }))
    .otherwise(() => ({ status: 'pending' }));
}
