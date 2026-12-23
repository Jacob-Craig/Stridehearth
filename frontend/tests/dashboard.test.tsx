import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  CriticalSpeedFitDto,
  CriticalSpeedResponseDto,
  DashboardResponseDto,
  LoadFocusResponseDto,
  LoadFocusWindowDto,
  PersonalRecordDto,
  PersonalRecordProgressionResponseDto,
  PersonalRecordSlotDto,
  PersonalRecordStepDto,
  PmcResponseDto,
  RacePredictionDto,
  RacePrognosisResponseDto,
  UserResponseDto,
} from '../src/api/generated/types.gen';
import { createAppRouter } from '../src/router';
import { stubColourScheme } from './support/colourScheme';
import { pmcSeries, renderedPmcCharts } from './support/fakePmcChart';
import { progressionCharts } from './support/fakeProgressionChart';

vi.mock('../src/features/pmc/pmcChart', () =>
  import('./support/fakePmcChart').then((m) => m.fakePmcChartModule),
);
vi.mock('../src/features/pr-progression/progressionChart', () =>
  import('./support/fakeProgressionChart').then((m) => m.fakeProgressionChartModule),
);

const NO_PMC: PmcResponseDto = { timeZone: 'Europe/London', firstDay: null, days: [] };

const BENCHMARKS: ReadonlyArray<
  Pick<PersonalRecordSlotDto, 'benchmarkDistance' | 'benchmarkName' | 'distanceMeters'>
> = [
  { benchmarkDistance: 'FOUR_HUNDRED_METERS', benchmarkName: '400m', distanceMeters: 400 },
  { benchmarkDistance: 'ONE_KILOMETER', benchmarkName: '1k', distanceMeters: 1000 },
  { benchmarkDistance: 'ONE_MILE', benchmarkName: '1 mile', distanceMeters: 1609.344 },
  { benchmarkDistance: 'FIVE_KILOMETERS', benchmarkName: '5k', distanceMeters: 5000 },
  { benchmarkDistance: 'TEN_KILOMETERS', benchmarkName: '10k', distanceMeters: 10000 },
  { benchmarkDistance: 'HALF_MARATHON', benchmarkName: 'Half-Marathon', distanceMeters: 21097.5 },
];

function dashboardWith(
  records: Partial<Record<PersonalRecordSlotDto['benchmarkDistance'], PersonalRecordDto>>,
): DashboardResponseDto {
  return {
    personalRecordSlots: BENCHMARKS.map((b) => ({
      ...b,
      personalRecord: records[b.benchmarkDistance] ?? null,
    })),
  };
}

const fiveKRecord: PersonalRecordDto = {
  bestEffortId: 501,
  activityId: 42,
  activityTitle: 'Fast 5k Race',
  activityStartedAt: '2026-04-10T09:00:00Z',
  elapsedTimeSeconds: 1200,
};

function progressionWith(
  records: Partial<Record<PersonalRecordSlotDto['benchmarkDistance'], PersonalRecordStepDto[]>>,
): PersonalRecordProgressionResponseDto {
  return {
    progressions: BENCHMARKS.map((b) => ({ ...b, records: records[b.benchmarkDistance] ?? [] })),
  };
}

const step = (activityId: number, startedAt: string, seconds: number): PersonalRecordStepDto => ({
  activityId,
  activityTitle: `Record run ${activityId}`,
  activityStartedAt: startedAt,
  elapsedTimeSeconds: seconds,
});

const TRAINING_LOAD = '/analytics/training-load';
const PERFORMANCE = '/analytics/performance';
const DASHBOARD_URL = '/api/dashboard';
const PROGRESSION_URL = '/api/athlete/personal-record-progression';
const PMC_URL = '/api/athlete/pmc';
const PEAK_EFFORTS_URL = '/api/athlete/peak-efforts';
const CRITICAL_SPEED_URL = '/api/athlete/critical-speed';

// An athlete with no Peak Efforts and so no Critical Speed model: the Pace-Duration Curve's empty state.
const NO_PEAK_EFFORTS = { windowDays: 90, pace: [], power: [] };
const RACE_PROGNOSIS_URL = '/api/athlete/race-prognosis';
const LOAD_FOCUS_URL = '/api/athlete/load-focus';

const CORRIDORS: LoadFocusResponseDto['corridors'] = [
  { zone: 1, lowerShare: 0.75, upperShare: 0.85 },
  { zone: 2, lowerShare: 0, upperShare: 0.05 },
  { zone: 3, lowerShare: 0.15, upperShare: 0.2 },
];

function focusWindow(
  z1Minutes: number,
  z2Minutes: number,
  z3Minutes: number,
  distribution: LoadFocusWindowDto['distribution'],
): LoadFocusWindowDto {
  const total = z1Minutes + z2Minutes + z3Minutes;
  const share = (minutes: number) => (total === 0 ? null : minutes / total);
  return {
    zone1Seconds: z1Minutes * 60,
    zone2Seconds: z2Minutes * 60,
    zone3Seconds: z3Minutes * 60,
    zone1Share: share(z1Minutes),
    zone2Share: share(z2Minutes),
    zone3Share: share(z3Minutes),
    distribution,
  };
}

function loadFocusWith(
  sevenDay: LoadFocusWindowDto,
  twentyEightDay: LoadFocusWindowDto,
): LoadFocusResponseDto {
  return {
    timeZone: 'Europe/London',
    corridors: CORRIDORS,
    minLabelledSeconds: 3600,
    days: [{ date: '2026-11-24', sevenDay, twentyEightDay }],
  };
}

const NO_LOAD_FOCUS = loadFocusWith(focusWindow(0, 0, 0, null), focusWindow(0, 0, 0, null));
const NO_RACE_PROGNOSIS: RacePrognosisResponseDto = { current: null, days: [] };

const NO_CRITICAL_SPEED: CriticalSpeedResponseDto = {
  asOf: '2026-11-24',
  windowDays: 90,
  pace: {
    status: 'INSUFFICIENT_POINTS',
    criticalValue: null,
    reserveCapacity: null,
    pointCount: 0,
    points: [],
    rSquared: null,
  },
  power: null,
};

const criticalSpeedWith = (pace: CriticalSpeedFitDto): CriticalSpeedResponseDto => ({
  ...NO_CRITICAL_SPEED,
  pace,
});

const prediction = (
  distance: RacePredictionDto['distance'],
  meters: number,
  seconds: number,
): RacePredictionDto => ({
  distance,
  meters,
  vdotSeconds: seconds,
  predictedSeconds: seconds,
  enduranceFactor: 1,
  courseFactor: 1,
});

const PROGNOSIS_TODAY: RacePrognosisResponseDto = {
  current: {
    day: '2026-11-20',
    effectiveVo2max: 50,
    marathonShapePct: 80,
    predictions: [
      prediction('FIVE_K', 5000, 1215),
      prediction('TEN_K', 10000, 2530),
      prediction('HALF_MARATHON', 21097.5, 5702),
      prediction('MARATHON', 42195, 12000),
    ],
  },
  days: [
    {
      day: '2026-11-20',
      fiveKSeconds: 1215,
      tenKSeconds: 2530,
      halfSeconds: 5702,
      marathonSeconds: 12000,
    },
  ],
};

// An athlete whose time zone is already set, so the app sends no one-off time-zone request.
const runner: UserResponseDto = {
  id: 1,
  username: 'runner_bob',
  email: 'bob@example.com',
  timeZone: 'Europe/London',
  administrator: false,
};

type Stubbed<T> = T | { status: number };

/**
 * Serves the Dashboard, the Personal Record Progression and the PMC (and an empty Pace-Duration Curve and Race Prognosis): each call to a URL takes the next
 * of its responses, repeating the last.
 */
function stubDashboardApi(
  responses: ReadonlyArray<Stubbed<DashboardResponseDto>>,
  progressions: ReadonlyArray<Stubbed<PersonalRecordProgressionResponseDto>> = [
    progressionWith({}),
  ],
  pmc: ReadonlyArray<Stubbed<PmcResponseDto>> = [NO_PMC],
  loadFocus: ReadonlyArray<Stubbed<LoadFocusResponseDto>> = [NO_LOAD_FOCUS],
  criticalSpeed: ReadonlyArray<Stubbed<CriticalSpeedResponseDto>> = [NO_CRITICAL_SPEED],
  racePrognosis: ReadonlyArray<Stubbed<RacePrognosisResponseDto>> = [NO_RACE_PROGNOSIS],
) {
  const lists: Record<string, ReadonlyArray<Stubbed<object>>> = {
    [DASHBOARD_URL]: responses,
    [PROGRESSION_URL]: progressions,
    [PMC_URL]: pmc,
    [PEAK_EFFORTS_URL]: [NO_PEAK_EFFORTS],
    [CRITICAL_SPEED_URL]: criticalSpeed,
    [RACE_PROGNOSIS_URL]: racePrognosis,
    [LOAD_FOCUS_URL]: loadFocus,
  };
  const served = new Map<string, number>();
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString();
    const list = lists[url];
    if (!list) throw new Error(`Unexpected request to ${url}`);
    const call = served.get(url) ?? 0;
    served.set(url, call + 1);
    const next = list[Math.min(call, list.length - 1)];
    if (next && 'status' in next && typeof next.status === 'number') {
      return new Response(JSON.stringify({ kind: 'BAD_REQUEST', message: 'Server exploded' }), {
        status: next.status,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify(next), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const callsTo = (fetchMock: ReturnType<typeof stubDashboardApi>, url: string) =>
  fetchMock.mock.calls.filter(([input]) => String(input) === url).length;

function renderApp(path: string, user: UserResponseDto, queryClient = newQueryClient()) {
  const history = createMemoryHistory({ initialEntries: [path] });
  const router = createAppRouter({ queryClient, auth: { user, isLoading: false } }, history);
  const { unmount } = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { history, router, queryClient, unmount };
}

function newQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

async function findCard(benchmarkName: string) {
  return screen.findByRole('article', { name: benchmarkName });
}

async function prCards() {
  const section = await screen.findByRole('region', { name: 'Running Personal Records' });
  return within(section).getAllByRole('article');
}

async function findTile(title: string) {
  const section = await screen.findByRole('region', { name: 'Today at a glance' });
  return within(section).getByRole('article', { name: title });
}

describe('Dashboard', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    renderedPmcCharts.reset();
    progressionCharts.reset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('redirects / to /dashboard', async () => {
    stubDashboardApi([dashboardWith({})]);
    const { history } = renderApp('/', runner);

    await waitFor(() => expect(history.location.pathname).toBe('/dashboard'));
    expect(
      await screen.findByRole('heading', { name: /dashboard/i, level: 1 }),
    ).toBeInTheDocument();
  });

  it('renders all six benchmark slots as empty states, the four headline tiles and the Weekly placeholder', async () => {
    stubDashboardApi([dashboardWith({})]);
    renderApp('/dashboard', runner);

    const cards = await prCards();
    expect(cards.map((c) => within(c).getByRole('heading').textContent)).toEqual([
      '400m',
      '1k',
      '1 mile',
      '5k',
      '10k',
      'Half-Marathon',
    ]);
    for (const card of cards) {
      expect(within(card).getByText(/no record yet/i)).toBeInTheDocument();
      expect(within(card).queryByRole('link')).not.toBeInTheDocument();
    }
    expect(within(await findCard('1 mile')).getByText('1,609.344 m')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /weekly activity summary.*coming soon/i }),
    ).toBeInTheDocument();
    const tiles = within(screen.getByRole('region', { name: 'Today at a glance' }));
    expect(
      tiles.getAllByRole('article').map((tile) => within(tile).getByRole('heading').textContent),
    ).toEqual(['Form today', 'Training focus', 'Race Prognosis', 'Critical Speed']);
    // The full charts have moved to Analytics, and the Dashboard says where.
    expect(
      screen.queryByRole('heading', { name: 'Performance Management Chart' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'Personal Record Progression' }),
    ).not.toBeInTheDocument();
    expect(tiles.getByRole('link', { name: 'Analytics' })).toHaveAttribute('href', '/analytics');
    expect(screen.queryByText(/performance trends/i)).not.toBeInTheDocument();
  });

  it('links each headline tile to its chart on its Analytics page', async () => {
    stubDashboardApi([dashboardWith({})]);
    renderApp('/dashboard', runner);

    const tile = await findTile('Form today');
    expect(
      within(tile).getByRole('link', { name: 'View chart: Performance Management Chart' }),
    ).toHaveAttribute('href', '/analytics/training-load#pmc-heading');
    expect(
      within(await findTile('Training focus')).getByRole('link', {
        name: 'View chart: Polarized Load Focus',
      }),
    ).toHaveAttribute('href', '/analytics/training-load#load-focus-heading');
    expect(
      within(await findTile('Race Prognosis')).getByRole('link', {
        name: 'View chart: Race Prognosis',
      }),
    ).toHaveAttribute('href', '/analytics/racing#race-prognosis-heading');
    expect(
      within(await findTile('Critical Speed')).getByRole('link', {
        name: 'View chart: Pace-Duration Curve',
      }),
    ).toHaveAttribute('href', '/analytics/performance#pdc-heading');
    expect(screen.getByRole('link', { name: 'Personal Record Progression' })).toHaveAttribute(
      'href',
      '/analytics/performance#pr-progression-heading',
    );
  });

  describe('headline tiles', () => {
    it("shows today's Form and Form Zone, with Fitness and its 7-day change", async () => {
      const pmc = pmcSeries(30);
      const today = pmc.days.at(-1)!;
      const weekAgo = pmc.days.at(-8)!;
      pmc.days[pmc.days.length - 1] = { ...today, tsb: -12.34, ctl: weekAgo.ctl + 1.26 };
      stubDashboardApi([dashboardWith({})], undefined, [pmc]);
      renderApp('/dashboard', runner);

      const tile = await findTile('Form today');
      await waitFor(() => expect(within(tile).getByText('-12.3')).toBeInTheDocument());
      expect(within(tile).getByText('Optimal')).toBeInTheDocument();
      expect(within(tile).getByText('Building fitness.')).toBeInTheDocument();
      expect(tile).toHaveTextContent(
        `Fitness (CTL) ${(weekAgo.ctl + 1.26).toFixed(1)} · ↑up 1.3 in 7 days`,
      );
      expect(
        within(tile).getByRole('button', { name: 'Fitness (CTL)' }),
      ).toHaveAccessibleDescription(/CTL, Chronic Training Load: Your Fitness/);
    });

    it('says Form needs runs and Thresholds, and links to both', async () => {
      stubDashboardApi([dashboardWith({})]);
      renderApp('/dashboard', runner);

      const tile = await findTile('Form today');
      expect(
        await within(tile).findByText(/no training load yet: it needs runs and your thresholds/i),
      ).toBeInTheDocument();
      expect(within(tile).getByRole('link', { name: 'Import a run' })).toHaveAttribute(
        'href',
        '/activities/import',
      );
      expect(within(tile).getByRole('link', { name: 'Set your Thresholds' })).toHaveAttribute(
        'href',
        '/settings',
      );
    });

    it("shows the 28-day window's Intensity Distribution", async () => {
      stubDashboardApi([dashboardWith({})], undefined, undefined, [
        loadFocusWith(
          focusWindow(80, 4, 16, 'POLARIZED'),
          focusWindow(110, 120, 20, 'THRESHOLD_HEAVY'),
        ),
      ]);
      renderApp('/dashboard', runner);

      const tile = await findTile('Training focus');
      expect(await within(tile).findByText('Threshold-heavy')).toBeInTheDocument();
      expect(
        within(tile).getByText('At least as much threshold running as easy.'),
      ).toBeInTheDocument();
      expect(within(tile).getByText('4 h 10 min zoned in 28 days')).toBeInTheDocument();
    });

    it('says there is no zoned running, and links to both fixes', async () => {
      stubDashboardApi([dashboardWith({})]);
      renderApp('/dashboard', runner);

      const unzoned = await findTile('Training focus');
      expect(
        await within(unzoned).findByText(/no zoned running in the last 28 days/i),
      ).toBeInTheDocument();
      expect(
        within(unzoned).getByRole('link', { name: 'Import a run with heart rate or GPS' }),
      ).toHaveAttribute('href', '/activities/import');
      expect(
        within(unzoned).getByRole('link', { name: 'Set your threshold heart rate or pace' }),
      ).toHaveAttribute('href', '/settings');
    });

    it('says how much more zoned running a label needs', async () => {
      stubDashboardApi([dashboardWith({})], undefined, undefined, [
        loadFocusWith(focusWindow(0, 0, 0, null), focusWindow(40, 0, 5, null)),
      ]);
      renderApp('/dashboard', runner);

      const tile = await findTile('Training focus');
      expect(
        await within(tile).findByText(/45 min of the 1 h 00 min it needs/),
      ).toBeInTheDocument();
      expect(within(tile).getByRole('link', { name: 'Import more runs' })).toHaveAttribute(
        'href',
        '/activities/import',
      );
    });

    it("shows today's predicted 5K and Half Marathon", async () => {
      stubDashboardApi([dashboardWith({})], undefined, undefined, undefined, undefined, [
        PROGNOSIS_TODAY,
      ]);
      renderApp('/dashboard', runner);

      const tile = await findTile('Race Prognosis');
      expect(await within(tile).findByText('20:15')).toBeInTheDocument();
      expect(within(tile).getByText('1:35:02')).toBeInTheDocument();
      expect(within(tile).getByText('5K')).toBeInTheDocument();
      expect(within(tile).getByText('Half Marathon')).toBeInTheDocument();
    });

    it('says a prognosis needs runs with heart rate and heart rate settings, and links to both', async () => {
      stubDashboardApi([dashboardWith({})]);
      renderApp('/dashboard', runner);

      const tile = await findTile('Race Prognosis');
      expect(
        await within(tile).findByText(
          /no prognosis yet: it needs steady runs with heart rate and your max and resting heart rate/i,
        ),
      ).toBeInTheDocument();
      expect(within(tile).getByRole('link', { name: 'Import a run' })).toHaveAttribute(
        'href',
        '/activities/import',
      );
      expect(within(tile).getByRole('link', { name: 'Set heart rates' })).toHaveAttribute(
        'href',
        '/settings',
      );
    });

    it('says when the last prognosis was, after a break', async () => {
      stubDashboardApi([dashboardWith({})], undefined, undefined, undefined, undefined, [
        { current: null, days: PROGNOSIS_TODAY.days },
      ]);
      renderApp('/dashboard', runner);

      const tile = await findTile('Race Prognosis');
      expect(
        await within(tile).findByText('No recent qualifying run (last prognosis 20 Nov 2026).'),
      ).toBeInTheDocument();
      expect(within(tile).getByRole('link', { name: 'Import a recent run' })).toHaveAttribute(
        'href',
        '/activities/import',
      );
    });

    it("shows today's Critical Speed as a pace, with D′", async () => {
      stubDashboardApi([dashboardWith({})], undefined, undefined, undefined, [
        criticalSpeedWith({
          ...NO_CRITICAL_SPEED.pace,
          status: 'MODEL',
          criticalValue: 4,
          reserveCapacity: 240.4,
        }),
      ]);
      renderApp('/dashboard', runner);

      const tile = await findTile('Critical Speed');
      expect(await within(tile).findByText(/04:10 \/km/)).toBeInTheDocument();
      expect(tile).toHaveTextContent('D′ (distance above Critical Speed) 240 m');
      expect(within(tile).getByRole('button', { name: 'D′' })).toHaveAccessibleDescription(
        /D′, D prime: The distance, in metres/,
      );
    });

    it('says a Critical Speed model needs three hard efforts, and links to the fix', async () => {
      stubDashboardApi([dashboardWith({})]);
      renderApp('/dashboard', runner);

      const tile = await findTile('Critical Speed');
      expect(
        await within(tile).findByText(
          /no model yet: it needs 3 hard efforts of 2–20 min in 90 days/i,
        ),
      ).toBeInTheDocument();
      expect(within(tile).getByRole('link', { name: 'Import runs' })).toHaveAttribute(
        'href',
        '/activities/import',
      );
    });

    it("says when recent efforts don't fit a model", async () => {
      stubDashboardApi([dashboardWith({})], undefined, undefined, undefined, [
        criticalSpeedWith({ ...NO_CRITICAL_SPEED.pace, status: 'POOR_FIT', pointCount: 4 }),
      ]);
      renderApp('/dashboard', runner);

      const tile = await findTile('Critical Speed');
      expect(await within(tile).findByText(/don't fit one/)).toBeInTheDocument();
      expect(
        within(tile).getByRole('link', { name: 'Import an all-out 3–10 min effort' }),
      ).toHaveAttribute('href', '/activities/import');
    });

    it('keeps a failure inside its own tile', async () => {
      stubDashboardApi(
        [dashboardWith({ FIVE_KILOMETERS: fiveKRecord })],
        undefined,
        undefined,
        undefined,
        [{ status: 500 }],
      );
      renderApp('/dashboard', runner);

      const tile = await findTile('Critical Speed');
      expect(await within(tile).findByText(/could not be loaded/i)).toBeInTheDocument();
      expect(within(await findTile('Form today')).queryByText(/could not be loaded/i)).toBeNull();
      expect(screen.getByRole('link', { name: 'Fast 5k Race' })).toBeVisible();
    });
  });

  it('renders a partial set of personal records with formatted figures and an activity link', async () => {
    stubDashboardApi([dashboardWith({ FIVE_KILOMETERS: fiveKRecord })]);
    renderApp('/dashboard', runner);

    const card = await findCard('5k');
    const duration = within(card).getByText('20:00');
    expect(duration).toHaveClass('tabular-nums');
    expect(within(card).getByText('04:00 /km')).toHaveClass('tabular-nums');
    expect(within(card).getByText('5,000 m')).toHaveClass('tabular-nums');
    expect(within(card).getByText('10 Apr 2026')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Fast 5k Race' })).toHaveAttribute(
      'href',
      '/activities/42',
    );

    expect(within(await findCard('10k')).getByText(/no record yet/i)).toBeInTheDocument();
    expect(within(await findCard('400m')).getByText(/no record yet/i)).toBeInTheDocument();
  });

  it('renders every slot when all benchmarks hold a personal record', async () => {
    const record = (activityId: number, seconds: number): PersonalRecordDto => ({
      bestEffortId: activityId * 10,
      activityId,
      activityTitle: `Run ${activityId}`,
      activityStartedAt: '2026-05-01T07:00:00Z',
      elapsedTimeSeconds: seconds,
    });
    stubDashboardApi([
      dashboardWith({
        FOUR_HUNDRED_METERS: record(1, 96),
        ONE_KILOMETER: record(2, 240),
        ONE_MILE: record(3, 360),
        FIVE_KILOMETERS: record(4, 1200),
        TEN_KILOMETERS: record(5, 2400),
        HALF_MARATHON: record(6, 6000),
      }),
    ]);
    renderApp('/dashboard', runner);

    await findCard('Half-Marathon');
    expect(screen.queryByText(/no record yet/i)).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /^Run \d$/ })).toHaveLength(6);
    expect(within(await findCard('400m')).getByText('01:36')).toBeInTheDocument();
    expect(within(await findCard('1 mile')).getByText('03:44 /km')).toBeInTheDocument();
    const halfMarathon = await findCard('Half-Marathon');
    expect(within(halfMarathon).getByText('01:40:00')).toBeInTheDocument();
    expect(within(halfMarathon).getByRole('link')).toHaveAttribute('href', '/activities/6');
  });

  it("never shows a previous athlete's cached personal records to the next athlete", async () => {
    const fetchMock = stubDashboardApi([
      dashboardWith({ FIVE_KILOMETERS: fiveKRecord }),
      dashboardWith({}),
    ]);
    const queryClient = newQueryClient();
    const first = renderApp('/dashboard', runner, queryClient);
    await screen.findByRole('link', { name: 'Fast 5k Race' });
    // Unmount rather than empty the body: a Term's description lives in a portal on the body, and React
    // cannot remove a node that is already gone.
    first.unmount();
    first.router.history.destroy();

    renderApp(
      '/dashboard',
      {
        id: 2,
        username: 'other_athlete',
        email: 'o@example.com',
        timeZone: 'Europe/London',
        administrator: false,
      },
      queryClient,
    );

    const card = await findCard('5k');
    await waitFor(() => expect(within(card).getByText(/no record yet/i)).toBeInTheDocument());
    expect(screen.queryByText('Fast 5k Race')).not.toBeInTheDocument();
    expect(callsTo(fetchMock, DASHBOARD_URL)).toBe(2);
    expect(callsTo(fetchMock, PMC_URL)).toBe(2);
    expect(callsTo(fetchMock, LOAD_FOCUS_URL)).toBe(2);
    expect(callsTo(fetchMock, CRITICAL_SPEED_URL)).toBe(2);
    expect(callsTo(fetchMock, RACE_PROGNOSIS_URL)).toBe(2);
  });

  it('loads only what its Personal Records and headline tiles need, once each', async () => {
    const fetchMock = stubDashboardApi([dashboardWith({})]);
    renderApp('/dashboard', runner);

    await findTile('Critical Speed');
    await new Promise((resolve) => setTimeout(resolve, 20));
    for (const url of [
      DASHBOARD_URL,
      PMC_URL,
      LOAD_FOCUS_URL,
      CRITICAL_SPEED_URL,
      RACE_PROGNOSIS_URL,
    ]) {
      expect(callsTo(fetchMock, url)).toBe(1);
    }
    // The progression and Peak Efforts belong to the Performance page alone.
    expect(callsTo(fetchMock, PROGRESSION_URL)).toBe(0);
    expect(callsTo(fetchMock, PEAK_EFFORTS_URL)).toBe(0);
    expect(renderedPmcCharts.charts).toHaveLength(0);
  });

  it('shows an error message when the dashboard cannot be loaded', async () => {
    stubDashboardApi([{ status: 500 }]);
    renderApp('/dashboard', runner);

    expect(await screen.findByRole('alert')).toHaveTextContent(/server exploded/i);
  });
});

describe('Analytics charts moved from the Dashboard', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    renderedPmcCharts.reset();
    progressionCharts.reset();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('draws the PMC from the PMC endpoint and changes its range without fetching again', async () => {
    const pmc = pmcSeries(400);
    const fetchMock = stubDashboardApi([dashboardWith({})], undefined, [pmc]);
    renderApp(TRAINING_LOAD, runner);

    await waitFor(() => expect(renderedPmcCharts.live()).toHaveLength(1));
    const chart = renderedPmcCharts.live()[0]!;
    expect(chart.options.days).toEqual(pmc.days);
    expect(callsTo(fetchMock, PMC_URL)).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: '1 year' }));
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    fireEvent.click(screen.getByRole('button', { name: '90 days' }));

    expect(chart.setRange.mock.calls).toEqual([['1y'], ['all'], ['90d']]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(callsTo(fetchMock, PMC_URL)).toBe(1);
    // Only the Training Load page's own queries, once each: the PMC and the Load Focus.
    expect(callsTo(fetchMock, LOAD_FOCUS_URL)).toBe(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(renderedPmcCharts.charts).toHaveLength(1);
    expect(chart.destroy).not.toHaveBeenCalled();
  });

  it('shows the 7-day and 28-day Polarized Load Focus against the target corridors', async () => {
    stubDashboardApi([dashboardWith({})], undefined, undefined, [
      loadFocusWith(
        focusWindow(80, 4, 16, 'POLARIZED'),
        focusWindow(110, 120, 20, 'THRESHOLD_HEAVY'),
      ),
    ]);
    renderApp(TRAINING_LOAD, runner);

    const panel = await screen.findByRole('region', { name: 'Polarized Load Focus' });
    const week = await within(panel).findByRole('article', { name: 'Last 7 days' });
    expect(within(week).getByRole('button', { name: 'Polarized' })).toHaveAccessibleDescription(
      /Intensity Distribution: Threshold-heavy: zone 2 at least matches zone 1/,
    );
    expect(within(week).getByText('80%')).toHaveClass('text-emerald-700');
    expect(within(week).getByText('4%')).toHaveClass('text-emerald-700');
    expect(within(week).getByText('16%')).toHaveClass('text-emerald-700');
    expect(within(week).getByText(/target 75–85%/)).toBeInTheDocument();
    expect(within(week).getByText(/target ≤5%/)).toBeInTheDocument();
    expect(within(week).getByText(/target 15–20%/)).toBeInTheDocument();
    expect(within(week).getByText('1 h 40 min zoned')).toBeInTheDocument();

    const month = within(panel).getByRole('article', { name: 'Last 28 days' });
    expect(within(month).getByText('Threshold-heavy')).toBeInTheDocument();
    expect(within(month).getByText('48%')).toHaveClass('text-amber-700');
    expect(within(month).getByText('44%')).toHaveClass('text-amber-700');
    // Off target is said in words, so it never rests on the amber alone.
    expect(within(month).getAllByText('too low')).toHaveLength(2);
    expect(within(month).getByText('too high')).toBeInTheDocument();
    expect(within(week).queryByText(/too (high|low)/)).not.toBeInTheDocument();
    // The insight reads the 28-day window.
    expect(
      within(panel).getByText(
        '28 days: 48% of your time is at threshold, against a 0–5% target. Slow your easy runs down.',
      ),
    ).toBeInTheDocument();
  });

  it('explains how to get a Load Focus when no running is zoned', async () => {
    stubDashboardApi([dashboardWith({})]);
    renderApp(TRAINING_LOAD, runner);

    const panel = await screen.findByRole('region', { name: 'Polarized Load Focus' });
    expect(
      await within(panel).findByText('No zoned running in the last 28 days'),
    ).toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'Settings' })).toHaveAttribute(
      'href',
      '/settings',
    );
    expect(within(panel).getByRole('button', { name: 'LTHR' })).toHaveAccessibleDescription(
      /Lactate threshold heart rate/,
    );
    expect(within(panel).getByRole('button', { name: 'threshold pace' })).toBeInTheDocument();
  });

  it('leaves a window with under an hour of zoned time unlabelled', async () => {
    stubDashboardApi([dashboardWith({})], undefined, undefined, [
      loadFocusWith(focusWindow(0, 0, 0, null), focusWindow(40, 0, 5, null)),
    ]);
    renderApp(TRAINING_LOAD, runner);

    const panel = await screen.findByRole('region', { name: 'Polarized Load Focus' });
    const week = await within(panel).findByRole('article', { name: 'Last 7 days' });
    expect(within(week).getByText('No zoned running')).toBeInTheDocument();
    const month = within(panel).getByRole('article', { name: 'Last 28 days' });
    expect(within(month).getByText('Label after 1 h 00 min zoned')).toBeInTheDocument();
  });

  it('explains the Load Focus panel, with the explanation closed until asked for', async () => {
    const user = userEvent.setup();
    stubDashboardApi([dashboardWith({})]);
    renderApp('/analytics/training-load', runner);

    const panel = await screen.findByRole('region', { name: 'Polarized Load Focus' });
    expect(
      within(panel).getByText(
        'How your running time splits between easy, threshold and high-intensity effort.',
      ),
    ).toBeInTheDocument();
    const toggle = within(panel).getByRole('button', { name: 'How to read this' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await user.click(toggle);

    expect(within(panel).getByRole('heading', { name: 'What to do with it' })).toBeInTheDocument();
    // The empty state marks LTHR and threshold pace as Terms; the explanation spells them out instead.
    expect(within(panel).getAllByRole('button', { name: 'LTHR' })).toHaveLength(1);
    expect(within(panel).getAllByRole('button', { name: 'threshold pace' })).toHaveLength(1);
    expect(within(panel).getByText(/lactate threshold heart rate \(LTHR\)/)).toBeInTheDocument();
    expect(
      within(panel).getByText(
        'It ignores the targets, so nothing but easy running is labelled Pyramidal.',
      ),
    ).toBeInTheDocument();
    sessionStorage.clear();
  });

  it('keeps a Load Focus failure inside its panel', async () => {
    stubDashboardApi([dashboardWith({})], undefined, undefined, [{ status: 500 }]);
    renderApp(TRAINING_LOAD, runner);

    const panel = await screen.findByRole('region', { name: 'Polarized Load Focus' });
    expect(await within(panel).findByRole('alert')).toHaveTextContent(
      'Your Load Focus could not be loaded.',
    );
    expect(
      screen.getByRole('region', { name: 'Performance Management Chart' }),
    ).toBeInTheDocument();
  });

  it('shows the PMC empty state when the athlete has no Training Load', async () => {
    stubDashboardApi([dashboardWith({})]);
    renderApp(TRAINING_LOAD, runner);

    const panel = await screen.findByRole('region', { name: 'Performance Management Chart' });
    expect(within(panel).getByText('No Training Load yet')).toBeVisible();
    expect(renderedPmcCharts.charts).toHaveLength(0);
  });

  it('keeps a PMC failure inside its panel, never failing the page', async () => {
    stubDashboardApi(
      [dashboardWith({})],
      undefined,
      [{ status: 500 }],
      [loadFocusWith(focusWindow(80, 4, 16, 'POLARIZED'), focusWindow(80, 4, 16, 'POLARIZED'))],
    );
    renderApp(TRAINING_LOAD, runner);

    const panel = await screen.findByRole('region', { name: 'Performance Management Chart' });
    await waitFor(() =>
      expect(within(panel).getByText('This chart could not be displayed.')).toBeVisible(),
    );
    const focus = screen.getByRole('region', { name: 'Polarized Load Focus' });
    expect(await within(focus).findByRole('article', { name: 'Last 7 days' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Analytics', level: 1 })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  describe('Personal Record Progression', () => {
    const progressionSection = () =>
      screen.findByRole('region', { name: 'Personal Record Progression' });

    it('shows an empty state and no chart when no Benchmark Distance has a record', async () => {
      stubDashboardApi([dashboardWith({})], [progressionWith({})]);
      renderApp(PERFORMANCE, runner);

      const section = await progressionSection();
      expect(
        within(section).getByText('No records yet: import a Run of 400 m or more.'),
      ).toBeInTheDocument();
      expect(within(section).getByRole('link', { name: 'Import Runs' })).toHaveAttribute(
        'href',
        '/activities/import',
      );
      expect(
        within(section).getByText('How each of your Personal Records has improved over time.'),
      ).toBeInTheDocument();
      expect(within(section).getByRole('button', { name: 'How to read this' })).toHaveAttribute(
        'aria-expanded',
        'false',
      );
      expect(within(section).queryByRole('combobox')).not.toBeInTheDocument();
      expect(progressionCharts.all).toHaveLength(0);
    });

    it('opens on the longest distance with a record and steps down to today', async () => {
      stubDashboardApi(
        [dashboardWith({ FIVE_KILOMETERS: fiveKRecord })],
        [
          progressionWith({
            ONE_KILOMETER: [step(7, '2026-01-05T08:00:00Z', 250)],
            FIVE_KILOMETERS: [
              step(1, '2026-01-01T08:00:00Z', 1600),
              step(2, '2026-02-01T08:00:00Z', 1550),
              step(3, '2026-03-01T08:00:00Z', 1500),
            ],
          }),
        ],
      );
      const before = Date.now() / 1000;
      renderApp(PERFORMANCE, runner);

      const section = await progressionSection();
      expect(within(section).getByRole('combobox', { name: 'Benchmark Distance' })).toHaveValue(
        'FIVE_KILOMETERS',
      );
      expect(
        within(section).getByText('Latest record: 5k, 25:00 on 1 Mar 2026 (−00:50).'),
      ).toBeInTheDocument();
      expect(
        within(section)
          .getAllByRole('option')
          .map((o) => o.textContent),
      ).toEqual(['1k', '5k']);
      await waitFor(() => expect(progressionCharts.live()).toHaveLength(1));
      const { points, recordCount } = progressionCharts.live()[0]!.options;
      // 2026-01-01T08:00Z, 2026-02-01T08:00Z, 2026-03-01T08:00Z in epoch seconds, then today.
      expect(points.x.slice(0, 3)).toEqual([1_767_254_400, 1_769_932_800, 1_772_352_000]);
      expect(points.x[3]).toBeGreaterThanOrEqual(before);
      expect(points.y).toEqual([1600, 1550, 1500, 1500]);
      expect(recordCount).toBe(3);

      const table = within(section).getByRole('table', { name: '5k Personal Record Progression' });
      expect(within(table).getAllByRole('row')).toHaveLength(4);
      expect(within(table).getByText('25:00')).toBeInTheDocument();
      expect(within(table).getByRole('link', { name: 'Record run 3' })).toHaveAttribute(
        'href',
        '/activities/3',
      );
    });

    it('redraws the chart for the Benchmark Distance the athlete selects', async () => {
      stubDashboardApi(
        [dashboardWith({})],
        [
          progressionWith({
            ONE_KILOMETER: [step(7, '2026-01-05T08:00:00Z', 250)],
            FIVE_KILOMETERS: [step(1, '2026-01-01T08:00:00Z', 1600)],
          }),
        ],
      );
      renderApp(PERFORMANCE, runner);
      const section = await progressionSection();
      await waitFor(() => expect(progressionCharts.live()).toHaveLength(1));

      await userEvent.selectOptions(
        within(section).getByRole('combobox', { name: 'Benchmark Distance' }),
        'ONE_KILOMETER',
      );

      await waitFor(() => expect(progressionCharts.live()[0]?.options.points.y[0]).toBe(250));
      expect(progressionCharts.live()).toHaveLength(1);
      expect(
        within(section).getByRole('table', { name: '1k Personal Record Progression' }),
      ).toBeInTheDocument();
    });

    it('draws in the dark palette when the system is dark', async () => {
      stubColourScheme('dark');
      stubDashboardApi(
        [dashboardWith({})],
        [progressionWith({ FIVE_KILOMETERS: [step(1, '2026-01-01T08:00:00Z', 1600)] })],
      );
      renderApp(PERFORMANCE, runner);

      await waitFor(() => expect(progressionCharts.live()).toHaveLength(1));
      expect(progressionCharts.live()[0]!.options.theme).toBe('dark');
    });

    it('shows an error in its own card, and keeps the Personal Records, when the progression cannot be loaded', async () => {
      stubDashboardApi([dashboardWith({})], [{ status: 500 }]);
      renderApp(PERFORMANCE, runner);

      const section = await progressionSection();
      const alert = await within(section).findByRole('alert');
      expect(alert).toHaveTextContent(/progression could not be loaded/i);
      expect(alert).toHaveTextContent(/server exploded/i);
      expect(screen.queryByText(/your performance could not be loaded/i)).not.toBeInTheDocument();
      expect(progressionCharts.all).toHaveLength(0);
    });
  });
});
