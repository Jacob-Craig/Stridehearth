import { Link } from '@tanstack/react-router';
import type { Explainer } from '../explainers/explainer';
import { Term } from '../explainers/Term';

/**
 * The **Polarized Load Focus** explainer; copy follows GLOSSARY.md's Polarized Load Focus and Intensity
 * Distribution, and names zone 3 "high" as the glossary and the panel's rows do.
 */
export const loadFocusExplainer: Explainer = {
  id: 'load-focus',
  title: 'Polarized Load Focus',
  subtitle: 'How your running time splits between easy, threshold and high-intensity effort.',
  whatItShows: (
    <p>
      Your Run time in three <Term id="seiler-zone">Seiler zones</Term> over the last 7 and 28 days.
      Zone 1 (easy) is below your first threshold, zone 2 (threshold) is between the two, and zone 3
      (high) is above the second. The targets are 75–85%, 0–5% and 15–20%.
    </p>
  ),
  howToRead: (
    <ul>
      <li>The coloured bar ends at your share; the green band is the target.</li>
      <li>A green share is on target; “too high” or “too low” says it is off.</li>
      <li>
        The label (Polarized, Pyramidal or Threshold-heavy) compares the zones with each other.
      </li>
      <li>It ignores the targets, so nothing but easy running is labelled Pyramidal.</li>
    </ul>
  ),
  whatToDo: (
    <p>
      Most improvement comes from lots of truly easy running plus a little high-intensity work. The
      common mistake is easy runs drifting into zone 2, so slow them down.
    </p>
  ),
  // Plain text, not Terms: the empty state above already marks LTHR and threshold pace as Terms.
  whatItNeeds: (
    <p>
      Heart rate with your lactate threshold heart rate (LTHR) set, or pace with your threshold pace
      set, in{' '}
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
