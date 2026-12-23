import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  zDecouplingUnavailableReason,
  zTrainingLoadUnavailableReason,
  zVo2MaxUnavailableReason,
} from '../src/api/generated/zod.gen';
import { activityMetricsExplainer } from '../src/features/activity-detail/activityMetricsExplainer';
import {
  type AbsenceCopy,
  AbsenceNote,
  DECOUPLING_ABSENCE,
  TRAINING_LOAD_ABSENCE,
  trainingLoadAbsence,
  VO2MAX_ABSENCE,
} from '../src/features/activity-detail/metricAbsence';
import { EXPLAINERS } from '../src/features/explainers/registry';
import type { ActivitySport } from '../src/lib/format';

const words = (text: string) => text.trim().split(/\s+/).length;

/** Every reason the API can send, read from the generated contract so a new enum value fails here. */
const TABLES: ReadonlyArray<
  readonly [
    metric: string,
    reasons: readonly string[],
    table: Readonly<Record<string, AbsenceCopy>>,
  ]
> = [
  ['Aerobic Decoupling', zDecouplingUnavailableReason.options, DECOUPLING_ABSENCE],
  ['VO2max', zVo2MaxUnavailableReason.options, VO2MAX_ABSENCE],
  ['Training Load', zTrainingLoadUnavailableReason.options, TRAINING_LOAD_ABSENCE],
];

describe.each(TABLES)('%s absence copy', (_metric, reasons, table) => {
  it.each(reasons)('%s has a reason and a fix', (reason) => {
    const copy = table[reason];
    expect(copy, `no copy for ${reason}`).toBeDefined();
    expect(copy!.reason).toMatch(/^[A-Z][^:]+: .+\.$/);
    expect(copy!.fix).toMatch(/^[A-Z].+\.$/);
    expect(words(`${copy!.reason} ${copy!.fix}`)).toBeLessThanOrEqual(25);
    expect(`${copy!.reason} ${copy!.fix}`).not.toMatch(/\b(simply|just)\b|!/i);
  });

  it('has no copy for a reason the API cannot send', () => {
    expect(Object.keys(table).sort()).toEqual([...reasons].sort());
  });
});

describe('trainingLoadAbsence', () => {
  it.each(['RIDE', 'SWIM', 'WORKOUT'] as const satisfies readonly ActivitySport[])(
    'does not blame power for a %s, whose power never counts',
    (sport) => {
      const copy = trainingLoadAbsence('NO_USABLE_STREAM', sport);
      expect(copy.reason).not.toMatch(/power/i);
      expect(copy.reason).toMatch(/heart rate/i);
    },
  );

  it.each(['RUN', 'WALK', 'HIKE'] as const)('names heart rate or power for a %s', (sport) => {
    expect(trainingLoadAbsence('NO_USABLE_STREAM', sport)).toBe(
      TRAINING_LOAD_ABSENCE.NO_USABLE_STREAM,
    );
  });

  it.each([
    ['RUN', 'Add your threshold pace, or Max and Resting HR, in Settings.'],
    ['WALK', 'Add your critical power, or Max and Resting HR, in Settings.'],
    ['HIKE', 'Add your critical power, or Max and Resting HR, in Settings.'],
    ['RIDE', 'Add Max and Resting HR in Settings.'],
    ['SWIM', 'Add Max and Resting HR in Settings.'],
    ['WORKOUT', 'Add Max and Resting HR in Settings.'],
  ] as const)('asks a %s only for Thresholds that would score it', (sport, fix) => {
    expect(trainingLoadAbsence('NO_THRESHOLDS', sport)).toEqual({
      ...TRAINING_LOAD_ABSENCE.NO_THRESHOLDS,
      fix,
    });
  });
});

function renderWithRouter(ui: React.ReactNode) {
  const router = createRouter({
    routeTree: createRootRoute({ component: () => ui }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  return render(<RouterProvider router={router} />);
}

describe('AbsenceNote', () => {
  it('shows the reason as text and links the fix to Settings', async () => {
    renderWithRouter(<AbsenceNote copy={VO2MAX_ABSENCE.NO_HEART_RATE_THRESHOLDS} />);

    expect(await screen.findByText(VO2MAX_ABSENCE.NO_HEART_RATE_THRESHOLDS.reason)).toBeVisible();
    expect(
      screen.getByRole('link', { name: VO2MAX_ABSENCE.NO_HEART_RATE_THRESHOLDS.fix }),
    ).toHaveAttribute('href', '/settings');
  });

  it('shows a fix with nowhere to go as plain text', async () => {
    renderWithRouter(<AbsenceNote copy={DECOUPLING_ABSENCE.NOT_STEADY} />);

    expect(await screen.findByText(DECOUPLING_ABSENCE.NOT_STEADY.fix)).toBeVisible();
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('activityMetricsExplainer', () => {
  it('is registered for the Guide', () => {
    expect(EXPLAINERS).toContain(activityMetricsExplainer);
  });

  it('keeps its subtitle within one sentence of 20 words', () => {
    expect(activityMetricsExplainer.title).toBe('About these metrics');
    expect(words(activityMetricsExplainer.subtitle)).toBeLessThanOrEqual(20);
    expect(activityMetricsExplainer.subtitle).toMatch(/^[^.]+\.$/);
  });

  it('has one bullet of at most 15 words per derived metric, at most 4 per part', async () => {
    const { container } = renderWithRouter(
      <>
        <div data-part="shows">{activityMetricsExplainer.whatItShows}</div>
        <div data-part="read">{activityMetricsExplainer.howToRead}</div>
      </>,
    );
    await screen.findByRole('button', { name: 'NGP' });
    {
      const bullets = [...container.querySelectorAll('li')].map((li) => li.textContent ?? '');
      for (const part of container.querySelectorAll('[data-part]')) {
        expect(part.querySelectorAll('li').length).toBeLessThanOrEqual(4);
      }
      for (const bullet of bullets) expect(words(bullet), bullet).toBeLessThanOrEqual(15);
      const text = bullets.join(' ');
      for (const metric of [
        'NGP',
        'EF',
        'Aerobic Decoupling',
        'VO2max',
        'Training Load',
        'Min Stamina',
      ]) {
        expect(text).toContain(metric);
      }
    }
  });
});
