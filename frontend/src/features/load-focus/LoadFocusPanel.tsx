import { Link } from '@tanstack/react-router';
import type {
  LoadFocusCorridorDto,
  LoadFocusResponseDto,
  LoadFocusWindowDto,
} from '../../api/generated/types.gen';
import { ErrorAlert } from '../../components/ErrorAlert';
import { parseApiError } from '../../utils/error';
import { ChartExplainer } from '../explainers/ChartExplainer';
import { Term } from '../explainers/Term';
import type { QueryState } from '../pace-duration/PaceDurationCurve';
import {
  corridorMiss,
  DISTRIBUTION_LABELS,
  formatCorridor,
  formatShare,
  formatZonedTime,
  loadFocusInsight,
  type ZoneRow,
  zonedSeconds,
  zoneRows,
} from './loadFocus';
import { loadFocusExplainer } from './loadFocusExplainer';

const HEADING_ID = 'load-focus-heading';

/** Marker colour of each Seiler zone, light and dark; never amber, which marks a share off its target. */
const ZONE_COLOURS = {
  1: 'bg-sky-500 dark:bg-sky-400',
  2: 'bg-violet-500 dark:bg-violet-400',
  3: 'bg-rose-500 dark:bg-rose-400',
} as const;

interface LoadFocusPanelProps {
  readonly loadFocus: QueryState<LoadFocusResponseDto>;
}

/**
 * The athlete's **Polarized Load Focus** on the Dashboard: the share of their Run time in each Seiler zone
 * over the last 7 and 28 days, each against its target corridor, with the window's **Intensity
 * Distribution**. A failure stays inside the panel.
 */
export function LoadFocusPanel({ loadFocus }: LoadFocusPanelProps) {
  return (
    <section
      aria-labelledby={HEADING_ID}
      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm"
    >
      <ChartExplainer
        explainer={loadFocusExplainer}
        headingId={HEADING_ID}
        insight={loadFocus.status === 'success' ? loadFocusInsight(loadFocus.data) : undefined}
        guideLink
      />
      {loadFocus.status === 'pending' ? (
        <p className="text-sm text-slate-500 dark:text-slate-400">Loading…</p>
      ) : loadFocus.status === 'error' ? (
        <ErrorAlert>
          Your Load Focus could not be loaded. {parseApiError(loadFocus.error).generalError}
        </ErrorAlert>
      ) : (
        <LoadFocusWindows focus={loadFocus.data} />
      )}
    </section>
  );
}

function LoadFocusWindows({ focus }: { focus: LoadFocusResponseDto }) {
  const today = focus.days.at(-1);
  if (!today || zonedSeconds(today.twentyEightDay) === 0) {
    return (
      <div className="py-2 text-slate-500 dark:text-slate-400">
        <p className="text-lg">No zoned running in the last 28 days</p>
        <p className="mt-1 text-sm">
          Record runs with heart rate or pace, and set your <Term id="lthr" /> or{' '}
          <Term id="threshold-pace">threshold pace</Term> in{' '}
          <Link
            to="/settings"
            className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
          >
            Settings
          </Link>
          , to see where your training time goes.
        </p>
      </div>
    );
  }
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <FocusWindow
        title="Last 7 days"
        window={today.sevenDay}
        corridors={focus.corridors}
        minLabelledSeconds={focus.minLabelledSeconds}
      />
      <FocusWindow
        title="Last 28 days"
        window={today.twentyEightDay}
        corridors={focus.corridors}
        minLabelledSeconds={focus.minLabelledSeconds}
      />
    </div>
  );
}

function FocusWindow({
  title,
  window,
  corridors,
  minLabelledSeconds,
}: {
  title: string;
  window: LoadFocusWindowDto;
  corridors: readonly LoadFocusCorridorDto[];
  minLabelledSeconds: number;
}) {
  const headingId = `load-focus-${title.replace(/\s+/g, '-').toLowerCase()}`;
  const zoned = zonedSeconds(window);
  return (
    <article aria-labelledby={headingId}>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3
          id={headingId}
          className="text-sm font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400"
        >
          {title}
        </h3>
        {window.distribution ? (
          <Term id="intensity-distribution">
            <span className="rounded-full bg-blue-100 dark:bg-blue-900 px-2.5 py-0.5 text-xs font-semibold text-blue-700 dark:text-blue-200">
              {DISTRIBUTION_LABELS[window.distribution]}
            </span>
          </Term>
        ) : (
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {zoned === 0
              ? 'No zoned running'
              : `Label after ${formatZonedTime(minLabelledSeconds)} zoned`}
          </span>
        )}
      </div>
      <ul className="space-y-3">
        {zoneRows(window, corridors).map((row) => (
          <ZoneRange key={row.zone} row={row} />
        ))}
      </ul>
      <p className="mt-2 text-xs tabular-nums text-slate-500 dark:text-slate-400">
        {formatZonedTime(zoned)} zoned
      </p>
    </article>
  );
}

function ZoneRange({ row }: { row: ZoneRow }) {
  // A share is a part of the window's zoned time, so it is always within 0-1; the clamp is only defensive.
  const percent = row.share === null ? 0 : Math.min(100, Math.max(0, row.share * 100));
  const corridor = row.corridor;
  const miss = corridorMiss(row);
  return (
    <li>
      <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
        <span className="font-medium">
          Zone {row.zone} · {row.name}
        </span>
        <span className="tabular-nums">
          <span
            className={
              row.share === null
                ? 'text-slate-500 dark:text-slate-400'
                : row.inCorridor
                  ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                  : 'font-semibold text-amber-700 dark:text-amber-400'
            }
          >
            {formatShare(row.share)}
          </span>
          {/* Off target is said in words too, so it never rests on the amber alone. */}
          {miss && (
            <span className="text-amber-700 dark:text-amber-400">
              {' '}
              {miss === 'above' ? 'too high' : 'too low'}
            </span>
          )}
          {corridor && (
            <span className="text-slate-500 dark:text-slate-400">
              {' '}
              · target {formatCorridor(corridor)}
            </span>
          )}
        </span>
      </div>
      <div
        aria-hidden="true"
        className="relative h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
      >
        {corridor && (
          <div
            data-testid={`corridor-${row.zone}`}
            className="absolute inset-y-0 bg-emerald-200 dark:bg-emerald-900"
            style={{
              left: `${corridor.lowerShare * 100}%`,
              // A corridor from zero still shows a sliver at its upper bound.
              width: `${Math.max(1, (corridor.upperShare - corridor.lowerShare) * 100)}%`,
            }}
          />
        )}
        {row.share !== null && (
          <>
            <div
              className={`absolute inset-y-1 left-0 rounded-full opacity-60 ${ZONE_COLOURS[row.zone]}`}
              style={{ width: `${percent}%` }}
            />
            <div
              data-testid={`marker-${row.zone}`}
              className={`absolute inset-y-0 w-1 -translate-x-1/2 rounded-full ${ZONE_COLOURS[row.zone]}`}
              style={{ left: `${percent}%` }}
            />
          </>
        )}
      </div>
    </li>
  );
}
