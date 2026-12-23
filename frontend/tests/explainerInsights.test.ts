import { describe, expect, it } from 'vitest';
import type {
  BenchmarkProgressionDto,
  LoadFocusResponseDto,
  LoadFocusWindowDto,
  PersonalRecordStepDto,
} from '../src/api/generated/types.gen';
import { loadFocusInsight } from '../src/features/load-focus/loadFocus';
import { prProgressionInsight } from '../src/features/pr-progression/progressionSeries';

const CORRIDORS = [
  { zone: 1, lowerShare: 0.75, upperShare: 0.85 },
  { zone: 2, lowerShare: 0, upperShare: 0.05 },
  { zone: 3, lowerShare: 0.15, upperShare: 0.2 },
];

function window(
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

/** A Load Focus whose latest 28-day window is [twentyEightDay]; the 7-day window never matters. */
const focus = (twentyEightDay: LoadFocusWindowDto): LoadFocusResponseDto => ({
  timeZone: 'Europe/London',
  corridors: CORRIDORS,
  minLabelledSeconds: 3600,
  days: [
    { date: '2026-11-23', sevenDay: twentyEightDay, twentyEightDay },
    {
      date: '2026-11-24',
      sevenDay: window(0, 100, 0, 'THRESHOLD_HEAVY'),
      twentyEightDay,
    },
  ],
});

const words = (sentence: string) => sentence.split(/\s+/).length;

describe('loadFocusInsight', () => {
  it('says nothing without zoned running, which the empty state already explains', () => {
    expect(loadFocusInsight(focus(window(0, 0, 0, null)))).toBeNull();
    expect(loadFocusInsight({ ...focus(window(0, 0, 0, null)), days: [] })).toBeNull();
  });

  it('names the shortfall under an hour of zoned time, and what fills it', () => {
    expect(loadFocusInsight(focus(window(40, 0, 5, null)))).toBe(
      '28 days: only 45 min of zoned running. A label needs 1 h 00 min: record more Runs with heart rate or pace.',
    );
  });

  it('puts too much threshold first, with its share against the target', () => {
    expect(loadFocusInsight(focus(window(140, 60, 0, 'PYRAMIDAL')))).toBe(
      '28 days: 30% of your time is at threshold, against a 0–5% target. Slow your easy runs down.',
    );
  });

  it('reads all-easy running as missing high intensity', () => {
    expect(loadFocusInsight(focus(window(120, 2, 0, 'PYRAMIDAL')))).toBe(
      '28 days: almost all easy running. Add one high-intensity session a week if you want speed.',
    );
  });

  it('names a little high intensity against its target', () => {
    expect(loadFocusInsight(focus(window(90, 4, 6, 'POLARIZED')))).toBe(
      '28 days: 6% of your time is high intensity, against a 15–20% target. Add one high-intensity session a week if you want speed.',
    );
  });

  it('names too much high intensity against its target', () => {
    expect(loadFocusInsight(focus(window(70, 0, 30, 'POLARIZED')))).toBe(
      '28 days: 30% of your time is high intensity, against a 15–20% target. Keep more of your running easy.',
    );
  });

  it('reads a polarized mix inside the corridors as close to the target', () => {
    expect(loadFocusInsight(focus(window(80, 4, 16, 'POLARIZED')))).toBe(
      '28 days: a polarized mix, close to the target.',
    );
  });

  it('keeps every sentence within the 25-word budget', () => {
    for (const w of [
      window(40, 0, 5, null),
      window(140, 60, 0, 'PYRAMIDAL'),
      window(120, 2, 0, 'PYRAMIDAL'),
      window(90, 4, 6, 'POLARIZED'),
      window(70, 0, 30, 'POLARIZED'),
      window(80, 4, 16, 'POLARIZED'),
    ]) {
      expect(words(loadFocusInsight(focus(w)) ?? '')).toBeLessThanOrEqual(25);
    }
  });
});

const step = (activityId: number, startedAt: string, seconds: number): PersonalRecordStepDto => ({
  activityId,
  activityTitle: `Run ${activityId}`,
  activityStartedAt: startedAt,
  elapsedTimeSeconds: seconds,
});

const progression = (
  benchmarkDistance: BenchmarkProgressionDto['benchmarkDistance'],
  benchmarkName: string,
  distanceMeters: number,
  records: PersonalRecordStepDto[],
): BenchmarkProgressionDto => ({ benchmarkDistance, benchmarkName, distanceMeters, records });

describe('prProgressionInsight', () => {
  it('asks for a Run as long as the shortest Benchmark Distance when there is no record', () => {
    expect(prProgressionInsight([])).toBe('No records yet: import a Run of 400 m or more.');
    expect(prProgressionInsight([progression('FIVE_KILOMETERS', '5k', 5000, [])])).toBe(
      'No records yet: import a Run of 400 m or more.',
    );
  });

  it('names the latest record of any distance and how much it improved', () => {
    const progressions = [
      progression('FIVE_KILOMETERS', '5k', 5000, [
        step(1, '2026-01-01T08:00:00Z', 1600),
        step(2, '2026-04-01T08:00:00Z', 1500),
      ]),
      progression('TEN_KILOMETERS', '10k', 10000, [
        step(3, '2026-02-01T08:00:00Z', 3883),
        step(4, '2026-05-03T08:00:00Z', 3612),
      ]),
    ];

    expect(prProgressionInsight(progressions)).toBe(
      'Latest record: 10k, 01:00:12 on 3 May 2026 (−04:31).',
    );
  });

  it('subtracts the times as shown, and never claims a gain of 00:00', () => {
    const fiveK = (before: number, after: number) =>
      prProgressionInsight([
        progression('FIVE_KILOMETERS', '5k', 5000, [
          step(1, '2026-01-01T08:00:00Z', before),
          step(2, '2026-04-01T08:00:00Z', after),
        ]),
      ]);

    expect(fiveK(1500.6, 1499.4)).toBe('Latest record: 5k, 24:59 on 1 Apr 2026 (−00:02).');
    expect(fiveK(1500.3, 1500.1)).toBe(
      'Latest record: 5k, 25:00 on 1 Apr 2026 (faster by under a second).',
    );
  });

  it('calls a distance’s first record its first, with nothing to improve on', () => {
    const progressions = [
      progression('ONE_KILOMETER', '1k', 1000, [step(1, '2026-03-01T08:00:00Z', 240)]),
    ];

    expect(prProgressionInsight(progressions)).toBe(
      'Latest record: 1k, 04:00 on 1 Mar 2026, your first at that distance.',
    );
  });

  it('names the longer distance when one Run set two records', () => {
    const progressions = [
      progression('ONE_KILOMETER', '1k', 1000, [step(1, '2026-03-01T08:00:00Z', 240)]),
      progression('FIVE_KILOMETERS', '5k', 5000, [step(1, '2026-03-01T08:00:00Z', 1400)]),
    ];

    expect(prProgressionInsight(progressions)).toMatch(/^Latest record: 5k, 23:20/);
  });
});
