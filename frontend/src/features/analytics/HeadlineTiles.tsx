import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type {
  CriticalSpeedResponseDto,
  IntensityDistribution,
  LoadFocusResponseDto,
  PmcResponseDto,
  RacePrognosisResponseDto,
} from '../../api/generated/types.gen';
import { formatDate } from '../../lib/format';
import { Term } from '../explainers/Term';
import { DISTRIBUTION_LABELS, formatZonedTime } from '../load-focus/loadFocus';
import type { QueryState } from '../pace-duration/PaceDurationCurve';
import { formatPdcValue } from '../pace-duration/paceDurationSeries';
import type { FormZoneId } from '../pmc/formZones';
import { formatFinishTime } from '../race-prognosis/prognosisSeries';
import {
  criticalSpeedHeadline,
  FITNESS_TREND_DAYS,
  focusHeadline,
  formHeadline,
  prognosisHeadline,
} from './headlines';

export interface HeadlineQueries {
  readonly pmc: QueryState<PmcResponseDto>;
  readonly loadFocus: QueryState<LoadFocusResponseDto>;
  readonly racePrognosis: QueryState<RacePrognosisResponseDto>;
  readonly criticalSpeed: QueryState<CriticalSpeedResponseDto>;
}

const LINK_CLASS = 'font-semibold text-blue-600 dark:text-blue-400 hover:underline';

/** What each Form Zone means for the athlete today, in a few plain words under the figure. */
const FORM_ZONE_MEANINGS: Record<FormZoneId, string> = {
  'high-risk': 'Very tired: ease off.',
  optimal: 'Building fitness.',
  grey: 'Neither building fitness nor resting.',
  fresh: 'Rested and ready to race.',
  transition: 'Rested so long you are losing fitness.',
};

/** What each Intensity Distribution label means, in a few plain words under the figure. */
const DISTRIBUTION_MEANINGS: Record<IntensityDistribution, string> = {
  POLARIZED: 'Easy and hard, little in between.',
  PYRAMIDAL: 'Mostly easy, less threshold, least hard.',
  THRESHOLD_HEAVY: 'At least as much threshold running as easy.',
};

/**
 * One compact tile per Analytics chart on the Dashboard: today's headline figure, the chart's one-line
 * subtitle and a link to the chart. A tile without a figure says why and links to the fix. Each query
 * loads and fails on its own, so one failure leaves the other tiles alone.
 */
export function HeadlineTiles({ queries }: { queries: HeadlineQueries }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <FormTile pmc={queries.pmc} />
      <FocusTile loadFocus={queries.loadFocus} />
      <PrognosisTile prognosis={queries.racePrognosis} />
      <CriticalSpeedTile criticalSpeed={queries.criticalSpeed} />
    </div>
  );
}

function FormTile({ pmc }: { pmc: QueryState<PmcResponseDto> }) {
  return (
    <Tile
      id="form"
      title="Form today"
      subtitle="How ready you are for hard training."
      chart={{
        to: '/analytics/training-load',
        hash: 'pmc-heading',
        name: 'Performance Management Chart',
      }}
      query={pmc}
    >
      {(data) => {
        const headline = formHeadline(data);
        if (headline.kind === 'none') {
          return (
            <Missing
              reason="No Training Load yet: it needs runs and your Thresholds."
              fixes={[
                { to: '/activities/import', label: 'Import a run' },
                { to: '/settings', label: 'Set your Thresholds' },
              ]}
            />
          );
        }
        return (
          <>
            <Figure>
              {headline.form.toFixed(1)}{' '}
              <span className="text-base font-semibold text-slate-600 dark:text-slate-300">
                {headline.zone.label}
              </span>
            </Figure>
            <Meaning>{FORM_ZONE_MEANINGS[headline.zone.id]}</Meaning>
            <p className="text-xs tabular-nums text-slate-600 dark:text-slate-300">
              <Term id="ctl">Fitness (CTL)</Term> {headline.fitness.toFixed(1)}
              {headline.fitnessChange !== null && (
                <Trend change={headline.fitnessChange} days={FITNESS_TREND_DAYS} />
              )}
            </p>
          </>
        );
      }}
    </Tile>
  );
}

/** `↑ 1.3 in 7 days`, spoken as "up 1.3 in 7 days", or `no change in 7 days`. */
function Trend({ change, days }: { change: number; days: number }) {
  const shown = Math.abs(change).toFixed(1);
  if (shown === '0.0') return <span> · no change in {days} days</span>;
  const [arrow, word] = change > 0 ? ['↑', 'up'] : ['↓', 'down'];
  return (
    <span>
      {' · '}
      <span aria-hidden="true">{arrow}</span>
      <span className="sr-only">{word}</span> {shown} in {days} days
    </span>
  );
}

function FocusTile({ loadFocus }: { loadFocus: QueryState<LoadFocusResponseDto> }) {
  return (
    <Tile
      id="focus"
      title="Training focus"
      subtitle="How your running time splits between easy, threshold and hard over 28 days."
      chart={{
        to: '/analytics/training-load',
        hash: 'load-focus-heading',
        name: 'Polarized Load Focus',
      }}
      query={loadFocus}
    >
      {(data) => {
        const headline = focusHeadline(data);
        switch (headline.kind) {
          case 'unzoned':
            return (
              <Missing
                reason="No zoned running in the last 28 days."
                fixes={[
                  { to: '/activities/import', label: 'Import a run with heart rate or GPS' },
                  { to: '/settings', label: 'Set your threshold heart rate or pace' },
                ]}
              />
            );
          case 'too-little':
            return (
              <Missing
                reason={`Not enough zoned running: ${formatZonedTime(headline.zonedSeconds)} of the ${formatZonedTime(headline.minSeconds)} it needs.`}
                fixes={[{ to: '/activities/import', label: 'Import more runs' }]}
              />
            );
          case 'labelled':
            return (
              <>
                <Figure>{DISTRIBUTION_LABELS[headline.distribution]}</Figure>
                <Meaning>{DISTRIBUTION_MEANINGS[headline.distribution]}</Meaning>
                <p className="text-xs tabular-nums text-slate-600 dark:text-slate-300">
                  {formatZonedTime(headline.zonedSeconds)} zoned in 28 days
                </p>
              </>
            );
        }
      }}
    </Tile>
  );
}

function PrognosisTile({ prognosis }: { prognosis: QueryState<RacePrognosisResponseDto> }) {
  return (
    <Tile
      id="prognosis"
      title="Race Prognosis"
      subtitle="The finish times your current fitness predicts."
      chart={{ to: '/analytics/racing', hash: 'race-prognosis-heading', name: 'Race Prognosis' }}
      query={prognosis}
    >
      {(data) => {
        const headline = prognosisHeadline(data);
        switch (headline.kind) {
          case 'none':
            return (
              <Missing
                reason="No prognosis yet: it needs steady runs with heart rate and your max and resting heart rate."
                fixes={[
                  { to: '/activities/import', label: 'Import a run' },
                  { to: '/settings', label: 'Set heart rates' },
                ]}
              />
            );
          case 'stale':
            return (
              <Missing
                reason={`No recent qualifying run (last prognosis ${formatDate(headline.lastDay)}).`}
                fixes={[{ to: '/activities/import', label: 'Import a recent run' }]}
              />
            );
          case 'today':
            return (
              <dl className="flex flex-wrap gap-x-5">
                <Prediction label="5K" seconds={headline.fiveKSeconds} />
                <Prediction label="Half Marathon" seconds={headline.halfSeconds} />
              </dl>
            );
        }
      }}
    </Tile>
  );
}

function Prediction({ label, seconds }: { label: string; seconds: number }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt className="text-xs text-slate-600 dark:text-slate-300">{label}</dt>
      <dd className="tabular-nums text-xl font-bold text-blue-600 dark:text-blue-400">
        {formatFinishTime(seconds)}
      </dd>
    </div>
  );
}

function CriticalSpeedTile({
  criticalSpeed,
}: {
  criticalSpeed: QueryState<CriticalSpeedResponseDto>;
}) {
  return (
    <Tile
      id="critical-speed"
      title="Critical Speed"
      subtitle="The fastest pace you can keep up, from your best 2–20 minute efforts."
      chart={{ to: '/analytics/performance', hash: 'pdc-heading', name: 'Pace-Duration Curve' }}
      query={criticalSpeed}
    >
      {(data) => {
        const headline = criticalSpeedHeadline(data);
        switch (headline.kind) {
          case 'too-few':
            return (
              <Missing
                reason={`No model yet: it needs 3 hard efforts of 2–20 min in ${headline.windowDays} days.`}
                fixes={[{ to: '/activities/import', label: 'Import runs' }]}
              />
            );
          case 'poor-fit':
            return (
              <Missing
                reason="No model yet: your 2–20 min efforts don't fit one."
                fixes={[{ to: '/activities/import', label: 'Import an all-out 3–10 min effort' }]}
              />
            );
          case 'model':
            return (
              <>
                <Figure>{formatPdcValue('pace', headline.speed)}</Figure>
                <p className="text-xs tabular-nums text-slate-600 dark:text-slate-300">
                  <Term id="d-prime">D′</Term> (distance above Critical Speed){' '}
                  {Math.round(headline.dPrime)} m
                </p>
              </>
            );
        }
      }}
    </Tile>
  );
}

interface ChartLink {
  readonly to: '/analytics/training-load' | '/analytics/performance' | '/analytics/racing';
  /** The id of the chart's heading on its Analytics page. */
  readonly hash: string;
  /** The chart's name, so each "View chart" link says which chart it opens. */
  readonly name: string;
}

function Tile<T>({
  id,
  title,
  subtitle,
  chart,
  query,
  children,
}: {
  id: string;
  title: string;
  subtitle: string;
  chart: ChartLink;
  query: QueryState<T>;
  children: (data: T) => ReactNode;
}) {
  const headingId = `headline-${id}`;
  return (
    <article
      aria-labelledby={headingId}
      className="flex flex-col gap-0.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 shadow-sm"
    >
      <div className="flex items-baseline justify-between gap-2">
        <h3
          id={headingId}
          className="text-sm font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400"
        >
          {title}
        </h3>
        <Link
          to={chart.to}
          hash={chart.hash}
          className={`shrink-0 text-xs whitespace-nowrap ${LINK_CLASS}`}
        >
          View chart<span className="sr-only">: {chart.name}</span>
          <span aria-hidden="true"> →</span>
        </Link>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
      <div className="mt-1">
        {query.status === 'pending' ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">Loading…</p>
        ) : query.status === 'error' ? (
          <Missing reason="This could not be loaded. Open the chart to try again." />
        ) : (
          children(query.data)
        )}
      </div>
    </article>
  );
}

function Figure({ children }: { children: ReactNode }) {
  return (
    <p className="tabular-nums text-xl font-bold text-blue-600 dark:text-blue-400">{children}</p>
  );
}

/** What the figure above it means, in a few plain words. */
function Meaning({ children }: { children: ReactNode }) {
  return <p className="text-xs text-slate-600 dark:text-slate-300">{children}</p>;
}

interface Fix {
  readonly to: '/settings' | '/activities/import';
  readonly label: string;
}

/** Why a tile has no figure, and the links that fix it when there are any. */
function Missing({ reason, fixes = [] }: { reason: string; fixes?: readonly Fix[] }) {
  return (
    <p className="text-sm leading-snug text-slate-600 dark:text-slate-300">
      {reason}
      {fixes.map((fix, i) => (
        <span key={fix.to}>
          {i === 0 ? ' ' : ' · '}
          <Link to={fix.to} className={LINK_CLASS}>
            {fix.label}
          </Link>
        </span>
      ))}
    </p>
  );
}
