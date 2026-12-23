import { Link } from '@tanstack/react-router';
import type { Explainer } from '../explainers/explainer';
import { Term } from '../explainers/Term';

const LINK_CLASS = 'font-semibold text-blue-600 dark:text-blue-400 hover:underline';

/**
 * The explainer of an Activity's derived summary metrics; copy follows GLOSSARY.md's Normalized Graded Pace,
 * Efficiency Factor, Aerobic Decoupling (5% and 30-minute rules), VO2max Estimate, Correction Factor, Training Load
 * and Training Load Method (RSS, then rTSS, then HRSS), and Stamina.
 */
export const activityMetricsExplainer: Explainer = {
  id: 'activity-metrics',
  title: 'About these metrics',
  subtitle: 'What this activity’s derived numbers mean, and which way is better for each.',
  whatItShows: (
    <ul>
      <li>
        <Term id="ngp" /> (Normalized Graded Pace): your pace adjusted for hills and surges. Lower
        is faster.
      </li>
      <li>
        <Term id="ef" /> (Efficiency Factor): speed per heartbeat. Rising over months means better
        aerobic fitness.
      </li>
      <li>
        <Term id="aerobic-decoupling" />: under 5% means heart rate stayed steady relative to pace.
      </li>
      <li>
        <Term id="vo2max" />: from pace and heart rate, adjusted by your{' '}
        <Term id="correction-factor" />. Higher is fitter.
      </li>
    </ul>
  ),
  howToRead: (
    <ul>
      <li>
        <Term id="training-load" />: one hour at threshold is about 100. Higher is harder, not
        better.
      </li>
      <li>
        Min <Term id="stamina" />: your lowest <Term id="d-prime" /> left. Lower means a harder
        push; 0% is empty.
      </li>
      <li>If one of these shows no value, its tile says why and what to do.</li>
    </ul>
  ),
  whatToDo: (
    <p>
      Compare EF and Aerobic Decoupling on similar steady Runs over months. Decoupling of 5% or more
      is drift, often from fatigue, heat or a pace too fast for your fitness: slow down or shorten
      the Run.
    </p>
  ),
  whatItNeeds: (
    <p>
      Heart rate for EF, Decoupling and VO2max, which also needs your <Term id="max-hr" /> and{' '}
      <Term id="resting-hr" /> in{' '}
      <Link to="/settings" className={LINK_CLASS}>
        Settings
      </Link>
      . Training Load tries power (<Term id="rss" />
      ), then pace (<Term id="rtss" />
      ), then heart rate (<Term id="hrss" />
      ). Decoupling needs 30 min of steady running; VO2max needs 20.
    </p>
  ),
  terms: [
    'ngp',
    'ef',
    'aerobic-decoupling',
    'vo2max',
    'correction-factor',
    'training-load',
    'rss',
    'rtss',
    'hrss',
    'stamina',
    'd-prime',
    'gap',
  ],
};
