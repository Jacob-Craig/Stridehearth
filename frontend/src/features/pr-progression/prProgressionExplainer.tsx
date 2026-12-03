import { Link } from '@tanstack/react-router';
import type { Explainer } from '../explainers/explainer';

/**
 * The **Personal Record Progression** explainer; copy follows GLOSSARY.md's Personal Record, Personal
 * Record Progression and Benchmark Distance. The chart's time axis is not inverted: faster is lower.
 */
export const prProgressionExplainer: Explainer = {
  id: 'pr-progression',
  title: 'Personal Record Progression',
  subtitle: 'How each of your Personal Records has improved over time.',
  whatItShows: (
    <p>
      Each dot is a new Personal Record at the chosen distance, on the day you set it. It is your
      fastest stretch of that length inside any Run, not only races.
    </p>
  ),
  howToRead: (
    <ul>
      <li>Time runs up the side, so a step down is a faster record.</li>
      <li>A long flat line means the record has stood since that date.</li>
      <li>Choose another Benchmark Distance from the list to compare.</li>
    </ul>
  ),
  whatToDo: (
    <p>
      See which distances you have improved at recently and which are stale. To beat a stale record,
      race that distance or run a hard effort over it.
    </p>
  ),
  whatItNeeds: (
    <p>
      Runs with distance data that cover the distance, from 400 m to a half marathon.{' '}
      <Link
        to="/activities/import"
        className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
      >
        Import Runs
      </Link>
      .
    </p>
  ),
};
