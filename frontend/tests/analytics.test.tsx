import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserResponseDto } from '../src/api/generated/types.gen';
import { GuidePage } from '../src/features/analytics/GuidePage';
import type { Explainer, TermDefinition } from '../src/features/explainers/explainer';
import { TERM_IDS } from '../src/features/explainers/terms';
import { createAppRouter } from '../src/router';

vi.mock('../src/features/pmc/pmcChart', () =>
  import('./support/fakePmcChart').then((m) => m.fakePmcChartModule),
);
vi.mock('../src/features/pr-progression/progressionChart', () =>
  import('./support/fakeProgressionChart').then((m) => m.fakeProgressionChartModule),
);

const runner: UserResponseDto = {
  id: 1,
  username: 'runner_bob',
  email: 'bob@example.com',
  timeZone: 'Europe/London',
  administrator: false,
};

/** Empty but valid bodies for every chart endpoint. */
const BODIES: Record<string, object> = {
  '/api/athlete/pmc': { timeZone: 'Europe/London', firstDay: null, days: [] },
  '/api/athlete/load-focus': {
    timeZone: 'Europe/London',
    corridors: [],
    minLabelledSeconds: 3600,
    days: [],
  },
  '/api/athlete/peak-efforts': { windowDays: 90, pace: [], power: [] },
  '/api/athlete/critical-speed': {
    asOf: '2026-11-24',
    windowDays: 90,
    pace: {
      status: 'INSUFFICIENT_POINTS',
      criticalValue: null,
      reserveCapacity: null,
      rSquared: null,
      pointCount: 0,
      points: [],
    },
    power: null,
  },
  '/api/athlete/personal-record-progression': { progressions: [] },
  '/api/athlete/race-prognosis': { current: null, days: [] },
  // Without a prognosis, the Race Prognosis card links to the latest Run.
  '/api/activities?sport=RUN&page=0&size=1': {
    items: [],
    page: 0,
    size: 1,
    totalElements: 0,
    totalPages: 0,
    hasNext: false,
    hasPrevious: false,
  },
};

function stubApi(failing: readonly string[] = []) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const body = BODIES[url];
    if (!body || failing.includes(url)) {
      return new Response(JSON.stringify({ kind: 'BAD_REQUEST', message: 'Server exploded' }), {
        status: body ? 500 : 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const requested = (fetchMock: ReturnType<typeof stubApi>) =>
  [...new Set(fetchMock.mock.calls.map(([input]) => String(input)))].sort();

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
  return { history, router };
}

describe('Analytics routes', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    sessionStorage.clear();
  });

  it('redirects /analytics to Training Load', async () => {
    stubApi();
    const { history } = renderApp('/analytics');

    await waitFor(() => expect(history.location.pathname).toBe('/analytics/training-load'));
    expect(
      await screen.findByRole('region', { name: 'Performance Management Chart' }),
    ).toBeInTheDocument();
  });

  it('marks the current page in the Analytics sub-nav, which is page links and not tabs', async () => {
    stubApi();
    renderApp('/analytics/performance');

    const nav = await screen.findByRole('navigation', { name: 'Analytics' });
    const links = within(nav).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual([
      'Training Load',
      'Performance',
      'Racing',
      'Guide',
    ]);
    expect(within(nav).getByRole('link', { name: 'Performance' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(within(nav).getByRole('link', { name: 'Racing' })).not.toHaveAttribute('aria-current');
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
  });

  it('shows Analytics in the main nav, after the Dashboard', async () => {
    stubApi();
    renderApp('/analytics/guide');

    const nav = await screen.findByRole('navigation', { name: 'Main' });
    const labels = within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(labels.slice(0, 3)).toEqual(['Dashboard', 'Analytics', 'Activities']);
    expect(within(nav).getByRole('link', { name: 'Analytics' })).toHaveAttribute(
      'href',
      '/analytics',
    );
  });

  it.each([
    [
      '/analytics/training-load',
      ['/api/athlete/load-focus', '/api/athlete/pmc'],
      ['Performance Management Chart', 'Polarized Load Focus'],
    ],
    [
      '/analytics/performance',
      [
        '/api/athlete/critical-speed',
        '/api/athlete/peak-efforts',
        '/api/athlete/personal-record-progression',
      ],
      ['Pace-Duration Curve', 'Personal Record Progression'],
    ],
    [
      '/analytics/racing',
      ['/api/activities?sport=RUN&page=0&size=1', '/api/athlete/race-prognosis'],
      ['Race Prognosis', 'Plan a race'],
    ],
    ['/analytics/guide', [], ['Charts', 'Terms A–Z']],
  ])('%s loads only its own queries and shows its charts', async (path, urls, regions) => {
    const fetchMock = stubApi();
    renderApp(path);

    for (const name of regions) {
      expect(await screen.findByRole('region', { name })).toBeInTheDocument();
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(requested(fetchMock)).toEqual(urls);
  });

  it.each([
    ['/analytics/training-load', '/api/athlete/pmc', 'Polarized Load Focus'],
    ['/analytics/training-load', '/api/athlete/load-focus', 'Performance Management Chart'],
    ['/analytics/performance', '/api/athlete/peak-efforts', 'Personal Record Progression'],
    ['/analytics/performance', '/api/athlete/personal-record-progression', 'Pace-Duration Curve'],
    ['/analytics/racing', '/api/athlete/race-prognosis', 'Plan a race'],
  ])('%s keeps a failing %s inside its panel', async (path, failing, otherPanel) => {
    stubApi([failing]);
    renderApp(path);

    expect(await screen.findByRole('region', { name: otherPanel })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Analytics', level: 1 })).toBeInTheDocument();
    // The page's own error never shows: only the failing panel says so.
    expect(
      screen.queryByText(/^Your (Training Load|Performance|Racing analytics) could not be loaded/),
    ).not.toBeInTheDocument();
  });

  it('points from Racing to Race Split Plans, which open from an Activity', async () => {
    stubApi();
    renderApp('/analytics/racing');

    const plan = await screen.findByRole('region', { name: 'Plan a race' });
    expect(plan).toHaveTextContent(/Open a past run on the course, then choose Split plan/);
    expect(within(plan).getByRole('link', { name: /choose a run in activities/i })).toHaveAttribute(
      'href',
      '/activities',
    );
  });

  it('renders the Guide from the real explainer and term registries', async () => {
    stubApi();
    renderApp('/analytics/guide');

    const loadFocus = await screen.findByRole('article', { name: 'Polarized Load Focus' });
    expect(loadFocus).toHaveAttribute('id', 'load-focus');
    const terms = screen.getByRole('region', { name: 'Terms A–Z' });
    const labels = within(terms)
      .getAllByRole('term')
      .map((term) => term.textContent);
    expect(labels).toContain('CTL (Chronic Training Load)');
    expect(labels).toContain('D′ (D prime)');
    expect(labels).toHaveLength(TERM_IDS.length);
    expect(screen.queryByText('No chart is explained here yet.')).not.toBeInTheDocument();
  });

  it('links from a chart to its entry on the Guide', async () => {
    stubApi();
    renderApp('/analytics/training-load');

    const panel = await screen.findByRole('region', { name: 'Polarized Load Focus' });
    await userEvent.click(within(panel).getByRole('button', { name: 'How to read this' }));
    const link = within(panel).getByRole('link', { name: 'See all metrics in the Guide →' });
    expect(link).toHaveAttribute('href', '/analytics/guide#load-focus');

    await userEvent.click(link);
    expect(await screen.findByRole('article', { name: 'Polarized Load Focus' })).toHaveAttribute(
      'id',
      'load-focus',
    );
  });
});

const PMC: Explainer = {
  id: 'pmc',
  title: 'Performance Management Chart',
  subtitle: 'How fit, how tired and how fresh you are.',
  whatItShows: 'Your Fitness, Fatigue and Form every day.',
  howToRead: 'Form below zero means you are building.',
  whatToDo: 'Rest when Form drops into High Risk.',
  whatItNeeds: 'Thresholds set in Settings.',
  terms: ['ctl', 'tsb'],
};

const PDC: Explainer = {
  id: 'pace-duration-curve',
  title: 'Pace-Duration Curve',
  subtitle: 'Your best pace for every effort length.',
  whatItShows: 'Best efforts from 5 seconds to 60 minutes.',
  howToRead: 'Higher is faster.',
  whatToDo: 'Run an all-out effort to fill a gap.',
  terms: ['cs'],
};

const TERMS: TermDefinition[] = [
  {
    id: 'tsb',
    label: 'TSB',
    expansion: 'Training Stress Balance',
    definition: 'Form: yesterday’s Fitness minus yesterday’s Fatigue.',
  },
  {
    id: 'ctl',
    label: 'CTL',
    expansion: 'Chronic Training Load',
    definition: 'Fitness: your average daily load over about six weeks.',
  },
  { id: 'cs', label: 'CS', expansion: 'Critical Speed', definition: 'The pace you can hold.' },
];

/** The Guide on its own route, so its Links resolve without the whole app. */
function renderGuide(path = '/analytics/guide') {
  const rootRoute = createRootRoute();
  const guide = createRoute({
    getParentRoute: () => rootRoute,
    path: '/analytics/guide',
    component: () => <GuidePage explainers={[PMC, PDC]} terms={TERMS} />,
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([guide]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(<RouterProvider router={router} />);
}

describe('Guide', () => {
  it('lists every Explainer with its parts open, anchored by its id', async () => {
    renderGuide();

    const pmc = await screen.findByRole('article', { name: 'Performance Management Chart' });
    expect(pmc).toHaveAttribute('id', 'pmc');
    expect(within(pmc).getByText('How fit, how tired and how fresh you are.')).toBeVisible();
    for (const part of ['What it shows', 'How to read it', 'What to do with it', 'What it needs']) {
      expect(within(pmc).getByRole('heading', { name: part })).toBeVisible();
    }
    expect(within(pmc).getByText('Rest when Form drops into High Risk.')).toBeVisible();
    expect(within(pmc).getByRole('link', { name: 'CTL' })).toHaveAttribute(
      'href',
      '/analytics/guide#term-ctl',
    );
    const pdc = screen.getByRole('article', { name: 'Pace-Duration Curve' });
    expect(pdc).toHaveAttribute('id', 'pace-duration-curve');
    // No "What it needs" when the Explainer has none.
    expect(within(pdc).queryByRole('heading', { name: 'What it needs' })).not.toBeInTheDocument();
  });

  it('lists the Terms A–Z, each anchored', async () => {
    renderGuide();

    const terms = await screen.findByRole('region', { name: 'Terms A–Z' });
    const labels = within(terms)
      .getAllByRole('term')
      .map((term) => term.textContent);
    expect(labels).toEqual([
      'CS (Critical Speed)',
      'CTL (Chronic Training Load)',
      'TSB (Training Stress Balance)',
    ]);
    expect(document.getElementById('term-tsb')).toHaveTextContent(/yesterday’s Fitness/);
  });

  it('filters Explainers and Terms by title, term and definition', async () => {
    renderGuide();
    const filter = await screen.findByRole('searchbox', { name: 'Filter' });

    await userEvent.type(filter, 'critical');
    // The Pace-Duration Curve introduces CS, whose expansion matches.
    expect(screen.getByRole('article', { name: 'Pace-Duration Curve' })).toBeInTheDocument();
    expect(
      screen.queryByRole('article', { name: 'Performance Management Chart' }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole('term').map((t) => t.textContent)).toEqual(['CS (Critical Speed)']);

    await userEvent.clear(filter);
    await userEvent.type(filter, 'six weeks');
    expect(screen.getAllByRole('term').map((t) => t.textContent)).toEqual([
      'CTL (Chronic Training Load)',
    ]);
    // A Term's definition matches the Explainer that introduces it only by the Term's name.
    expect(screen.queryByRole('article')).not.toBeInTheDocument();

    await userEvent.clear(filter);
    await userEvent.type(filter, 'zzz');
    expect(screen.getByRole('status')).toHaveTextContent('Nothing matches “zzz”.');
  });
});
