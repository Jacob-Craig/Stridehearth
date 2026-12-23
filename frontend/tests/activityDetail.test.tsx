import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ActivityBestEffortDto,
  ActivityConditionsDto,
  ActivityDetailDto,
  ActivityHistoryEntryDto,
  ActivityLapDto,
  ActivitySummaryDto,
  ActivityTelemetryResponseDto,
  ActivityTelemetryStreamsDto,
  DetectedIntervalDto,
  RunMetricsDto,
  UserResponseDto,
} from '../src/api/generated/types.gen';
import {
  zActivityTelemetryStreamsDto,
  zDecouplingUnavailableReason,
  zTrainingLoadUnavailableReason,
  zVo2MaxUnavailableReason,
} from '../src/api/generated/zod.gen';
import {
  DECOUPLING_ABSENCE,
  TRAINING_LOAD_ABSENCE,
  VO2MAX_ABSENCE,
} from '../src/features/activity-detail/metricAbsence';
import { describeActivityChange } from '../src/lib/activityChange';
import { createAppRouter } from '../src/router';

// jsdom has neither canvas nor WebGL: the charts and route map render through recording stand-ins.
vi.mock('../src/features/telemetry/uplotChart', () =>
  import('./support/fakeTelemetryRenderers').then((m) => m.fakeUplotChartModule),
);
vi.mock('../src/features/telemetry/maplibreRouteMap', () =>
  import('./support/fakeTelemetryRenderers').then((m) => m.fakeRouteMapModule),
);

const runner: UserResponseDto = {
  id: 1,
  username: 'runner_bob',
  email: 'bob@example.com',
  administrator: false,
};

function lap(lapNumber: number, overrides: Partial<ActivityLapDto> = {}): ActivityLapDto {
  return {
    lapNumber,
    startedAt: '2026-03-01T08:00:00Z',
    distance: 1,
    timeTakenSeconds: 300,
    averagePaceKmh: 12,
    averageHeartRate: 150,
    elevationGainMeters: 12.5,
    ...overrides,
  };
}

const oneKilometerEffort: ActivityBestEffortDto = {
  id: 501,
  benchmarkDistance: 'ONE_KILOMETER',
  benchmarkName: '1k',
  distanceMeters: 1000,
  elapsedTimeSeconds: 240,
  window: {
    startIndex: 10,
    endIndex: 250,
    startTimeSeconds: 10,
    endTimeSeconds: 250,
    startDistanceMeters: 120,
    endDistanceMeters: 1120,
  },
};

const fiveKilometerEffort: ActivityBestEffortDto = {
  id: 502,
  benchmarkDistance: 'FIVE_KILOMETERS',
  benchmarkName: '5k',
  distanceMeters: 5000,
  elapsedTimeSeconds: 1250,
  window: {
    startIndex: 30,
    endIndex: 1280,
    startTimeSeconds: 30,
    endTimeSeconds: 1280,
    startDistanceMeters: 500,
    endDistanceMeters: 5500,
  },
};

function detail(overrides: Partial<ActivityDetailDto> = {}): ActivityDetailDto {
  return {
    id: 42,
    title: 'Track Session',
    sport: 'RUN',
    startedAt: '2026-03-01T08:00:00Z',
    distance: 6.4,
    timeTakenSeconds: 1920,
    averagePaceKmh: 12,
    averageHeartRate: 158,
    calories: 480,
    source: 'FIT_UPLOAD',
    hasProtectedMetrics: true,
    workoutType: null,
    ownerUsername: 'runner_bob',
    laps: [],
    history: [],
    bestEfforts: [],
    detectedIntervals: [],
    runMetrics: null,
    trainingLoad: null,
    trainingLoadUnavailableReason: null,
    minStaminaPct: null,
    conditions: null,
    ...overrides,
  };
}

/**
 * Activity Details as the server streams them: every stream the generated contract declares is present,
 * `null` for sensors that were never recorded.
 */
function telemetry(): ActivityTelemetryResponseDto {
  const unrecorded = Object.fromEntries(
    Object.keys(zActivityTelemetryStreamsDto.shape).map((stream) => [stream, null]),
  );
  return {
    activityId: 42,
    sport: 'RUN',
    route: {
      type: 'LineString',
      coordinates: [
        [-0.16, 51.51],
        [-0.17, 51.52],
      ],
    },
    bestEfforts: [],
    derivedStreams: { gapSpeed: null, staminaPct: null },
    telemetry: {
      ...unrecorded,
      t: [0, 1, 2],
      heartRate: [140, null, 150],
    } as ActivityTelemetryStreamsDto,
  };
}

interface RecordedRequest {
  method: string;
  path: string;
}

type Handler = () => Response | Promise<Response>;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const notFound = () => json({ kind: 'RESOURCE_NOT_FOUND', message: 'Activity 42 not found' }, 404);

/** A fake `/api` server: routes are keyed by `METHOD /path`. */
function stubApi(routes: Record<string, Handler>) {
  const requests: RecordedRequest[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString(), 'http://localhost');
      const request = { method: init?.method?.toUpperCase() ?? 'GET', path: url.pathname };
      requests.push(request);
      const handler = routes[`${request.method} ${request.path}`];
      if (!handler) throw new Error(`Unexpected request ${request.method} ${request.path}`);
      return handler();
    }),
  );
  return requests;
}

function stubActivity(
  activity: ActivityDetailDto,
  telemetryResponse: () => Response = notFound,
  extra: Record<string, Handler> = {},
) {
  return stubApi({
    [`GET /api/activities/${activity.id}`]: () => json(activity),
    [`GET /api/activities/${activity.id}/telemetry`]: telemetryResponse,
    ...extra,
  });
}

function renderApp(path: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const history = createMemoryHistory({ initialEntries: [path] });
  const router = createAppRouter(
    { queryClient, auth: { user: runner, isLoading: false } },
    history,
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { history, router, queryClient };
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('/activities/$activityId loading', () => {
  it('requests the Activity and its Activity Details in parallel before either responds', async () => {
    const pending: Array<() => void> = [];
    const deferred = (response: () => Response) => () =>
      new Promise<Response>((resolve) => pending.push(() => resolve(response())));
    const requests = stubApi({
      'GET /api/activities/42': deferred(() => json(detail())),
      'GET /api/activities/42/telemetry': deferred(() => json(telemetry())),
    });

    renderApp('/activities/42');

    await waitFor(() => expect(requests).toHaveLength(2));
    expect(requests.map((r) => r.path).sort()).toEqual([
      '/api/activities/42',
      '/api/activities/42/telemetry',
    ]);
    for (const release of pending) release();

    expect(await screen.findByRole('heading', { name: 'Track Session' })).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: /route map and sensor charts/i }),
    ).toBeInTheDocument();
  });

  it('preloads the Activity and its Activity Details when its link is hovered in the list', async () => {
    const summary: ActivitySummaryDto = {
      id: 42,
      title: 'Track Session',
      sport: 'RUN',
      startedAt: '2026-03-01T08:00:00Z',
      distance: 6.4,
      timeTakenSeconds: 1920,
      averagePaceKmh: 12,
      averageHeartRate: 158,
      calories: 480,
      source: 'FIT_UPLOAD',
      hasProtectedMetrics: true,
      workoutType: null,
    };
    const requests = stubActivity(detail(), () => json(telemetry()), {
      'GET /api/activities': () =>
        json({
          items: [summary],
          page: 0,
          size: 10,
          totalElements: 1,
          totalPages: 1,
          hasNext: false,
          hasPrevious: false,
        }),
    });
    const user = userEvent.setup();
    renderApp('/activities');

    await user.hover(await screen.findByRole('link', { name: /view track session/i }));

    await waitFor(() =>
      expect(requests.map((r) => r.path)).toEqual(
        expect.arrayContaining(['/api/activities/42', '/api/activities/42/telemetry']),
      ),
    );
  });

  it('preloads the Activity and its Activity Details when its Personal Record link is focused on the Dashboard', async () => {
    const requests = stubActivity(detail(), () => json(telemetry()), {
      'GET /api/athlete/pmc': () => json({ timeZone: 'UTC', firstDay: null, days: [] }),
      'GET /api/athlete/personal-record-progression': () => json({ progressions: [] }),
      'GET /api/dashboard': () =>
        json({
          personalRecordSlots: [
            {
              benchmarkDistance: 'ONE_KILOMETER',
              benchmarkName: '1k',
              distanceMeters: 1000,
              personalRecord: {
                bestEffortId: 501,
                activityId: 42,
                activityTitle: 'Track Session',
                activityStartedAt: '2026-03-01T08:00:00Z',
                elapsedTimeSeconds: 240,
              },
            },
          ],
        }),
    });
    renderApp('/dashboard');

    const link = await screen.findByRole('link', { name: 'Track Session' });
    act(() => link.focus());

    await waitFor(() =>
      expect(requests.map((r) => r.path)).toEqual(
        expect.arrayContaining(['/api/activities/42', '/api/activities/42/telemetry']),
      ),
    );
  });

  it('shows a uniform not-found error for an Activity the athlete cannot see', async () => {
    stubApi({
      'GET /api/activities/99': () =>
        json({ kind: 'RESOURCE_NOT_FOUND', message: 'Activity 99 not found' }, 404),
      'GET /api/activities/99/telemetry': () =>
        json({ kind: 'RESOURCE_NOT_FOUND', message: 'Activity 99 not found' }, 404),
    });
    renderApp('/activities/99');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/this activity could not be loaded/i);
    expect(alert).toHaveTextContent('Activity 99 not found');
  });
});

describe('/activities/$activityId summary', () => {
  it('shows the title, sport, start date, owner and formatted summary metrics', async () => {
    stubActivity(detail());
    renderApp('/activities/42');

    expect(await screen.findByRole('heading', { name: 'Track Session' })).toBeInTheDocument();
    expect(screen.getByText('Run')).toBeInTheDocument();
    expect(screen.getByText('1 Mar 2026')).toBeInTheDocument();
    expect(screen.getByText('by runner_bob')).toBeInTheDocument();

    const metrics = screen.getByRole('list', { name: /summary metrics/i });
    const metric = (label: string) => within(metrics).getByText(label).closest('li') as HTMLElement;
    expect(metric('Distance')).toHaveTextContent('6.40 km');
    expect(metric('Duration')).toHaveTextContent('32:00');
    expect(metric('Avg Pace')).toHaveTextContent('05:00 /km');
    expect(metric('Avg Heart Rate')).toHaveTextContent('158 bpm');
    expect(metric('Calories')).toHaveTextContent('480 kcal');
  });

  it("shows the Run's Workout Type next to its sport, and no badge without one", async () => {
    stubActivity(detail({ workoutType: 'TEMPO' }));
    renderApp('/activities/42');

    expect(await screen.findByText('Tempo')).toHaveAttribute('data-workout-type', 'TEMPO');
  });

  it('shows no Workout Type badge for an Activity without one', async () => {
    stubActivity(detail({ workoutType: null }));
    renderApp('/activities/42');

    await screen.findByRole('heading', { name: 'Track Session' });
    expect(document.querySelector('[data-workout-type]')).toBeNull();
  });

  it('renders a manual Activity without Activity Details and reserves no visualization space', async () => {
    stubActivity(detail({ source: 'MANUAL', hasProtectedMetrics: false, averageHeartRate: null }));
    renderApp('/activities/42');

    expect(await screen.findByRole('heading', { name: 'Track Session' })).toBeInTheDocument();
    const metrics = screen.getByRole('list', { name: /summary metrics/i });
    expect(within(metrics).getByText('Avg Heart Rate').closest('li')).toHaveTextContent('—');
    expect(screen.queryByRole('region', { name: /route map and sensor charts/i })).toBeNull();
  });

  describe('Run metrics', () => {
    const runMetrics = (overrides: Partial<RunMetricsDto> = {}): RunMetricsDto => ({
      movingSeconds: 3540,
      ngpMetersPerSecond: 10 / 3,
      efficiencyFactor: 1.2,
      aerobicDecouplingPercent: 4.9,
      decouplingUnavailableReason: null,
      vo2maxEstimateRaw: null,
      vo2maxEstimate: null,
      vo2maxUnavailableReason: null,
      ...overrides,
    });

    async function summaryTile(metrics: RunMetricsDto, label: string): Promise<HTMLElement> {
      stubActivity(detail({ runMetrics: metrics }));
      renderApp('/activities/42');
      const list = await screen.findByRole('list', { name: /summary metrics/i });
      return within(list).getByText(label).closest('li') as HTMLElement;
    }

    it('shows NGP as a pace and the Efficiency Factor to two decimals', async () => {
      stubActivity(detail({ runMetrics: runMetrics() }));
      renderApp('/activities/42');

      const list = await screen.findByRole('list', { name: /summary metrics/i });
      const metric = (label: string) => within(list).getByText(label).closest('li') as HTMLElement;
      // 10/3 m/s = 12 km/h = 5:00 /km.
      expect(metric('NGP')).toHaveTextContent('05:00 /km');
      expect(metric('Efficiency Factor')).toHaveTextContent('1.20');
    });

    it('shows a green Coupled badge below 5 percent', async () => {
      const tile = await summaryTile(
        runMetrics({ aerobicDecouplingPercent: 4.9 }),
        'Aerobic Decoupling',
      );

      const badge = within(tile).getByText('Coupled');
      expect(tile).toHaveTextContent('4.9%');
      expect(badge.closest('[data-status]')).toHaveAttribute('data-status', 'coupled');
      expect(badge.closest('[data-status]')?.className).toMatch(/emerald/);
    });

    it('shows an amber Drifting badge at 5 percent', async () => {
      const tile = await summaryTile(
        runMetrics({ aerobicDecouplingPercent: 5 }),
        'Aerobic Decoupling',
      );

      const badge = within(tile).getByText('Drifting');
      expect(tile).toHaveTextContent('5.0%');
      expect(badge.closest('[data-status]')).toHaveAttribute('data-status', 'drifting');
      expect(badge.closest('[data-status]')?.className).toMatch(/amber/);
    });

    it('classifies the percentage it displays, so 4.96 shows 5.0% and Drifting', async () => {
      const tile = await summaryTile(
        runMetrics({ aerobicDecouplingPercent: 4.96 }),
        'Aerobic Decoupling',
      );

      expect(tile).toHaveTextContent('5.0%');
      const badge = within(tile).getByText('Drifting');
      expect(badge.closest('[data-status]')).toHaveAttribute('data-status', 'drifting');
    });

    it('keeps 4.94, displayed as 4.9%, Coupled', async () => {
      const tile = await summaryTile(
        runMetrics({ aerobicDecouplingPercent: 4.94 }),
        'Aerobic Decoupling',
      );

      expect(tile).toHaveTextContent('4.9%');
      expect(within(tile).getByText('Coupled')).toBeInTheDocument();
    });

    it('treats negative decoupling as coupled', async () => {
      const tile = await summaryTile(
        runMetrics({ aerobicDecouplingPercent: -2 }),
        'Aerobic Decoupling',
      );

      expect(tile).toHaveTextContent('-2.0%');
      expect(within(tile).getByText('Coupled')).toBeInTheDocument();
    });

    it.each(zDecouplingUnavailableReason.options)(
      'explains why decoupling is unavailable, and the fix: %s',
      async (reason) => {
        const tile = await summaryTile(
          runMetrics({ aerobicDecouplingPercent: null, decouplingUnavailableReason: reason }),
          'Aerobic Decoupling',
        );

        expect(tile).toHaveTextContent('—');
        expect(tile).toHaveTextContent(DECOUPLING_ABSENCE[reason].reason);
        expect(tile).toHaveTextContent(DECOUPLING_ABSENCE[reason].fix);
        expect(within(tile).queryByText(/Coupled|Drifting/)).toBeNull();
      },
    );

    it('reads the not-steady reason in plain words', async () => {
      const tile = await summaryTile(
        runMetrics({ aerobicDecouplingPercent: null, decouplingUnavailableReason: 'NOT_STEADY' }),
        'Aerobic Decoupling',
      );

      expect(tile).toHaveTextContent(
        'Not steady: pace varied too much. Steady runs of 30 min or more give a value.',
      );
    });

    it('shows dashes for NGP and EF a Run could not compute', async () => {
      stubActivity(
        detail({
          runMetrics: runMetrics({
            ngpMetersPerSecond: null,
            efficiencyFactor: null,
            aerobicDecouplingPercent: null,
            decouplingUnavailableReason: 'NO_PACE_DATA',
          }),
        }),
      );
      renderApp('/activities/42');

      const list = await screen.findByRole('list', { name: /summary metrics/i });
      for (const label of ['NGP', 'Efficiency Factor']) {
        const tile = within(list).getByText(label).closest('li');
        expect(tile).toHaveTextContent('—');
        expect(tile).toHaveTextContent(DECOUPLING_ABSENCE.NO_PACE_DATA.reason);
        expect(tile).toHaveTextContent(DECOUPLING_ABSENCE.NO_PACE_DATA.fix);
      }
    });

    it('blames heart rate for a missing EF when the Run has an NGP', async () => {
      const metrics = runMetrics({
        efficiencyFactor: null,
        aerobicDecouplingPercent: null,
        decouplingUnavailableReason: 'NO_HEART_RATE',
      });
      const tile = await summaryTile(metrics, 'Efficiency Factor');

      expect(tile).toHaveTextContent('—');
      expect(tile).toHaveTextContent(DECOUPLING_ABSENCE.NO_HEART_RATE.reason);
      expect(tile.previousElementSibling).toHaveTextContent(/^NGP[^—]+\/km$/);
    });

    it('shows the VO2max Estimate after Aerobic Decoupling to one decimal, with the uncorrected value in its Term', async () => {
      const tile = await summaryTile(
        runMetrics({ vo2maxEstimateRaw: 50.34, vo2maxEstimate: 52.06 }),
        'VO2max',
      );

      expect(tile.previousElementSibling).toHaveTextContent('Aerobic Decoupling');
      expect(tile).toHaveTextContent('52.1');
      expect(within(tile).getByRole('button', { name: '52.1' })).toHaveAccessibleDescription(
        /Before adjusting to match your race results: 50\.3 ml\/kg\/min\.$/,
      );
    });

    it('shows the uncorrected estimate, labelled, while the Correction Factor is not yet known', async () => {
      const tile = await summaryTile(runMetrics({ vo2maxEstimateRaw: 50.34 }), 'VO2max');

      expect(tile).toHaveTextContent('50.3');
      expect(tile).toHaveTextContent('Uncorrected');
    });

    it.each(zVo2MaxUnavailableReason.options)(
      'explains why there is no VO2max Estimate, and the fix: %s',
      async (reason) => {
        const copy = VO2MAX_ABSENCE[reason];
        const tile = await summaryTile(runMetrics({ vo2maxUnavailableReason: reason }), 'VO2max');

        expect(tile).toHaveTextContent('—');
        expect(tile).toHaveTextContent(copy.reason);
        const link = within(tile).queryByRole('link');
        if (copy.fixAt) {
          expect(link).toHaveAccessibleName(copy.fix);
          expect(link).toHaveAttribute('href', copy.fixAt);
        } else {
          expect(link).toBeNull();
          expect(tile).toHaveTextContent(copy.fix);
        }
      },
    );

    it('links a missing heart-rate Threshold to the settings page', async () => {
      const tile = await summaryTile(
        runMetrics({ vo2maxUnavailableReason: 'NO_HEART_RATE_THRESHOLDS' }),
        'VO2max',
      );

      expect(tile).toHaveTextContent('No heart-rate Thresholds');
      expect(
        within(tile).getByRole('link', { name: 'Add Max and Resting HR in Settings.' }),
      ).toHaveAttribute('href', '/settings');
    });

    it('shows a dash alone before the estimate is computed', async () => {
      const tile = await summaryTile(runMetrics(), 'VO2max');

      expect(tile).toHaveTextContent(/^VO2max—$/);
    });

    it('makes every derived tile label a Term and explains them below the tiles', async () => {
      stubActivity(
        detail({
          runMetrics: runMetrics(),
          trainingLoad: { value: 87.4, method: 'RTSS' },
          minStaminaPct: 24.6,
        }),
      );
      renderApp('/activities/42');

      const list = await screen.findByRole('list', { name: /summary metrics/i });
      for (const label of [
        'NGP',
        'Efficiency Factor',
        'Aerobic Decoupling',
        'VO2max',
        'Training Load',
        'Min Stamina',
      ]) {
        expect(within(list).getByRole('button', { name: label })).toHaveAccessibleDescription();
      }
      const explainer = screen.getByRole('region', { name: 'About these metrics' });
      expect(within(explainer).getByRole('button', { name: 'How to read this' })).toHaveAttribute(
        'aria-expanded',
        'false',
      );
    });

    it('leaves no native title tooltip on the page', async () => {
      stubActivity(
        detail({
          runMetrics: runMetrics({ vo2maxEstimateRaw: 50.34, vo2maxEstimate: 52.06 }),
          trainingLoad: { value: 87.4, method: 'RTSS' },
        }),
      );
      renderApp('/activities/42');

      await screen.findByRole('list', { name: /summary metrics/i });
      expect(document.querySelector('[title]')).toBeNull();
    });

    it('adds no Run metric tiles without Run metrics', async () => {
      stubActivity(detail({ runMetrics: null }));
      renderApp('/activities/42');

      const list = await screen.findByRole('list', { name: /summary metrics/i });
      expect(within(list).getAllByRole('listitem')).toHaveLength(5);
      expect(within(list).queryByText('NGP')).toBeNull();
      expect(within(list).queryByText('Efficiency Factor')).toBeNull();
      expect(within(list).queryByText('Aerobic Decoupling')).toBeNull();
      expect(within(list).queryByText('VO2max')).toBeNull();
      expect(screen.queryByRole('region', { name: 'About these metrics' })).toBeNull();
    });
  });

  describe('Training Load', () => {
    async function trainingLoadTile(overrides: Partial<ActivityDetailDto>): Promise<HTMLElement> {
      stubActivity(detail(overrides));
      renderApp('/activities/42');
      const list = await screen.findByRole('list', { name: /summary metrics/i });
      return within(list).getByText('Training Load').closest('li') as HTMLElement;
    }

    it.each([
      ['RTSS', 87.4, '87 · rTSS'],
      ['RSS', 112.5, '113 · RSS'],
      ['HRSS', 63.34, '63 · HRSS'],
    ] as const)(
      'shows a %s load rounded to an integer with its method',
      async (method, value, shown) => {
        const tile = await trainingLoadTile({ trainingLoad: { value, method } });

        expect(tile).toHaveTextContent(shown);
      },
    );

    it.each(zTrainingLoadUnavailableReason.options)(
      'explains why there is no Training Load, and the fix: %s',
      async (reason) => {
        const copy = TRAINING_LOAD_ABSENCE[reason];
        const tile = await trainingLoadTile({ trainingLoadUnavailableReason: reason });

        expect(tile).toHaveTextContent('No Training Load');
        expect(tile).toHaveTextContent(copy.reason);
        const link = within(tile).queryByRole('link');
        if (copy.fixAt) {
          expect(link).toHaveAccessibleName(copy.fix);
          expect(link).toHaveAttribute('href', copy.fixAt);
        } else {
          expect(link).toBeNull();
          expect(tile).toHaveTextContent(copy.fix);
        }
      },
    );

    it('makes the Training Load Method a Term', async () => {
      const tile = await trainingLoadTile({ trainingLoad: { value: 87.4, method: 'RTSS' } });

      expect(within(tile).getByRole('button', { name: 'rTSS' })).toHaveAccessibleDescription(
        /threshold pace/,
      );
    });

    it.each(['RIDE', 'SWIM', 'WORKOUT'] as const)(
      'does not blame power for a %s, whose power never counts',
      async (sport) => {
        const tile = await trainingLoadTile({
          sport,
          trainingLoadUnavailableReason: 'NO_USABLE_STREAM',
        });

        expect(tile).toHaveTextContent('No usable heart rate');
        expect(tile).not.toHaveTextContent(/power/i);
      },
    );

    it.each(['WALK', 'HIKE'] as const)('names heart rate or power for a %s', async (sport) => {
      const tile = await trainingLoadTile({
        sport,
        trainingLoadUnavailableReason: 'NO_USABLE_STREAM',
      });

      expect(tile).toHaveTextContent('No usable heart rate or power');
    });

    it('links to the settings page when heart-rate Thresholds contradict each other', async () => {
      const tile = await trainingLoadTile({
        trainingLoadUnavailableReason: 'INCONSISTENT_THRESHOLDS',
      });

      expect(tile).toHaveTextContent('No Training Load');
      expect(tile).toHaveTextContent(
        'Max HR and lactate threshold heart rate (LTHR) must be above Resting HR',
      );
      expect(within(tile).getByRole('link', { name: /settings/i })).toHaveAttribute(
        'href',
        '/settings',
      );
      expect(tile).not.toHaveTextContent(/missing thresholds/i);
    });

    it('links to the settings page when Thresholds are missing', async () => {
      const tile = await trainingLoadTile({ trainingLoadUnavailableReason: 'NO_THRESHOLDS' });

      expect(tile).toHaveTextContent('No Training Load');
      expect(tile).toHaveTextContent('Missing Thresholds');
      expect(within(tile).getByRole('link', { name: /settings/i })).toHaveAttribute(
        'href',
        '/settings',
      );
    });

    it('adds no tile while the Training Load is not computed yet', async () => {
      stubActivity(detail({ trainingLoad: null, trainingLoadUnavailableReason: null }));
      renderApp('/activities/42');

      const list = await screen.findByRole('list', { name: /summary metrics/i });
      expect(within(list).queryByText('Training Load')).toBeNull();
    });
  });

  describe('Min Stamina', () => {
    it('shows the lowest Stamina the Run reached as a whole percentage, after the other tiles', async () => {
      stubActivity(detail({ minStaminaPct: 24.6 }));
      renderApp('/activities/42');

      const list = await screen.findByRole('list', { name: /summary metrics/i });
      const tiles = within(list).getAllByRole('listitem');
      expect(tiles).toHaveLength(6);
      expect(tiles.at(-1)).toHaveTextContent('Min Stamina');
      expect(tiles.at(-1)).toHaveTextContent('25%');
    });

    it('adds no tile when the Run has no Stamina stream', async () => {
      stubActivity(detail({ minStaminaPct: null }));
      renderApp('/activities/42');

      const list = await screen.findByRole('list', { name: /summary metrics/i });
      expect(within(list).queryByText('Min Stamina')).toBeNull();
    });
  });

  describe('Conditions', () => {
    const conditions: ActivityConditionsDto = {
      deviceTemperatureC: 24,
      ambientTemperatureC: 18,
      wristHeatCorrectionC: 6,
      meanAltitudeM: 312.4,
      heatAcclimationPct: 50,
      altitudeAcclimationPct: 7.142857142857143,
    };

    async function conditionsList(): Promise<HTMLElement> {
      return screen.findByRole('list', { name: /conditions/i });
    }

    it('shows the Ambient Temperature with the watch reading and wrist correction, the Mean Altitude and acclimation', async () => {
      stubActivity(detail({ conditions }));
      renderApp('/activities/42');

      const tiles = within(await conditionsList()).getAllByRole('listitem');
      expect(tiles.map((tile) => tile.textContent)).toEqual([
        'Temperature≈18 °Cwatch 24 °C, −6 °C wrist correction',
        'Avg Altitude312 m',
        'Heat Acclimation50%',
        'Altitude Acclimation7%',
      ]);
      for (const [label, defines] of [
        ['Temperature', /6 °C for wrist heat/],
        ['Heat Acclimation', /22 °C/],
        ['Altitude Acclimation', /800 m/],
      ] as const) {
        expect(
          within(await conditionsList()).getByRole('button', { name: label }),
        ).toHaveAccessibleDescription(defines);
      }
    });

    it('rounds temperatures to whole degrees and never shows a negative zero', async () => {
      stubActivity(
        detail({
          conditions: { ...conditions, deviceTemperatureC: 5.6, ambientTemperatureC: -0.4 },
        }),
      );
      renderApp('/activities/42');

      const temperature = within(await conditionsList()).getAllByRole('listitem')[0];
      expect(temperature).toHaveTextContent('≈0 °C');
      expect(temperature).toHaveTextContent('watch 6 °C, −6 °C wrist correction');
    });

    it('shows no acclimation tile at 0 percent or before the first exposed day', async () => {
      stubActivity(
        detail({
          conditions: { ...conditions, heatAcclimationPct: 0, altitudeAcclimationPct: null },
        }),
      );
      renderApp('/activities/42');

      const list = await conditionsList();
      expect(within(list).getAllByRole('listitem')).toHaveLength(2);
      expect(within(list).queryByText(/acclimation/i)).toBeNull();
    });

    it('shows no temperature tile without a temperature, and no altitude tile without one', async () => {
      stubActivity(
        detail({
          conditions: {
            ...conditions,
            deviceTemperatureC: null,
            ambientTemperatureC: null,
            meanAltitudeM: null,
          },
        }),
      );
      renderApp('/activities/42');

      const list = await conditionsList();
      expect(within(list).queryByText('Temperature')).toBeNull();
      expect(within(list).queryByText('Avg Altitude')).toBeNull();
      expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    });

    const unknown: ActivityConditionsDto = {
      deviceTemperatureC: null,
      ambientTemperatureC: null,
      wristHeatCorrectionC: 6,
      meanAltitudeM: null,
      heatAcclimationPct: null,
      altitudeAcclimationPct: 0,
    };

    it.each([
      ['nothing is known', unknown],
      ['the conditions are not computed yet', null],
    ])('renders no Conditions group when %s', async (_, value) => {
      stubActivity(detail({ conditions: value }));
      renderApp('/activities/42');

      await screen.findByRole('list', { name: /summary metrics/i });
      expect(screen.queryByRole('list', { name: /conditions/i })).toBeNull();
    });
  });

  it('links to the edit screen', async () => {
    stubActivity(detail());
    renderApp('/activities/42');

    expect(await screen.findByRole('link', { name: /edit/i })).toHaveAttribute(
      'href',
      '/activities/42/edit',
    );
  });

  it('links a Run with a route to its Race Split Plan', async () => {
    stubActivity(detail(), () => json(telemetry()));
    renderApp('/activities/42');

    expect(await screen.findByRole('link', { name: 'Split plan' })).toHaveAttribute(
      'href',
      '/activities/42/split-plan',
    );
  });

  it('offers no Race Split Plan for a Ride or for an Activity without a route', async () => {
    stubActivity(detail({ sport: 'RIDE' }), () => json({ ...telemetry(), sport: 'RIDE' }));
    renderApp('/activities/42');
    await screen.findByRole('link', { name: /edit/i });
    expect(screen.queryByRole('link', { name: 'Split plan' })).toBeNull();
  });

  it('offers no Race Split Plan for a manual Run without Activity Details', async () => {
    stubActivity(detail({ source: 'MANUAL' }));
    renderApp('/activities/42');
    await screen.findByRole('link', { name: /edit/i });
    expect(screen.queryByRole('link', { name: 'Split plan' })).toBeNull();
  });

  it('deletes the Activity after confirmation and returns to the Activity list', async () => {
    const requests = stubActivity(detail(), notFound, {
      'DELETE /api/activities/42': () => new Response(null, { status: 204 }),
      'GET /api/activities': () =>
        json({
          items: [],
          page: 0,
          size: 10,
          totalElements: 0,
          totalPages: 0,
          hasNext: false,
          hasPrevious: false,
        }),
    });
    const user = userEvent.setup();
    const { history } = renderApp('/activities/42');

    await user.click(await screen.findByRole('button', { name: /^delete$/i }));
    const dialog = await screen.findByRole('alertdialog', { name: /delete activity/i });
    await user.click(within(dialog).getByRole('button', { name: /^delete$/i }));

    await waitFor(() => expect(history.location.pathname).toBe('/activities'));
    expect(requests).toContainEqual({ method: 'DELETE', path: '/api/activities/42' });
  });
});

describe('/activities/$activityId Best Efforts', () => {
  it('lists each Best Effort with its formatted duration, pace and EffortWindow', async () => {
    stubActivity(detail({ bestEfforts: [oneKilometerEffort, fiveKilometerEffort] }));
    renderApp('/activities/42');

    const table = await screen.findByRole('table', { name: /best efforts/i });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('1k');
    expect(rows[0]).toHaveTextContent('04:00');
    expect(rows[0]).toHaveTextContent('04:00 /km');
    expect(rows[0]).toHaveTextContent('00:10 – 04:10');
    expect(rows[0]).toHaveTextContent('0.12 – 1.12 km');
    expect(rows[1]).toHaveTextContent('5k');
    expect(rows[1]).toHaveTextContent('20:50');
    expect(rows[1]).toHaveTextContent('04:10 /km');
  });

  it('toggles the selected Best Effort by click and by Enter or Space', async () => {
    stubActivity(detail({ bestEfforts: [oneKilometerEffort, fiveKilometerEffort] }));
    const user = userEvent.setup();
    renderApp('/activities/42');

    const oneK = await screen.findByRole('button', { name: /1k best effort/i });
    const fiveK = screen.getByRole('button', { name: /5k best effort/i });
    expect(oneK).toHaveAttribute('aria-pressed', 'false');

    await user.click(oneK.closest('tr') as HTMLElement);
    expect(oneK).toHaveAttribute('aria-pressed', 'true');

    fiveK.focus();
    await user.keyboard('{Enter}');
    expect(fiveK).toHaveAttribute('aria-pressed', 'true');
    expect(oneK).toHaveAttribute('aria-pressed', 'false');

    await user.keyboard(' ');
    expect(fiveK).toHaveAttribute('aria-pressed', 'false');
  });

  it('activates the toggle button itself exactly once per click', async () => {
    stubActivity(detail({ bestEfforts: [oneKilometerEffort] }));
    const user = userEvent.setup();
    renderApp('/activities/42');

    const oneK = await screen.findByRole('button', { name: /1k best effort/i });
    await user.click(oneK);
    expect(oneK).toHaveAttribute('aria-pressed', 'true');

    await user.click(oneK);
    expect(oneK).toHaveAttribute('aria-pressed', 'false');
  });

  it('paces a Best Effort over its Benchmark Distance, as the Dashboard does for Personal Records', async () => {
    // The sampled EffortWindow overshoots the 1k Benchmark Distance by 250 m; pace stays nominal.
    const overshootingEffort: ActivityBestEffortDto = {
      ...oneKilometerEffort,
      window: { ...oneKilometerEffort.window, endDistanceMeters: 1370 },
    };
    stubActivity(detail({ bestEfforts: [overshootingEffort] }));
    renderApp('/activities/42');

    const table = await screen.findByRole('table', { name: /best efforts/i });
    const [row] = within(table).getAllByRole('row').slice(1);
    expect(row).toHaveTextContent('04:00 /km');
  });

  it('omits the Best Efforts table when the Activity has none', async () => {
    stubActivity(detail());
    renderApp('/activities/42');

    await screen.findByRole('heading', { name: 'Track Session' });
    expect(screen.queryByRole('table', { name: /best efforts/i })).toBeNull();
  });
});

describe('/activities/$activityId Laps', () => {
  it('lists two or more device Laps with formatted, tabular metrics', async () => {
    stubActivity(
      detail({
        laps: [
          lap(1),
          lap(2, {
            distance: 1.25,
            timeTakenSeconds: 3725,
            averagePaceKmh: null,
            averageHeartRate: null,
            elevationGainMeters: null,
          }),
        ],
      }),
    );
    renderApp('/activities/42');

    const table = await screen.findByRole('table', { name: /laps/i });
    const [, first, second] = within(table).getAllByRole('row');
    expect(first).toHaveTextContent('1');
    expect(first).toHaveTextContent('1.00 km');
    expect(first).toHaveTextContent('05:00');
    expect(first).toHaveTextContent('05:00 /km');
    expect(first).toHaveTextContent('150 bpm');
    expect(first).toHaveTextContent('+12.5 m');
    expect(second).toHaveTextContent('1.25 km');
    expect(second).toHaveTextContent('01:02:05');
    expect(within(second as HTMLElement).getAllByText('—')).toHaveLength(3);
  });

  it('hides the Laps table when the device recorded a single Lap', async () => {
    stubActivity(detail({ laps: [lap(1)] }));
    renderApp('/activities/42');

    await screen.findByRole('heading', { name: 'Track Session' });
    expect(screen.queryByRole('table', { name: /laps/i })).toBeNull();
  });
});

describe('/activities/$activityId Intervals', () => {
  const interval = (
    intervalNumber: number,
    kind: 'WORK' | 'RECOVERY',
    overrides: Partial<DetectedIntervalDto> = {},
  ): DetectedIntervalDto => ({
    intervalNumber,
    kind,
    startIndex: 0,
    endIndex: 180,
    startTimeSeconds: 0,
    endTimeSeconds: 180,
    movingSeconds: 180,
    distanceMeters: 800.4,
    averageGapMetersPerSecond: 4.5,
    averageHeartRate: 171.6,
    averagePowerWatts: null,
    decouplingPct: 2.34,
    ...overrides,
  });

  it('lists Detected Intervals with work rows marked and missing values dashed', async () => {
    stubActivity(
      detail({
        detectedIntervals: [
          interval(1, 'WORK'),
          interval(2, 'RECOVERY', {
            movingSeconds: 120,
            distanceMeters: null,
            averageGapMetersPerSecond: 2.5,
            averageHeartRate: null,
            averagePowerWatts: 210.4,
            decouplingPct: null,
          }),
        ],
      }),
    );
    renderApp('/activities/42');

    const table = await screen.findByRole('table', { name: /intervals/i });
    // The Grade-Adjusted pace and Decoupling columns define themselves.
    expect(within(table).getByRole('button', { name: 'Pace' })).toHaveAccessibleDescription(
      /Grade-Adjusted Pace/,
    );
    expect(within(table).getByRole('button', { name: 'Decoupling' })).toHaveAccessibleDescription(
      /Efficiency Factor/,
    );
    const [, work, recovery] = within(table).getAllByRole('row');
    expect(work).toHaveAttribute('data-kind', 'WORK');
    expect(work).toHaveTextContent('Work');
    expect(work).toHaveTextContent('800 m');
    expect(work).toHaveTextContent('03:00');
    expect(work).toHaveTextContent('03:42 /km');
    expect(work).toHaveTextContent('172 bpm');
    expect(work).toHaveTextContent('2.3%');
    expect(recovery).toHaveAttribute('data-kind', 'RECOVERY');
    expect(recovery).toHaveTextContent('Recovery');
    expect(recovery).toHaveTextContent('02:00');
    expect(recovery).toHaveTextContent('06:40 /km');
    expect(recovery).toHaveTextContent('210 W');
    expect(within(recovery as HTMLElement).getAllByText('—')).toHaveLength(3);
  });

  it('hides the Intervals table when no Detected Intervals were found', async () => {
    stubActivity(detail());
    renderApp('/activities/42');

    await screen.findByRole('heading', { name: 'Track Session' });
    expect(screen.queryByRole('table', { name: /intervals/i })).toBeNull();
  });
});

describe('/activities/$activityId Activity History', () => {
  it('lists Activity History Entries chronologically in an accessible dialog', async () => {
    const history: ActivityHistoryEntryDto[] = [
      {
        id: 1,
        createdAt: '2026-03-01T09:00:00Z',
        change: { kind: 'CREATED', source: 'FIT_UPLOAD', parserVersion: 1, lapCount: 3 },
      },
      {
        id: 2,
        createdAt: '2026-03-02T10:00:00Z',
        change: { kind: 'EDITED', fields: [{ kind: 'TITLE', from: 'A', to: 'Track Session' }] },
      },
      {
        id: 3,
        createdAt: '2026-03-03T10:00:00Z',
        change: {
          kind: 'UPGRADED',
          details: { kind: 'PARSER_VERSION_UPGRADED', from: 1, to: 2 },
          laps: null,
        },
      },
      {
        id: 4,
        createdAt: '2026-03-04T10:00:00Z',
        change: { kind: 'BATCH_EDITED', fields: [{ kind: 'SPORT', from: 'RUN', to: 'WALK' }] },
      },
      {
        id: 5,
        createdAt: '2026-03-05T10:00:00Z',
        change: { kind: 'LEGACY', changeType: 'EDITED', description: 'title: A, B -> C' },
      },
    ];
    stubActivity(detail({ history }));
    const user = userEvent.setup();
    renderApp('/activities/42');

    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(await screen.findByRole('button', { name: /activity history/i }));

    const dialog = await screen.findByRole('dialog', { name: /activity history/i });
    const entries = within(dialog).getAllByRole('listitem');
    expect(
      entries.map(
        (e) => within(e).getByText(/^(created|edited|upgraded|batch edited)$/i).textContent,
      ),
    ).toEqual(['Created', 'Edited', 'Upgraded', 'Batch edited', 'Edited']);
    entries.forEach((entry, i) => {
      expect(entry).toHaveTextContent(describeActivityChange(history[i]!.change));
    });
    expect(entries[0]).toHaveTextContent('1 Mar 2026');

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('explains when an Activity has no history yet', async () => {
    stubActivity(detail());
    const user = userEvent.setup();
    renderApp('/activities/42');

    await user.click(await screen.findByRole('button', { name: /activity history/i }));
    const dialog = await screen.findByRole('dialog', { name: /activity history/i });
    expect(dialog).toHaveTextContent(/no history/i);
  });
});
