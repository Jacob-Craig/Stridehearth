import { Link } from '@tanstack/react-router';
import type { Explainer } from '../explainers/explainer';
import { Term } from '../explainers/Term';

const LINK_CLASS = 'font-semibold text-blue-600 dark:text-blue-400 hover:underline';

/**
 * The **Race Prognosis** explainer; copy follows GLOSSARY.md's Race Prognosis, Effective VO2max, VO2max
 * Estimate, Correction Factor, Marathon Shape (Long-Run Score) and Course Derating.
 */
export const racePrognosisExplainer: Explainer = {
  id: 'race-prognosis',
  title: 'Race Prognosis',
  subtitle: 'The times you could run today if you raced rested, on a flat course, in cool weather.',
  whatItShows: (
    <ul>
      <li>
        Your <Term id="effective-vo2max" />: the 30-day average of your runs’{' '}
        <Term id="vo2max">VO2max Estimates</Term>, matched to your races.
      </li>
      <li>
        Jack Daniels’ <Term id="vdot" /> tables turn it into a time for each distance.
      </li>
      <li>
        Longer races add an endurance penalty while your <Term id="marathon-shape" /> is below 100%.
      </li>
      <li>The penalty is nothing for the 5K and up to +20% for the marathon.</li>
    </ul>
  ),
  howToRead: (
    <ul>
      <li>The chart shows each distance’s predicted pace per km. Higher is faster.</li>
      <li>Lines step when a qualifying run enters or leaves your last 30 days.</li>
      <li>Longer races also drift as your Marathon Shape rises or falls.</li>
      <li>A higher Effective VO2max is fitter: 50 predicts a 19:57 5K.</li>
    </ul>
  ),
  whatToDo: (
    <ul>
      <li>Race a 5K, 10K or Half Marathon: your best race of 365 days calibrates it.</li>
      <li>
        Keep your Max HR and Resting HR up to date in{' '}
        <Link to="/settings" className={LINK_CLASS}>
          Settings
        </Link>
        .
      </li>
      <li>Cut the marathon penalty: run more each week, with long runs over 13 km.</li>
      <li>Racing soon? Enter its temperature and climb under Race-day conditions.</li>
    </ul>
  ),
  whatItNeeds: (
    <ul>
      <li>
        Your <Term id="max-hr" /> and <Term id="resting-hr" />, set in{' '}
        <Link to="/settings" className={LINK_CLASS}>
          Settings
        </Link>
        .
      </li>
      <li>Runs of at least 20 minutes at a steady pace, with GPS and heart rate.</li>
      <li>Heart rate recorded for at least 80% of the run.</li>
      <li>Above an easy jog (50% of heart-rate reserve), at most 20 m climb per km.</li>
    </ul>
  ),
  terms: [
    'effective-vo2max',
    'vo2max',
    'vdot',
    'correction-factor',
    'marathon-shape',
    'course-derating',
    'max-hr',
    'resting-hr',
  ],
};
