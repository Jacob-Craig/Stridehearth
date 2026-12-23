import { describe, expect, it } from 'vitest';
import type {
  RacePredictionDto,
  RacePrognosisCurrentDto,
  RacePrognosisDayDto,
  RacePrognosisResponseDto,
} from '../src/api/generated/types.gen';
import {
  enduranceFactor,
  isTooOldToCount,
  localDay,
  prognosisInsight,
} from '../src/features/race-prognosis/prognosisInsight';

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

const current = (marathonShapePct: number): RacePrognosisCurrentDto => ({
  day: '2026-11-24',
  effectiveVo2max: 50,
  marathonShapePct,
  predictions: [
    prediction('FIVE_K', 5000, 1197),
    prediction('TEN_K', 10000, 2482),
    prediction('HALF_MARATHON', 21097.5, 5491),
    prediction('MARATHON', 42195, 11440),
  ],
});

const DAY: RacePrognosisDayDto = {
  day: '2026-08-24',
  fiveKSeconds: 1866,
  tenKSeconds: 3969,
  halfSeconds: 9217,
  marathonSeconds: 20572,
};

const words = (text: string) => text.trim().split(/\s+/).length;

describe('enduranceFactor', () => {
  it('follows the glossary: nothing for the 5K, up to +20% for the Marathon at 0% Marathon Shape', () => {
    expect(enduranceFactor(5000, 0)).toBe(1);
    expect(enduranceFactor(42195, 0)).toBeCloseTo(1.2, 12);
    expect(enduranceFactor(42195, 100)).toBe(1);
    expect(enduranceFactor(42195, 45)).toBeCloseTo(1.11, 12);
    // Half way from 5 km to the Marathon, at half Marathon Shape: a quarter of 20%.
    expect(enduranceFactor(5000 + 37195 / 2, 50)).toBeCloseTo(1.05, 12);
  });
});

describe('isTooOldToCount', () => {
  it('counts the 30 days ending today, so a Run 30 days ago is too old and one 29 days ago is not', () => {
    expect(isTooOldToCount('2026-11-23', '2026-12-23')).toBe(true);
    expect(isTooOldToCount('2026-11-24', '2026-12-23')).toBe(false);
    expect(isTooOldToCount('2026-12-23', '2026-12-23')).toBe(false);
  });
});

describe('localDay', () => {
  it('is the day in the Athlete Time Zone, or in UTC until one is set', () => {
    const lateEvening = new Date('2026-12-22T23:30:00Z');
    expect(localDay(lateEvening, 'Pacific/Auckland')).toBe('2026-12-23');
    expect(localDay(lateEvening, 'America/New_York')).toBe('2026-12-22');
    expect(localDay(lateEvening, null)).toBe('2026-12-22');
  });
});

describe('prognosisInsight', () => {
  it('names the marathon penalty and how to bring it down when Marathon Shape is low', () => {
    const insight = prognosisInsight({ current: current(45), days: [DAY] });

    expect(insight).toEqual({
      kind: 'penalty',
      penaltyPct: 11,
      marathonShapePct: 45,
      text: 'Your marathon time includes a +11% endurance penalty because Marathon Shape is 45%; more weekly distance and long runs bring it down.',
    });
    expect(words(insight.text)).toBeLessThanOrEqual(25);
  });

  it('rounds the penalty and the Marathon Shape as the card shows them', () => {
    const insight = prognosisInsight({ current: current(6.91), days: [DAY] });

    expect(insight).toMatchObject({ kind: 'penalty', penaltyPct: 19, marathonShapePct: 7 });
    expect(insight.text).toContain('+19%');
    expect(insight.text).toContain('Marathon Shape is 7%');
  });

  it('says the prediction comes from the last 30 days when Marathon Shape is 70% or more', () => {
    for (const shape of [70, 100]) {
      expect(prognosisInsight({ current: current(shape), days: [DAY] })).toEqual({
        kind: 'current',
        text: 'Based on your fitness over the last 30 days.',
      });
    }
  });

  it('says when the last prognosis was, and why there is none today, when it is stale', () => {
    const response: RacePrognosisResponseDto = {
      current: null,
      days: [{ ...DAY, day: '2026-08-23' }, DAY],
    };
    const insight = prognosisInsight(response);

    expect(insight).toEqual({
      kind: 'stale',
      text: 'No prognosis since 24 Aug 2026: none of your runs in the last 30 days had a VO2max Estimate.',
    });
    expect(words(insight.text)).toBeLessThanOrEqual(25);
  });

  it('names the prerequisites when there has never been a prognosis', () => {
    const insight = prognosisInsight({ current: null, days: [] });

    expect(insight).toEqual({
      kind: 'none',
      text: 'No prognosis yet: it needs your Max HR and Resting HR, then one qualifying run.',
    });
    expect(words(insight.text)).toBeLessThanOrEqual(25);
  });
});
