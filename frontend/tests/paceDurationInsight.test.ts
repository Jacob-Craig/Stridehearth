import { describe, expect, it } from 'vitest';
import type {
  CriticalSpeedFitDto,
  CriticalSpeedPointDto,
  PeakEffortDto,
  PeakEffortSlotDto,
  PeakEffortsResponseDto,
} from '../src/api/generated/types.gen';
import { paceDurationInsight } from '../src/features/pace-duration/paceDurationInsight';

const effort = (value: number): PeakEffortDto => ({
  value,
  activityId: 1,
  activityTitle: 'Run 1',
  activityStartedAt: '2026-10-01T08:00:00Z',
});

const slot = (
  durationSeconds: number,
  recent: number | null,
  allTime: number | null,
): PeakEffortSlotDto => ({
  benchmarkDuration: 'TWENTY_MINUTES',
  durationSeconds,
  recent: recent === null ? null : effort(recent),
  allTime: allTime === null ? null : effort(allTime),
});

/** Peaks at 2 and 20 min; the 20-minute 90-day best is `recent20` against an all-time best of `allTime20`. */
const peaks = (recent20: number | null = 4.0, allTime20: number | null = 4.0) => {
  const slots = [slot(120, 5.0, 5.0), slot(1200, recent20, allTime20)];
  return { windowDays: 90, pace: slots, power: slots } satisfies PeakEffortsResponseDto;
};

const NO_PEAKS: PeakEffortsResponseDto = { windowDays: 90, pace: [], power: [] };

const model = (criticalValue: number, reserveCapacity: number): CriticalSpeedFitDto => ({
  status: 'MODEL',
  criticalValue,
  reserveCapacity,
  rSquared: 0.99,
  pointCount: 5,
  points: [],
});

const point = (durationSeconds: number, value: number): CriticalSpeedPointDto => ({
  benchmarkDuration: 'TWO_MINUTES',
  durationSeconds,
  value,
  activityId: 1,
});

const noModel = (
  status: Exclude<CriticalSpeedFitDto['status'], 'MODEL'>,
  points: CriticalSpeedPointDto[] = [],
): CriticalSpeedFitDto => ({
  status,
  criticalValue: null,
  reserveCapacity: null,
  rSquared: status === 'INSUFFICIENT_POINTS' ? null : 0.95,
  pointCount: points.length,
  points,
});

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;

describe('paceDurationInsight', () => {
  it('names Critical Speed as a pace and what it roughly means', () => {
    const insight = paceDurationInsight(peaks(), model(1000 / 363, 166), 'pace');

    expect(insight).toEqual({
      text: 'Critical Speed 06:03 /km: the fastest pace you can hold without steadily tiring.',
      needsEfforts: false,
    });
  });

  it('names Critical Power in watts in power mode', () => {
    const insight = paceDurationInsight(peaks(300, 300), model(300, 20_000), 'power');

    expect(insight?.text).toBe(
      'Critical Power 300 W: the highest power you can hold without steadily tiring.',
    );
  });

  it('adds how far the 90-day 20-minute best is behind the all-time one when more than 5% slower', () => {
    const insight = paceDurationInsight(peaks(3.72, 4.0), model(3.8, 200), 'pace');

    expect(insight?.text).toBe(
      'Critical Speed 04:23 /km: the fastest pace you can hold without steadily tiring, and your recent 20-minute best is 7% slower than your all-time best.',
    );
    expect(words(insight!.text)).toBeLessThanOrEqual(25);
  });

  it('says lower, not slower, for power', () => {
    const insight = paceDurationInsight(peaks(270, 300), model(280, 20_000), 'power');

    expect(insight?.text).toMatch(
      /your recent 20-minute best is 10% lower than your all-time best\.$/,
    );
  });

  it('leaves the gap out at 5% or less, or without both 20-minute bests', () => {
    for (const [recent, allTime] of [
      [3.81, 4.0],
      [null, 4.0],
      [4.0, null],
    ] as const) {
      expect(
        paceDurationInsight(peaks(recent, allTime), model(3.8, 200), 'pace')?.text,
      ).not.toMatch(/20-minute/);
    }
  });

  it('says a model needs a Run of 5 minutes or more when it has too few efforts', () => {
    const insight = paceDurationInsight(peaks(), noModel('INSUFFICIENT_POINTS'), 'pace');

    expect(insight).toEqual({
      text: 'No Critical Speed model yet: it needs a Run of 5 minutes or more, with speed data, in the last 90 days.',
      needsEfforts: true,
    });
  });

  it('says it needs power data for a Critical Power model', () => {
    expect(paceDurationInsight(peaks(), noModel('INSUFFICIENT_POINTS'), 'power')?.text).toBe(
      'No Critical Power model yet: it needs a Run of 5 minutes or more, with power data, in the last 90 days.',
    );
  });

  it('asks for all-out efforts when the bests fit the model poorly', () => {
    const insight = paceDurationInsight(peaks(), noModel('POOR_FIT'), 'pace');

    expect(insight).toEqual({
      text: 'No Critical Speed model yet: your 2–20 minute bests of the last 90 days don’t fit one well. Add a few all-out 3–10 minute efforts.',
      needsEfforts: true,
    });
  });

  it('says the bests look like steady runs when D′ comes out under the floor', () => {
    // 5.0, 4.9 and 4.8 m/s over 2, 5 and 10 min: a positive slope with a small intercept.
    const fit = noModel('NON_PHYSICAL', [point(120, 5.0), point(300, 4.9), point(600, 4.8)]);

    expect(paceDurationInsight(peaks(), fit, 'pace')).toEqual({
      text: 'No Critical Speed model yet: your hardest efforts look like steady runs. Add a few hard 3–10 minute efforts.',
      needsEfforts: true,
    });
  });

  it('says the Critical Speed came out at zero or less when the fitted line does not rise', () => {
    // Each longer best covers less distance than the one before: the distance-time line falls.
    const fit = noModel('NON_PHYSICAL', [point(120, 5.0), point(300, 1.9), point(600, 0.9)]);

    expect(paceDurationInsight(peaks(), fit, 'pace')?.text).toBe(
      'No Critical Speed model yet: your 2–20 minute bests give an impossible Critical Speed of zero or less. Add hard 3–10 minute efforts.',
    );
  });

  it('uses Critical Power for the no-model reasons in power mode', () => {
    const fit = noModel('NON_PHYSICAL', [point(120, 300), point(300, 290), point(600, 285)]);

    expect(paceDurationInsight(peaks(), fit, 'power')?.text).toBe(
      'No Critical Power model yet: your hardest efforts look like steady runs. Add a few hard 3–10 minute efforts.',
    );
  });

  it('keeps every sentence within the 25-word budget', () => {
    const fits = [
      noModel('INSUFFICIENT_POINTS'),
      noModel('POOR_FIT'),
      noModel('NON_PHYSICAL', [point(120, 5.0), point(300, 4.9), point(600, 4.8)]),
      noModel('NON_PHYSICAL', [point(120, 5.0), point(300, 1.9), point(600, 0.9)]),
    ];
    for (const fit of fits) {
      for (const mode of ['pace', 'power'] as const) {
        for (const sentence of paceDurationInsight(peaks(), fit, mode)!.text.split(/(?<=\.) /)) {
          expect(words(sentence)).toBeLessThanOrEqual(25);
        }
      }
    }
  });

  it('has nothing to say without any peaks, which the empty state explains', () => {
    expect(paceDurationInsight(NO_PEAKS, model(4, 200), 'pace')).toBeNull();
  });

  it('has nothing to say without a fit, while the model loads', () => {
    expect(paceDurationInsight(peaks(), null, 'pace')).toBeNull();
  });
});
