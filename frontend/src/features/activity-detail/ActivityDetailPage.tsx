import { Link, useNavigate } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';
import { useDeleteActivity } from '../../api/activities';
import type {
  ActivityDetailDto,
  ActivityTelemetryResponseDto,
} from '../../api/generated/types.gen';
import { DeleteActivityDialog } from '../../components/DeleteActivityDialog';
import { WorkoutTypeBadge } from '../../components/WorkoutTypeBadge';
import {
  formatDate,
  formatDistanceKm,
  formatDuration,
  formatEfficiencyFactor,
  formatNgpPerKm,
  formatOptional,
  formatPacePerKm,
  formatSport,
  formatStaminaPercent,
} from '../../lib/format';
import type { BenchmarkDistance } from '../../types/domain';
import { parseApiError } from '../../utils/error';
import { ChartExplainer } from '../explainers/ChartExplainer';
import { Term } from '../explainers/Term';
import { ActivityHistoryDialog } from './ActivityHistoryDialog';
import { ActivityVisualization } from './ActivityVisualization';
import { activityMetricsExplainer } from './activityMetricsExplainer';
import { BestEffortsTable } from './BestEffortsTable';
import { ConditionsMetrics } from './ConditionsMetrics';
import { DecouplingBadge } from './DecouplingBadge';
import { IntervalsTable } from './IntervalsTable';
import { LapsTable } from './LapsTable';
import { type AbsenceCopy, AbsenceNote, paceMetricAbsence } from './metricAbsence';
import { SECONDARY_BUTTON_CLASS } from './styles';
import { TrainingLoadValue } from './TrainingLoadValue';
import { Vo2maxValue } from './Vo2maxValue';

/** The sports whose route can be planned at even Grade-Adjusted effort, as the API allows. */
const SPLIT_PLAN_SPORTS: ReadonlySet<ActivityDetailDto['sport']> = new Set(['RUN', 'WALK', 'HIKE']);

/** A **Race Split Plan** needs a Run, Walk or Hike with a recorded route. */
function hasSplitPlan(
  activity: ActivityDetailDto,
  telemetry: ActivityTelemetryResponseDto | null,
): boolean {
  return SPLIT_PLAN_SPORTS.has(activity.sport) && telemetry?.route != null;
}

/** A single device Lap is the whole Activity again, so Laps are only listed from two upwards. */
const MIN_LAPS_SHOWN = 2;

interface ActivityDetailPageProps {
  readonly userId: number | undefined;
  readonly activity: ActivityDetailDto;
  /** The **Activity Details**, or `null` when the Activity has none (e.g. it was logged manually). */
  readonly telemetry: ActivityTelemetryResponseDto | null;
}

export function ActivityDetailPage({ userId, activity, telemetry }: ActivityDetailPageProps) {
  const navigate = useNavigate();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Lifted here so the Best Efforts table and the visualization share one selection.
  const [selectedBenchmarkDistance, setSelectedBenchmarkDistance] =
    useState<BenchmarkDistance | null>(null);
  const selectedEffort =
    activity.bestEfforts.find((effort) => effort.benchmarkDistance === selectedBenchmarkDistance) ??
    null;

  const deletion = useDeleteActivity(userId);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight">{activity.title}</h1>
            <span className="rounded-full bg-blue-100 dark:bg-blue-900 px-2.5 py-0.5 text-xs font-semibold text-blue-700 dark:text-blue-200">
              {formatSport(activity.sport)}
            </span>
            <WorkoutTypeBadge type={activity.workoutType} />
          </div>
          <p className="mt-1 flex flex-wrap gap-x-2 text-slate-600 dark:text-slate-400">
            <time dateTime={activity.startedAt} className="tabular-nums">
              {formatDate(activity.startedAt)}
            </time>
            <span aria-hidden="true">·</span>
            <span>{`by ${activity.ownerUsername}`}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm font-medium">
          <ActivityHistoryDialog history={activity.history} />
          {hasSplitPlan(activity, telemetry) && (
            <Link
              to="/activities/$activityId/split-plan"
              params={{ activityId: String(activity.id) }}
              className={SECONDARY_BUTTON_CLASS}
            >
              Split plan
            </Link>
          )}
          <Link
            to="/activities/$activityId/edit"
            params={{ activityId: String(activity.id) }}
            className={SECONDARY_BUTTON_CLASS}
          >
            Edit
          </Link>
          <button
            type="button"
            onClick={() => {
              deletion.reset();
              setConfirmingDelete(true);
            }}
            className="rounded-md border border-red-600 px-3 py-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950"
          >
            Delete
          </button>
        </div>
      </header>

      <SummaryMetrics activity={activity} />

      <ConditionsMetrics conditions={activity.conditions} />

      {telemetry && (
        <ActivityVisualization
          telemetry={telemetry}
          selectedEffort={selectedEffort}
          detectedIntervals={activity.detectedIntervals}
        />
      )}

      {activity.bestEfforts.length > 0 && (
        <BestEffortsTable
          bestEfforts={activity.bestEfforts}
          selected={selectedBenchmarkDistance}
          onToggle={(benchmarkDistance) =>
            setSelectedBenchmarkDistance((current) =>
              current === benchmarkDistance ? null : benchmarkDistance,
            )
          }
        />
      )}

      {activity.laps.length >= MIN_LAPS_SHOWN && <LapsTable laps={activity.laps} />}

      {activity.detectedIntervals.length > 0 && (
        <IntervalsTable intervals={activity.detectedIntervals} />
      )}

      <DeleteActivityDialog
        activity={confirmingDelete ? activity : null}
        isDeleting={deletion.isPending}
        error={deletion.error ? parseApiError(deletion.error).generalError : null}
        onConfirm={() =>
          deletion.mutate(activity.id, {
            onSuccess: async () => {
              setConfirmingDelete(false);
              await navigate({ to: '/activities' });
            },
          })
        }
        onCancel={() => setConfirmingDelete(false)}
      />
    </div>
  );
}

/** A summary tile: its React key, its label (a `Term` for a derived metric) and its value. */
type SummaryTile = readonly [key: string, label: ReactNode, value: ReactNode];

/** NGP's or Efficiency Factor's value, with the reason under its dash when the Run has none. */
function PaceMetricValue({
  value,
  absence,
}: {
  readonly value: string;
  readonly absence: AbsenceCopy | null;
}) {
  return (
    <>
      {value}
      {absence && <AbsenceNote copy={absence} />}
    </>
  );
}

/**
 * The summary tiles, five per row on wide screens: the recorded metrics, then a Run's derived
 * metrics (NGP, Efficiency Factor, Aerobic Decoupling, VO2max Estimate) when it has them, then the Training Load
 * once it has been computed (a value, or the reason there is none), then the lowest **Stamina** a
 * Run reached when it has a Stamina stream. Each derived metric's label is a `Term`, and with any of them shown
 * the "About these metrics" explainer follows the tiles.
 */
function SummaryMetrics({ activity }: { activity: ActivityDetailDto }) {
  const { runMetrics, trainingLoad, trainingLoadUnavailableReason, minStaminaPct } = activity;
  const recorded: readonly SummaryTile[] = [
    ['distance', 'Distance', formatDistanceKm(activity.distance)],
    ['duration', 'Duration', formatDuration(activity.timeTakenSeconds)],
    ['pace', 'Avg Pace', formatPacePerKm(activity.averagePaceKmh)],
    ['heart-rate', 'Avg Heart Rate', formatOptional(activity.averageHeartRate, 'bpm')],
    ['calories', 'Calories', formatOptional(activity.calories, 'kcal')],
  ];
  const derived: readonly SummaryTile[] = [
    ...(runMetrics
      ? ([
          [
            'ngp',
            <Term key="ngp" id="ngp" />,
            <PaceMetricValue
              key="ngp"
              value={formatNgpPerKm(runMetrics.ngpMetersPerSecond)}
              absence={paceMetricAbsence('ngp', runMetrics)}
            />,
          ],
          [
            'ef',
            <Term key="ef" id="ef">
              Efficiency Factor
            </Term>,
            <PaceMetricValue
              key="ef"
              value={formatEfficiencyFactor(runMetrics.efficiencyFactor)}
              absence={paceMetricAbsence('ef', runMetrics)}
            />,
          ],
          [
            'decoupling',
            <Term key="decoupling" id="aerobic-decoupling" />,
            <DecouplingBadge key="decoupling" runMetrics={runMetrics} />,
          ],
          [
            'vo2max',
            <Term key="vo2max" id="vo2max" />,
            <Vo2maxValue key="vo2max" runMetrics={runMetrics} />,
          ],
        ] as const)
      : []),
    ...(trainingLoad || trainingLoadUnavailableReason
      ? ([
          [
            'training-load',
            <Term key="training-load" id="training-load" />,
            <TrainingLoadValue key="training-load" activity={activity} />,
          ],
        ] as const)
      : []),
    ...(minStaminaPct != null
      ? ([
          [
            'min-stamina',
            <Term key="min-stamina" id="stamina">
              Min Stamina
            </Term>,
            formatStaminaPercent(minStaminaPct),
          ],
        ] as const)
      : []),
  ];
  return (
    <div className="space-y-4">
      <ul
        aria-label="Summary metrics"
        className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5"
      >
        {[...recorded, ...derived].map(([key, label, value]) => (
          <li
            key={key}
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm"
          >
            <span className="block text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400 [&_button]:text-left [&_button]:uppercase">
              {label}
            </span>
            <span className="mt-1 block text-xl font-bold tabular-nums">{value}</span>
          </li>
        ))}
      </ul>
      {derived.length > 0 && (
        <section aria-labelledby="activity-metrics-heading">
          <ChartExplainer
            explainer={activityMetricsExplainer}
            headingId="activity-metrics-heading"
          />
        </section>
      )}
    </div>
  );
}
