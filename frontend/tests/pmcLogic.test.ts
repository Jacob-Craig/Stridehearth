import { describe, expect, it } from 'vitest';
import type { PmcDayDto } from '../src/api/generated/types.gen';
import {
  ACWR_CORRIDOR,
  FORM_ZONES,
  formatZoneRange,
  formZoneOf,
} from '../src/features/pmc/formZones';
import { pmcInsight } from '../src/features/pmc/pmcInsight';
import { DEFAULT_PMC_RANGE, PMC_RANGES, visibleWindow } from '../src/features/pmc/pmcRange';
import { type PmcReadoutItem, pmcReadout } from '../src/features/pmc/pmcReadout';
import { acwrWithheldReason, monotonyWithheldReason } from '../src/features/pmc/pmcWithheld';
import { pmcDay, pmcSeries } from './support/fakePmcChart';

describe('Form zones', () => {
  it.each([
    [-45, 'High Risk'],
    [-30.01, 'High Risk'],
    [-30, 'Optimal'],
    [-10.01, 'Optimal'],
    [-10, 'Grey'],
    [4.99, 'Grey'],
    [5, 'Fresh'],
    [24.99, 'Fresh'],
    [25, 'Transition'],
    [60, 'Transition'],
  ])('puts a Form of %s in the %s zone', (tsb, zone) => {
    expect(formZoneOf(tsb).label).toBe(zone);
  });

  it('lists the five zones from the lowest Form to the highest, with no gaps or overlaps', () => {
    expect(FORM_ZONES.map((zone) => [zone.label, zone.min, zone.max])).toEqual([
      ['High Risk', Number.NEGATIVE_INFINITY, -30],
      ['Optimal', -30, -10],
      ['Grey', -10, 5],
      ['Fresh', 5, 25],
      ['Transition', 25, Number.POSITIVE_INFINITY],
    ]);
  });

  it('keeps the ACWR corridor at 0.80 to 1.30', () => {
    expect(ACWR_CORRIDOR).toEqual({ min: 0.8, max: 1.3 });
  });
});

function days(count: number): PmcDayDto[] {
  return Array.from({ length: count }, (_, i) => pmcDay({ date: `day-${i}` }));
}

describe('visible window of a PMC range', () => {
  it.each([
    ['90d', 400, { fromIndex: 310, toIndex: 399 }],
    ['1y', 400, { fromIndex: 35, toIndex: 399 }],
    ['all', 400, { fromIndex: 0, toIndex: 399 }],
    ['90d', 90, { fromIndex: 0, toIndex: 89 }],
    ['90d', 30, { fromIndex: 0, toIndex: 29 }],
    ['1y', 200, { fromIndex: 0, toIndex: 199 }],
    ['all', 1, { fromIndex: 0, toIndex: 0 }],
  ] as const)(
    'shows the last days of %s over %i days, clamped to the data',
    (range, count, window) => {
      expect(visibleWindow(days(count), range)).toEqual(window);
    },
  );

  it('has no window without days', () => {
    expect(visibleWindow([], 'all')).toBeNull();
  });

  it('offers 90 days, 1 year and All, defaulting to 90 days', () => {
    expect(PMC_RANGES.map((range) => [range.id, range.label])).toEqual([
      ['90d', '90 days'],
      ['1y', '1 year'],
      ['all', 'All'],
    ]);
    expect(DEFAULT_PMC_RANGE).toBe('90d');
  });
});

/** The readout's items as text, a withheld value with its reason in brackets. */
const asText = (items: readonly PmcReadoutItem[]) =>
  items.map((item) => `${item.label} ${item.value}${item.withheld ? ` [${item.withheld}]` : ''}`);

describe('PMC readout', () => {
  it("reads out every value of the day, with Form's zone, each label naming its Term", () => {
    const day = pmcDay({
      date: '2026-11-12',
      trainingLoad: 84.96,
      ctl: 42.34,
      atl: 55.12,
      tsb: -12.78,
      acwr: 1.1234,
      monotony: 1.456,
      strain: 812.4,
    });
    const readout = pmcReadout(day, '2026-01-01');

    expect(readout.date).toBe('12 Nov 2026');
    expect(asText(readout.items)).toEqual([
      'Day’s load 85.0',
      'Fitness (CTL) 42.3',
      'Fatigue (ATL) 55.1',
      'Form (TSB) -12.8 Optimal',
      'ACWR 1.12',
      'Monotony 1.46',
      'Strain 812',
    ]);
    expect(readout.items.map((item) => item.term)).toEqual([
      'training-load',
      'ctl',
      'atl',
      'tsb',
      'acwr',
      'monotony',
      'strain',
    ]);
  });

  it('shows a dash with its reason for a withheld ACWR, Monotony and Strain', () => {
    const day = pmcDay({ date: '2026-01-03', acwr: null, monotony: null, strain: null });
    expect(asText(pmcReadout(day, '2026-01-01').items).slice(4)).toEqual([
      'ACWR — [Needs 5 weeks of training history.]',
      'Monotony — [Needs a week of history.]',
      'Strain — [Needs a week of history.]',
    ]);
  });
});

describe('why a PMC value is withheld', () => {
  const on = (date: string, overrides: Partial<PmcDayDto> = {}) => pmcDay({ date, ...overrides });

  it.each([
    ['the first scored day', '2026-01-01'],
    ['33 days after it', '2026-02-03'],
  ])('withholds ACWR on %s for want of 5 weeks of history', (_, date) => {
    expect(acwrWithheldReason(on(date), '2026-01-01')).toBe('Needs 5 weeks of training history.');
  });

  it('blames an empty chronic window from 34 days after the first scored day', () => {
    expect(acwrWithheldReason(on('2026-02-04'), '2026-01-01')).toBe(
      'No load in the 4 weeks before last week.',
    );
    expect(acwrWithheldReason(on('2026-06-30'), '2026-01-01')).toBe(
      'No load in the 4 weeks before last week.',
    );
  });

  it('has no reason for an ACWR that is shown', () => {
    expect(acwrWithheldReason(on('2026-03-01', { acwr: 0.95 }), '2026-01-01')).toBeNull();
  });

  it.each([
    ['the first scored day', '2026-01-01'],
    ['5 days after it', '2026-01-06'],
  ])('withholds Monotony on %s for want of a week of history', (_, date) => {
    expect(monotonyWithheldReason(on(date), '2026-01-01')).toBe('Needs a week of history.');
  });

  it('blames a week of equal loads from 6 days after the first scored day', () => {
    expect(monotonyWithheldReason(on('2026-01-07'), '2026-01-01')).toBe(
      'Undefined when every day of the week had the same load.',
    );
  });

  it('has no reason for a Monotony that is shown', () => {
    expect(monotonyWithheldReason(on('2026-01-07', { monotony: 1.2 }), '2026-01-01')).toBeNull();
  });
});

describe('PMC insight', () => {
  /** A week of days of load 50 ending with `day`. */
  const loadedWeekEndingWith = (day: PmcDayDto) => [...pmcSeries(6, '2026-11-17').days, day];

  it('says Fitness is falling after a week without Training Load, counting the days', () => {
    const series = pmcSeries(20, '2026-11-18').days.map((day, i) =>
      i >= 11 ? { ...day, trainingLoad: 0 } : day,
    );
    const latest = { ...series.at(-1)!, tsb: 12, acwr: 0.2 };
    expect(pmcInsight(latest, [...series.slice(0, -1), latest])).toBe(
      'No Training Load in the last 9 days: Fitness is slowly falling.',
    );
  });

  it('does not count six days without load as a lapse', () => {
    const series = pmcSeries(20, '2026-11-18').days.map((day, i) =>
      i >= 14 ? { ...day, trainingLoad: 0 } : day,
    );
    const latest = { ...series.at(-1)!, tsb: 12, acwr: null };
    expect(pmcInsight(latest, [...series.slice(0, -1), latest])).toMatch(/^Form 12\.0 \(Fresh\)/);
  });

  it('warns of a ramp when ACWR is above the corridor, before the Form Zone', () => {
    const day = pmcDay({ date: '2026-11-18', trainingLoad: 90, tsb: -35, acwr: 1.4567 });
    expect(pmcInsight(day, loadedWeekEndingWith(day))).toBe(
      'Load this week is 1.46× your recent average: you’re ramping up faster than usual.',
    );
  });

  it('keeps to the Form Zone at the top of the corridor', () => {
    const day = pmcDay({ date: '2026-11-18', trainingLoad: 90, tsb: -18, acwr: 1.3 });
    expect(pmcInsight(day, loadedWeekEndingWith(day))).toMatch(/^Form -18\.0 \(Optimal\)/);
  });

  it.each([
    [-34.2, 'Form -34.2 (High Risk): you’re carrying a lot of fatigue. Consider easier days.'],
    [-30.01, 'Form -30.0 (High Risk): you’re carrying a lot of fatigue. Consider easier days.'],
    [-30, 'Form -30.0 (Optimal): a productive training block. Fitness is building.'],
    [-18, 'Form -18.0 (Optimal): a productive training block. Fitness is building.'],
    [-10, 'Form -10.0 (Grey): you’re neither building Fitness hard nor resting.'],
    [3, 'Form 3.0 (Grey): you’re neither building Fitness hard nor resting.'],
    [5, 'Form 5.0 (Fresh): well rested. A good window to race.'],
    [12, 'Form 12.0 (Fresh): well rested. A good window to race.'],
    [25, 'Form 25.0 (Transition): very rested. Fitness fades if this lasts for weeks.'],
    [30, 'Form 30.0 (Transition): very rested. Fitness fades if this lasts for weeks.'],
  ])('reads a Form of %s by its zone', (tsb, sentence) => {
    const day = pmcDay({ date: '2026-11-18', trainingLoad: 50, tsb, acwr: 1.0 });
    expect(pmcInsight(day, loadedWeekEndingWith(day))).toBe(sentence);
  });

  it('stays within 25 words in every branch', () => {
    const sentences = [-40, -20, 0, 10, 40].map((tsb) => {
      const day = pmcDay({ date: '2026-11-18', trainingLoad: 50, tsb, acwr: 1.0 });
      return pmcInsight(day, loadedWeekEndingWith(day));
    });
    const ramp = pmcDay({ date: '2026-11-18', trainingLoad: 50, acwr: 2 });
    sentences.push(pmcInsight(ramp, loadedWeekEndingWith(ramp)));
    for (const sentence of sentences) {
      expect(sentence.split(/\s+/).length).toBeLessThanOrEqual(25);
    }
  });
});

describe('Form Zone meanings', () => {
  it('give every zone its range and a one-line meaning', () => {
    expect(FORM_ZONES.map((zone) => formatZoneRange(zone))).toEqual([
      'below -30',
      '-30 up to -10',
      '-10 up to 5',
      '5 up to 25',
      '25 and above',
    ]);
    for (const zone of FORM_ZONES) expect(zone.meaning).toMatch(/\.$/);
  });
});
