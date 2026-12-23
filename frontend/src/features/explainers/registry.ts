import { activityMetricsExplainer } from '../activity-detail/activityMetricsExplainer';
import { loadFocusExplainer } from '../load-focus/loadFocusExplainer';
import { pmcExplainer } from '../pmc/pmcExplainer';
import { prProgressionExplainer } from '../pr-progression/prProgressionExplainer';
import { racePrognosisExplainer } from '../race-prognosis/racePrognosisExplainer';
import { thresholdsExplainer } from '../settings/thresholdGuide';
import type { Explainer } from './explainer';

/**
 * Every chart and metric explainer, in the order the Guide page lists them. Each feature keeps its
 * `Explainer` in its own folder (such as `features/pmc/pmcExplainer.tsx`); add one import and one line
 * here for each new one, so parallel features never edit the same copy.
 */
export const EXPLAINERS: readonly Explainer[] = [
  pmcExplainer,
  loadFocusExplainer,
  prProgressionExplainer,
  racePrognosisExplainer,
  activityMetricsExplainer,
  thresholdsExplainer,
];
