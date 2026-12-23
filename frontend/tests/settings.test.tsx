import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AthleteThresholdsResponseDto, UserResponseDto } from '../src/api/generated/types.gen';
import { currentUserQueryOptions } from '../src/auth/AuthContext';
import { formatPace, parsePace } from '../src/features/settings/pace';
import { THRESHOLD_GUIDE } from '../src/features/settings/thresholdGuide';
import { createAppRouter } from '../src/router';

const runner: UserResponseDto = {
  id: 1,
  username: 'runner_bob',
  email: 'bob@example.com',
  timeZone: 'Europe/London',
  administrator: false,
};

type Reply = { status: number; body: unknown };
type Handler = (init: RequestInit | undefined) => Reply;

/** Answers each `METHOD url` with its handler; anything else is a 404 so a stray request fails visibly. */
function stubApi(routes: Record<string, Handler>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const handler = routes[`${(init?.method ?? 'GET').toUpperCase()} ${url}`];
    const reply = handler
      ? handler(init)
      : { status: 404, body: { kind: 'RESOURCE_NOT_FOUND', message: `No stub for ${url}` } };
    return new Response(reply.status === 204 ? null : JSON.stringify(reply.body), {
      status: reply.status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderAt(path: string, user: UserResponseDto) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queryClient.setQueryData(currentUserQueryOptions.queryKey, user);
  const router = createAppRouter(
    {
      queryClient,
      auth: {
        user,
        isLoading: false,
        setUser: (next) => queryClient.setQueryData(currentUserQueryOptions.queryKey, next),
      },
    },
    createMemoryHistory({ initialEntries: [path] }),
  );
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, queryClient };
}

const empty: AthleteThresholdsResponseDto = {
  entries: [],
  current: {
    maxHr: null,
    restingHr: null,
    lthr: null,
    thresholdSpeedMps: null,
    criticalPowerWatts: null,
  },
  heartRateZones: null,
  paceZones: null,
  proposals: [],
};

const populated: AthleteThresholdsResponseDto = {
  entries: [
    { id: 3, kind: 'LTHR', effectiveDate: '2026-06-01', value: 170 },
    { id: 2, kind: 'THRESHOLD_PACE', effectiveDate: '2026-01-01', value: 1000 / 240 },
    { id: 1, kind: 'LTHR', effectiveDate: '2026-01-01', value: 160 },
  ],
  current: {
    maxHr: null,
    restingHr: null,
    lthr: 170,
    thresholdSpeedMps: 1000 / 240,
    criticalPowerWatts: null,
  },
  heartRateZones: [
    { zone: 1, lowerBpm: null, upperBpm: 145, seilerZone: 1 },
    { zone: 2, lowerBpm: 145, upperBpm: 153, seilerZone: 1 },
    { zone: 3, lowerBpm: 153, upperBpm: 162, seilerZone: 2 },
    { zone: 4, lowerBpm: 162, upperBpm: 170, seilerZone: 2 },
    { zone: 5, lowerBpm: 170, upperBpm: null, seilerZone: 3 },
  ],
  paceZones: [
    { zone: 1, lowerSpeedMps: null, upperSpeedMps: 1000 / 309.6, seilerZone: 1 },
    { zone: 2, lowerSpeedMps: 1000 / 309.6, upperSpeedMps: 1000 / 273.6, seilerZone: 1 },
    { zone: 3, lowerSpeedMps: 1000 / 273.6, upperSpeedMps: 1000 / 254.4, seilerZone: 2 },
    { zone: 4, lowerSpeedMps: 1000 / 254.4, upperSpeedMps: 1000 / 237.6, seilerZone: 2 },
    { zone: 5, lowerSpeedMps: 1000 / 237.6, upperSpeedMps: null, seilerZone: 3 },
  ],
  proposals: [{ id: 9, kind: 'LTHR', value: 172, effectiveDate: '2026-07-01', source: 'CS_FIT' }],
};

describe('pace conversion', () => {
  it('reads 4:00 per km as 1000 / 240 = 4.1667 m/s', () => {
    expect(parsePace('4:00')).toBeCloseTo(4.1667, 4);
    expect(parsePace('5:30')).toBeCloseTo(1000 / 330, 9);
  });

  it('refuses text that is not minutes and seconds', () => {
    expect(parsePace('4')).toBeNull();
    expect(parsePace('4:75')).toBeNull();
    expect(parsePace('abc')).toBeNull();
    expect(parsePace('0:00')).toBeNull();
  });

  it('shows a speed as minutes and seconds per km, rounding to the second', () => {
    expect(formatPace(1000 / 240)).toBe('4:00');
    expect(formatPace(1000 / 309.6)).toBe('5:10');
    expect(formatPace(1000 / 237.6)).toBe('3:58');
  });
});

describe('Settings', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is reached from the app shell', async () => {
    stubApi({
      'GET /api/athlete/thresholds': () => ({ status: 200, body: empty }),
      'GET /api/dashboard': () => ({ status: 200, body: { personalRecordSlots: [] } }),
    });
    const { router } = renderAt('/dashboard', runner);

    await userEvent.setup().click(await screen.findByRole('link', { name: 'Settings' }));

    await waitFor(() => expect(router.state.location.pathname).toBe('/settings'));
    expect(await screen.findByRole('heading', { name: 'Settings', level: 1 })).toBeInTheDocument();
  });

  it('explains what is missing when no Thresholds are recorded', async () => {
    stubApi({ 'GET /api/athlete/thresholds': () => ({ status: 200, body: empty }) });
    renderAt('/settings', runner);

    const card = await screen.findByRole('region', { name: 'Thresholds' });
    expect(within(card).getAllByText(/^not set: unlocks/i)).toHaveLength(5);
    const zones = screen.getByRole('region', { name: 'Zones' });
    expect(zones).toHaveTextContent(
      /heart-rate zones need your lthr \(lactate-threshold heart rate\)\. how to measure: run 30 minutes/i,
    );
    expect(zones).toHaveTextContent(/pace zones need your threshold pace\./i);
    expect(zones).not.toHaveTextContent(/seiler zones group/i);
    expect(screen.queryByRole('region', { name: /suggested updates/i })).not.toBeInTheDocument();
  });

  it('lists the history and shows the heart-rate and pace zones with their Seiler grouping', async () => {
    stubApi({ 'GET /api/athlete/thresholds': () => ({ status: 200, body: populated }) });
    renderAt('/settings', runner);

    const history = await screen.findByRole('table', { name: /threshold history/i });
    expect(within(history).getAllByRole('row')).toHaveLength(4);
    expect(within(history).getByText('4:00 /km')).toBeInTheDocument();
    expect(within(history).getByText('170 bpm')).toBeInTheDocument();

    const hrZones = screen.getByRole('table', { name: /heart-rate zones/i });
    const hrRows = within(hrZones).getAllByRole('row').slice(1);
    expect(hrRows.map((row) => within(row).getAllByRole('cell')[0]?.textContent)).toEqual([
      'Below 145 bpm',
      '145–152 bpm',
      '153–161 bpm',
      '162–169 bpm',
      '170 bpm and above',
    ]);
    expect(hrRows.map((row) => within(row).getAllByRole('cell')[1]?.textContent)).toEqual([
      '1',
      '1',
      '2',
      '2',
      '3',
    ]);

    const paceZones = screen.getByRole('table', { name: /pace zones/i });
    const paceRows = within(paceZones).getAllByRole('row').slice(1);
    expect(paceRows.map((row) => within(row).getAllByRole('cell')[0]?.textContent)).toEqual([
      'Slower than 5:10 /km',
      '5:10–4:34 /km',
      '4:34–4:14 /km',
      '4:14–3:58 /km',
      'Faster than 3:58 /km',
    ]);
  });

  it('records a threshold pace entered as minutes and seconds as a speed in m/s', async () => {
    const fetchMock = stubApi({
      'GET /api/athlete/thresholds': () => ({ status: 200, body: empty }),
      'POST /api/athlete/thresholds': (init) => {
        const sent = JSON.parse(String(init?.body));
        return { status: 200, body: { id: 5, ...sent } };
      },
    });
    renderAt('/settings', runner);
    const user = userEvent.setup();

    await user.selectOptions(await screen.findByLabelText('Threshold'), 'THRESHOLD_PACE');
    const date = screen.getByLabelText('Effective from');
    await user.clear(date);
    await user.type(date, '2026-03-01');
    await user.type(screen.getByLabelText(/pace \(min:sec per km\)/i), '4:00');
    await user.click(screen.getByRole('button', { name: 'Add entry' }));

    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          ([url, init]) => url === '/api/athlete/thresholds' && init?.method === 'POST',
        ),
      ).toBe(true),
    );
    const post = fetchMock.mock.calls.find(
      ([url, init]) => url === '/api/athlete/thresholds' && init?.method === 'POST',
    );
    const body = JSON.parse(String(post?.[1]?.body));
    expect(body.kind).toBe('THRESHOLD_PACE');
    expect(body.effectiveDate).toBe('2026-03-01');
    expect(body.value).toBeCloseTo(4.1667, 4);
    expect(await screen.findByText(/recalculated in the background/i)).toBeInTheDocument();
  });

  it('refuses a threshold pace outside the allowed range in paces, without asking the Server', async () => {
    const fetchMock = stubApi({
      'GET /api/athlete/thresholds': () => ({ status: 200, body: empty }),
    });
    renderAt('/settings', runner);
    const user = userEvent.setup();

    await user.selectOptions(await screen.findByLabelText('Threshold'), 'THRESHOLD_PACE');
    const pace = screen.getByLabelText(/pace \(min:sec per km\)/i);
    await user.type(pace, '20:00');
    await user.click(screen.getByRole('button', { name: 'Add entry' }));
    expect(
      await screen.findByText('Enter a pace between 2:05 and 16:40 per km'),
    ).toBeInTheDocument();

    await user.clear(pace);
    await user.type(pace, '1:30');
    await user.click(screen.getByRole('button', { name: 'Add entry' }));
    expect(
      await screen.findByText('Enter a pace between 2:05 and 16:40 per km'),
    ).toBeInTheDocument();

    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it("shows the Server's field errors for a refused entry", async () => {
    stubApi({
      'GET /api/athlete/thresholds': () => ({ status: 200, body: empty }),
      'POST /api/athlete/thresholds': () => ({
        status: 400,
        body: {
          kind: 'VALIDATION_FAILED',
          message: 'Validation failed',
          fieldErrors: { value: 'Must be between 60.0 and 240.0 bpm' },
        },
      }),
    });
    renderAt('/settings', runner);
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText(/value \(bpm\)/i), '300');
    await user.click(screen.getByRole('button', { name: 'Add entry' }));

    expect(await screen.findByText('Must be between 60.0 and 240.0 bpm')).toBeInTheDocument();
  });

  it('deletes an entry from the history', async () => {
    const fetchMock = stubApi({
      'GET /api/athlete/thresholds': () => ({ status: 200, body: populated }),
      'DELETE /api/athlete/thresholds/3': () => ({ status: 204, body: null }),
    });
    renderAt('/settings', runner);

    await userEvent
      .setup()
      .click(await screen.findByRole('button', { name: 'Delete the LTHR entry from 1 Jun 2026' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/athlete/thresholds/3',
        expect.objectContaining({ method: 'DELETE' }),
      ),
    );
  });

  it('accepts and dismisses suggested updates', async () => {
    const fetchMock = stubApi({
      'GET /api/athlete/thresholds': () => ({ status: 200, body: populated }),
      'POST /api/athlete/thresholds/proposals/9/accept': () => ({
        status: 200,
        body: { id: 6, kind: 'LTHR', effectiveDate: '2026-07-01', value: 172 },
      }),
      'POST /api/athlete/thresholds/proposals/9/dismiss': () => ({ status: 204, body: null }),
    });
    renderAt('/settings', runner);
    const user = userEvent.setup();

    const suggestions = await screen.findByRole('region', { name: /suggested updates/i });
    expect(within(suggestions).getByText(/172 bpm/)).toBeInTheDocument();
    await user.click(within(suggestions).getByRole('button', { name: 'Accept' }));
    await user.click(within(suggestions).getByRole('button', { name: 'Dismiss' }));

    await waitFor(() => {
      const urls = fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${url}`);
      expect(urls).toContain('POST /api/athlete/thresholds/proposals/9/accept');
      expect(urls).toContain('POST /api/athlete/thresholds/proposals/9/dismiss');
    });
  });

  it('names a Critical Speed suggestion by its source, not its code', async () => {
    stubApi({
      'GET /api/athlete/thresholds': () => ({
        status: 200,
        body: {
          ...populated,
          proposals: [
            {
              id: 10,
              kind: 'THRESHOLD_PACE',
              value: 4.0,
              effectiveDate: '2026-11-19',
              source: 'CRITICAL_SPEED',
            },
          ],
        },
      }),
    });
    renderAt('/settings', runner);

    const suggestions = await screen.findByRole('region', { name: /suggested updates/i });
    expect(suggestions).toHaveTextContent('· Critical Speed');
    expect(within(suggestions).queryByText(/CRITICAL_SPEED/)).not.toBeInTheDocument();
  });

  it("changes the athlete's time zone", async () => {
    const fetchMock = stubApi({
      'GET /api/athlete/thresholds': () => ({ status: 200, body: empty }),
      'PUT /api/athlete/time-zone': (init) => ({
        status: 200,
        body: { ...runner, timeZone: JSON.parse(String(init?.body)).timeZone },
      }),
    });
    const { queryClient } = renderAt('/settings', runner);
    const user = userEvent.setup();

    const select = await screen.findByLabelText('Time zone');
    expect(select).toHaveValue('Europe/London');
    await user.selectOptions(select, 'America/New_York');
    await user.click(screen.getByRole('button', { name: 'Save time zone' }));

    await waitFor(() =>
      expect(
        queryClient.getQueryData<UserResponseDto | null>(currentUserQueryOptions.queryKey)
          ?.timeZone,
      ).toBe('America/New_York'),
    );
    const put = fetchMock.mock.calls.find(([url]) => url === '/api/athlete/time-zone');
    expect(JSON.parse(String(put?.[1]?.body))).toEqual({ timeZone: 'America/New_York' });
  });

  it("sets an athlete's time zone from the browser once, when they have none", async () => {
    const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const fetchMock = stubApi({
      'GET /api/dashboard': () => ({ status: 200, body: { personalRecordSlots: [] } }),
      'GET /api/athlete/thresholds': () => ({ status: 200, body: empty }),
      'PUT /api/athlete/time-zone': (init) => ({
        status: 200,
        body: { ...runner, timeZone: JSON.parse(String(init?.body)).timeZone },
      }),
    });
    const { router, queryClient } = renderAt('/dashboard', { ...runner, timeZone: null });

    await waitFor(() =>
      expect(
        queryClient.getQueryData<UserResponseDto | null>(currentUserQueryOptions.queryKey)
          ?.timeZone,
      ).toBe(browserZone),
    );
    await router.navigate({ to: '/settings' });
    await screen.findByRole('heading', { name: 'Settings', level: 1 });

    const puts = fetchMock.mock.calls.filter(([url]) => url === '/api/athlete/time-zone');
    expect(puts).toHaveLength(1);
    expect(JSON.parse(String(puts[0]?.[1]?.body))).toEqual({ timeZone: browserZone });
  });

  it('leaves a time zone the athlete already has alone', async () => {
    const fetchMock = stubApi({
      'GET /api/athlete/thresholds': () => ({ status: 200, body: empty }),
    });
    renderAt('/settings', runner);

    await screen.findByRole('heading', { name: 'Settings', level: 1 });
    expect(fetchMock.mock.calls.some(([url]) => url === '/api/athlete/time-zone')).toBe(false);
  });
});

describe('Threshold guide', () => {
  it.each(Object.values(THRESHOLD_GUIDE))(
    '$label has a short definition, a measurement hint and what it unlocks',
    (guide) => {
      expect(guide.whatItIs.split(/\s+/).length).toBeLessThanOrEqual(20);
      expect(guide.howToMeasure.split(/\s+/).length).toBeLessThanOrEqual(30);
      expect(guide.unlocks.length).toBeGreaterThan(0);
    },
  );
});

describe('Settings explains Thresholds and Zones', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    sessionStorage.clear();
  });

  it('marks each Threshold name as a Term and says what an unset one unlocks', async () => {
    stubApi({ 'GET /api/athlete/thresholds': () => ({ status: 200, body: populated }) });
    renderAt('/settings', runner);

    const card = await screen.findByRole('region', { name: 'Thresholds' });
    for (const name of ['LTHR', 'Max HR', 'Resting HR', 'Threshold pace', 'Critical power']) {
      expect(within(card).getByRole('button', { name })).toHaveAccessibleDescription();
    }
    expect(within(card).getByText('170 bpm')).toBeInTheDocument();
    expect(
      within(card).getAllByText(/not set: unlocks vo2max \(aerobic fitness\), race prognosis/i),
    ).toHaveLength(2);
    expect(within(card).getByText(/not set: unlocks power training load/i)).toBeInTheDocument();
    expect(within(card).queryByText(/not set: unlocks heart-rate zones/i)).not.toBeInTheDocument();
  });

  it('explains what each Threshold unlocks behind "How to read this"', async () => {
    stubApi({ 'GET /api/athlete/thresholds': () => ({ status: 200, body: empty }) });
    renderAt('/settings', runner);
    const user = userEvent.setup();

    const card = await screen.findByRole('region', { name: 'Thresholds' });
    const toggle = within(card).getByRole('button', { name: 'How to read this' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);

    const panel = document.getElementById(toggle.getAttribute('aria-controls')!);
    expect(panel).toHaveTextContent(
      /max hr and resting hr: vo2max, race prognosis \(predicted race times\)/i,
    );
    expect(within(panel!).getByRole('button', { name: 'VO2max' })).toHaveAccessibleDescription(
      /most oxygen your body can use/i,
    );
    expect(panel).toHaveTextContent(/field tests/i);
    expect(panel).toHaveTextContent(
      'Heart rates are personal, not scores: a higher one is not fitter. A faster threshold pace or a higher critical power is.',
    );
  });

  it('says what an unset LTHR unlocks', async () => {
    stubApi({ 'GET /api/athlete/thresholds': () => ({ status: 200, body: empty }) });
    renderAt('/settings', runner);

    const card = await screen.findByRole('region', { name: 'Thresholds' });
    expect(
      within(card).getByText('Not set: unlocks heart-rate Zones and Load Focus by heart rate.'),
    ).toBeInTheDocument();
  });

  it('changes the measuring hint with the selected Threshold', async () => {
    stubApi({ 'GET /api/athlete/thresholds': () => ({ status: 200, body: empty }) });
    renderAt('/settings', runner);
    const user = userEvent.setup();

    const value = await screen.findByLabelText(/value \(bpm\)/i);
    expect(value).toHaveAccessibleDescription(
      `How to measure: ${THRESHOLD_GUIDE.LTHR.howToMeasure}`,
    );
    expect(screen.getByLabelText('Effective from')).toHaveAccessibleDescription(
      'The date this became true. Analytics from this date on are recalculated.',
    );

    await user.selectOptions(screen.getByLabelText('Threshold'), 'THRESHOLD_PACE');
    expect(screen.getByLabelText(/pace \(min:sec per km\)/i)).toHaveAccessibleDescription(
      `How to measure: ${THRESHOLD_GUIDE.THRESHOLD_PACE.howToMeasure}`,
    );
  });

  it('"Add LTHR" in the empty heart-rate Zones selects LTHR and focuses its value', async () => {
    stubApi({ 'GET /api/athlete/thresholds': () => ({ status: 200, body: empty }) });
    renderAt('/settings', runner);
    const user = userEvent.setup();

    await user.selectOptions(await screen.findByLabelText('Threshold'), 'MAX_HR');
    await user.click(screen.getByRole('button', { name: 'Add LTHR' }));

    expect(screen.getByLabelText('Threshold')).toHaveValue('LTHR');
    expect(screen.getByLabelText(/value \(bpm\)/i)).toHaveFocus();
  });

  it('"Add LTHR" clears the value and the error left from another Threshold', async () => {
    stubApi({ 'GET /api/athlete/thresholds': () => ({ status: 200, body: empty }) });
    renderAt('/settings', runner);
    const user = userEvent.setup();

    await user.selectOptions(await screen.findByLabelText('Threshold'), 'THRESHOLD_PACE');
    await user.type(screen.getByLabelText(/pace \(min:sec per km\)/i), 'abc');
    await user.click(screen.getByRole('button', { name: 'Add entry' }));
    expect(screen.getByText(/enter the pace as min:sec/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add LTHR' }));

    expect(screen.getByLabelText(/value \(bpm\)/i)).toHaveValue('');
    expect(screen.queryByText(/enter the pace as min:sec/i)).not.toBeInTheDocument();
  });

  it('"Add threshold pace" clears an error the Server gave for another Threshold', async () => {
    stubApi({
      'GET /api/athlete/thresholds': () => ({ status: 200, body: empty }),
      'POST /api/athlete/thresholds': () => ({
        status: 400,
        body: {
          kind: 'VALIDATION_FAILED',
          message: 'Validation failed',
          fieldErrors: { value: 'must be at most 250' },
        },
      }),
    });
    renderAt('/settings', runner);
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText(/value \(bpm\)/i), '900');
    await user.click(screen.getByRole('button', { name: 'Add entry' }));
    expect(await screen.findByText('must be at most 250')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add threshold pace' }));

    expect(screen.queryByText('must be at most 250')).not.toBeInTheDocument();
  });

  it('"Add threshold pace" in the empty pace Zones selects it and focuses its value', async () => {
    stubApi({ 'GET /api/athlete/thresholds': () => ({ status: 200, body: empty }) });
    renderAt('/settings', runner);
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'Add threshold pace' }));

    expect(screen.getByLabelText('Threshold')).toHaveValue('THRESHOLD_PACE');
    expect(screen.getByLabelText(/pace \(min:sec per km\)/i)).toHaveFocus();
  });

  it('gives each Zone its purpose and explains Seiler zones', async () => {
    stubApi({ 'GET /api/athlete/thresholds': () => ({ status: 200, body: populated }) });
    renderAt('/settings', runner);

    const hrZones = await screen.findByRole('table', { name: /heart-rate zones/i });
    expect(hrZones).toHaveAccessibleDescription(
      /^Z1 recovery · Z2 aerobic endurance \(most easy running\) · Z3 tempo · Z4 close to threshold · Z5 hard intervals\./,
    );
    expect(within(hrZones).getByRole('button', { name: 'Seiler zone' })).toBeInTheDocument();
    expect(
      screen.getByText(
        /seiler zones group the five into easy \(1\), threshold \(2\) and hard \(3\)/i,
      ),
    ).toBeInTheDocument();
  });

  it('says where suggested updates come from', async () => {
    stubApi({ 'GET /api/athlete/thresholds': () => ({ status: 200, body: populated }) });
    renderAt('/settings', runner);

    const suggestions = await screen.findByRole('region', { name: /suggested updates/i });
    expect(suggestions).toHaveTextContent(/suggested from your recent hard efforts/i);
    expect(suggestions).toHaveTextContent(/won.t suggest a value within 3% of it again/i);
  });
});
