import { describe, expect, it } from 'vitest';
import type { RacePredictionDto, RaceSplitPlanResponseDto } from '../src/api/generated/types.gen';
import {
  formatGoalTime,
  initialGoalSeconds,
  parseGoalTime,
  predictedGoal,
  splitsTsv,
} from '../src/features/race-split-plan/splitPlan';

const prediction = (
  distance: RacePredictionDto['distance'],
  meters: number,
  predictedSeconds: number,
): RacePredictionDto => ({
  distance,
  meters,
  vdotSeconds: predictedSeconds,
  predictedSeconds,
  enduranceFactor: 1,
  courseFactor: 1,
});

const PREDICTIONS = [
  prediction('FIVE_K', 5000, 1200),
  prediction('TEN_K', 10000, 2500),
  prediction('HALF_MARATHON', 21097.5, 5400),
  prediction('MARATHON', 42195, 11400),
];

describe('predictedGoal', () => {
  it('respreads a climb-only Course Derating over the course length (the precondition)', () => {
    // courseFactor = 1 + 4 × climb / raceM holds only for a prognosis queried with elevationGainM alone
    // (RaceSplitPlanPage). A 100 m climb on a 10 km race derates it by 4 %; over a 20 km course that climb
    // costs half as much: 2500 × (1 + 0.04 / 2) × 2^1.06. Any other factor in courseFactor (e.g. heat)
    // would be scaled by raceM / courseM here too, so do not add one to that query.
    const derated = { ...prediction('TEN_K', 10000, 2600), courseFactor: 1.04 };
    const seconds = Math.round(2500 * 1.02 * 2 ** 1.06);
    expect(predictedGoal(20000, [derated])).toEqual({
      distance: 'TEN_K',
      seconds,
      extrapolated: true,
    });
  });

  it("scales the nearest race distance's predicted time to the course by Riegel's exponent 1.06", () => {
    // 5400 × (21300 / 21097.5)^1.06 = 5454.96 s, rounded.
    expect(predictedGoal(21300, PREDICTIONS)).toEqual({
      distance: 'HALF_MARATHON',
      seconds: 5455,
      extrapolated: false,
    });
  });

  it('takes the predicted time unscaled on a course of exactly the race distance', () => {
    expect(predictedGoal(10000, PREDICTIONS)).toEqual({
      distance: 'TEN_K',
      seconds: 2500,
      extrapolated: false,
    });
  });

  it('makes a course shorter than the race distance faster', () => {
    // 1200 × (4600 / 5000)^1.06 = 1098.49 s.
    expect(predictedGoal(4600, PREDICTIONS)).toEqual({
      distance: 'FIVE_K',
      seconds: 1098,
      extrapolated: false,
    });
  });

  it('extrapolates from the nearest race distance for a course more than 10% from every one', () => {
    // 30 km is 8902.5 m over the Half and 12195 m short of the Marathon:
    // 5400 × (30000 / 21097.5)^1.06 = 7842.55 s.
    expect(predictedGoal(30000, PREDICTIONS)).toEqual({
      distance: 'HALF_MARATHON',
      seconds: 7843,
      extrapolated: true,
    });
    // 4.4 km is 12% short of the 5K: 1200 × (4400 / 5000)^1.06 = 1047.93 s.
    expect(predictedGoal(4400, PREDICTIONS)).toEqual({
      distance: 'FIVE_K',
      seconds: 1048,
      extrapolated: true,
    });
  });

  it("spreads the race distance's climb Course Derating over the course's own length", () => {
    // The 10K's 2600 s is 2500 s derated by 1.04, 100 m of climb over 10 km. Over a 15 km course the same
    // climb adds 4 × 100 / 15000 = 2.67%: 2500 × 1.026667 × (15000 / 10000)^1.06 = 3944.81 s.
    const derated = [{ ...PREDICTIONS[1]!, predictedSeconds: 2600, courseFactor: 1.04 }];
    expect(predictedGoal(15000, derated)).toEqual({
      distance: 'TEN_K',
      seconds: 3945,
      extrapolated: true,
    });
  });

  it('suggests nothing when the scaled time is outside the Goal Times the API accepts', () => {
    // 1200 × (200 / 5000)^1.06 = 39.6 s, under a minute.
    expect(predictedGoal(200, PREDICTIONS)).toBeNull();
  });

  it('suggests nothing without predictions', () => {
    expect(predictedGoal(21300, [])).toBeNull();
  });
});

describe('Goal Time input', () => {
  it('reads h:mm:ss, mm:ss and m:ss', () => {
    expect(parseGoalTime('1:30:00')).toEqual({ ok: true, seconds: 5400 });
    expect(parseGoalTime(' 45:07 ')).toEqual({ ok: true, seconds: 2707 });
    expect(parseGoalTime('3:05:59')).toEqual({ ok: true, seconds: 11159 });
  });

  it('refuses malformed times and times outside a minute to a day', () => {
    expect(parseGoalTime('')).toMatchObject({ ok: false });
    expect(parseGoalTime('fast')).toMatchObject({ ok: false });
    expect(parseGoalTime('1:75')).toMatchObject({ ok: false });
    expect(parseGoalTime('0:59')).toMatchObject({ ok: false });
    expect(parseGoalTime('24:00:01')).toMatchObject({ ok: false });
    expect(parseGoalTime('24:00:00')).toEqual({ ok: true, seconds: 86400 });
  });

  it('writes a Goal Time as h:mm:ss', () => {
    expect(formatGoalTime(5455)).toBe('1:30:55');
    expect(formatGoalTime(1100)).toBe('0:18:20');
  });

  it("starts from the Activity's own time, kept within a minute and a day", () => {
    expect(initialGoalSeconds(2700)).toBe(2700);
    expect(initialGoalSeconds(20)).toBe(60);
    expect(initialGoalSeconds(100_000)).toBe(86400);
  });
});

describe('splitsTsv', () => {
  it('writes one tab-separated row per split under a header', () => {
    const plan: RaceSplitPlanResponseDto = {
      activityId: 9,
      courseDistanceM: 1400,
      goalSeconds: 380,
      unit: 'KM',
      biasPct: 0,
      elevationGainM: 12,
      profile: [],
      splits: [
        {
          index: 1,
          startM: 0,
          endM: 1000,
          distanceM: 1000,
          targetSeconds: 280.4,
          paceSecondsPerUnit: 280.4,
          cumulativeSeconds: 280.4,
          elevationGainM: 12,
          elevationLossM: 0.4,
          avgGradePct: 1.16,
        },
        {
          index: 2,
          startM: 1000,
          endM: 1400,
          distanceM: 400,
          targetSeconds: 99.6,
          paceSecondsPerUnit: 249,
          cumulativeSeconds: 380,
          elevationGainM: null,
          elevationLossM: null,
          avgGradePct: null,
        },
      ],
    };

    expect(splitsTsv(plan)).toBe(
      [
        'Split\tTo (km)\tTarget\tPace (/km)\tCumulative\tGain (m)\tLoss (m)\tGrade (%)',
        '1\t1.00\t4:40\t4:40\t4:40\t12\t0\t1.2',
        '2\t1.40\t1:40\t4:09\t6:20\t\t\t',
      ].join('\n'),
    );
  });
});
