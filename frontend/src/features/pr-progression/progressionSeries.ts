/**
 * Pure helpers for the **Personal Record Progression** chart: which Benchmark Distance it opens on
 * and the step points it plots. Its date axis is labelled by `dateTickLabels` in `charts/dateAxis`.
 */
import type { BenchmarkProgressionDto, PersonalRecordStepDto } from '../../api/generated/types.gen';
import { formatDate, formatDuration } from '../../lib/format';

/** The panel's sentence without records: the shortest Benchmark Distance is 400 m. */
export const NO_RECORDS_INSIGHT = 'No records yet: import a Run of 400 m or more.';

/**
 * The panel's insight (L2): the most recent Personal Record of any Benchmark Distance and how much faster
 * it was than the record before it. When one Run set several records, the longest distance is named.
 */
export function prProgressionInsight(progressions: readonly BenchmarkProgressionDto[]): string {
  let latest:
    | { progression: BenchmarkProgressionDto; index: number; startedMs: number }
    | undefined;
  for (const progression of progressions) {
    const index = progression.records.length - 1;
    const record = progression.records[index];
    if (!record) continue;
    const startedMs = Date.parse(record.activityStartedAt);
    if (
      !latest ||
      startedMs > latest.startedMs ||
      (startedMs === latest.startedMs &&
        progression.distanceMeters > latest.progression.distanceMeters)
    ) {
      latest = { progression, index, startedMs };
    }
  }
  if (!latest) return NO_RECORDS_INSIGHT;
  const { progression, index } = latest;
  const record = progression.records[index]!;
  const previous = progression.records[index - 1];
  const set = `${progression.benchmarkName}, ${formatDuration(record.elapsedTimeSeconds)} on ${formatDate(record.activityStartedAt)}`;
  if (!previous) return `Latest record: ${set}, your first at that distance.`;
  // Subtracted as shown (whole seconds), so the difference always agrees with the two times.
  const gain = Math.round(previous.elapsedTimeSeconds) - Math.round(record.elapsedTimeSeconds);
  return `Latest record: ${set} (${gain > 0 ? `−${formatDuration(gain)}` : 'faster by under a second'}).`;
}

/** Height of the chart's canvas; the React card reserves the same slot. */
export const PROGRESSION_PLOT_HEIGHT_PX = 220;

export type BenchmarkDistance = BenchmarkProgressionDto['benchmarkDistance'];

/** `x` in epoch seconds (uPlot's time scale), `y` in elapsed seconds. */
export interface StepPoints {
  readonly x: number[];
  readonly y: number[];
}

/** The longest Benchmark Distance that has a record, or `null` when none has. */
export function defaultBenchmark(
  progressions: readonly BenchmarkProgressionDto[],
): BenchmarkDistance | null {
  const withRecords = progressions.filter((p) => p.records.length > 0);
  if (withRecords.length === 0) return null;
  return withRecords.reduce((longest, p) =>
    p.distanceMeters > longest.distanceMeters ? p : longest,
  ).benchmarkDistance;
}

/**
 * One point per record at its Activity's start, plus a last point at `nowMs` repeating the current
 * record, so the final step reaches today.
 */
export function progressionSteps(
  records: readonly PersonalRecordStepDto[],
  nowMs: number,
): StepPoints {
  const x = records.map((r) => Date.parse(r.activityStartedAt) / 1000);
  const y = records.map((r) => r.elapsedTimeSeconds);
  const lastX = x.at(-1);
  const lastY = y.at(-1);
  const now = nowMs / 1000;
  if (lastX !== undefined && lastY !== undefined && now > lastX) {
    x.push(now);
    y.push(lastY);
  }
  return { x, y };
}
