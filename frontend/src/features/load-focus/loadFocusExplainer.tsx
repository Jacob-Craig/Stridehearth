import { Link } from '@tanstack/react-router';
import type { Explainer } from '../explainers/explainer';
import { Term } from '../explainers/Term';

/** The **Polarized Load Focus** explainer; copy follows GLOSSARY.md's Polarized Load Focus and Intensity Distribution. */
export const loadFocusExplainer: Explainer = {
  id: 'load-focus',
  title: 'Polarized Load Focus',
  subtitle:
    'How your running time splits into easy, threshold and hard effort, against the target.',
  whatItShows: (
    <p>
      The share of your running time in each of three <Term id="seiler-zone">Seiler zones</Term>{' '}
      over the last 7 and 28 days: zone 1 easy, zone 2 threshold, zone 3 hard.
    </p>
  ),
  howToRead: (
    <ul>
      <li>The marker is your share; the green band is the target.</li>
      <li>Targets: 75–85% easy, at most 5% threshold, 15–20% hard.</li>
      <li>A green percentage is on target; an amber one is off it.</li>
      <li>The pill names your mix. Polarized, more zone 3 than zone 2, is the aim.</li>
    </ul>
  ),
  whatToDo: (
    <p>
      Too much zone 2? Run your easy days slower and keep hard days hard. Too little zone 3? Add one
      short interval session a week.
    </p>
  ),
  whatItNeeds: (
    <p>
      Runs with heart rate or GPS pace, and your <Term id="lthr" /> or{' '}
      <Term id="threshold-pace">threshold pace</Term> in{' '}
      <Link
        to="/settings"
        className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
      >
        Settings
      </Link>
      . A window gets its label after an hour of zoned running.
    </p>
  ),
  terms: ['seiler-zone', 'intensity-distribution', 'lthr', 'threshold-pace'],
};
