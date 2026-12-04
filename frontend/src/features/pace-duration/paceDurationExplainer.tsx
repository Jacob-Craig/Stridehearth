import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { Explainer } from '../explainers/explainer';
import { Term } from '../explainers/Term';
import type { PdcMode } from './paceDurationSeries';

const LINK = 'font-semibold text-blue-600 dark:text-blue-400 hover:underline';

function SettingsLink() {
  return (
    <Link to="/settings" className={LINK}>
      Settings
    </Link>
  );
}

function ImportLink({ children }: { children: ReactNode }) {
  return (
    <Link to="/activities/import" className={LINK}>
      {children}
    </Link>
  );
}

const SHARED = {
  id: 'pace-duration',
  title: 'Pace-Duration Curve',
} as const;

/**
 * The **Pace-Duration Curve** explainer in pace mode: the one the Guide lists. Copy follows GLOSSARY.md's
 * Pace-Duration Curve, Peak Effort, Critical Speed, D′ and Threshold Proposal.
 */
const pace: Explainer = {
  ...SHARED,
  subtitle: 'Your fastest average pace for every effort length, from 5 seconds to an hour.',
  whatItShows: (
    <p>
      Each point is your best average pace for that long in a single Run, on{' '}
      <Term id="gap">Grade-Adjusted Pace (GAP)</Term>, so hills don’t count against you. Blue is the
      last 90 days and grey is all time; click a point to open its Run. The dashed line is your{' '}
      <Term id="cs">Critical Speed (CS)</Term> model, CS + <Term id="d-prime" /> ÷ time, fitted to
      your 2–20 minute bests.
    </p>
  ),
  howToRead: (
    <ul>
      <li>Higher is faster. The curve falls because nobody holds a sprint for an hour.</li>
      <li>Grey above blue is speed you’ve had before but not recently.</li>
      <li>Critical Speed is the fastest pace you can hold without steadily tiring.</li>
      <li>D′ is how far you can run faster than CS before slowing: a few hundred metres.</li>
    </ul>
  ),
  whatToDo: (
    <p>
      Use CS to pace threshold sessions, such as 3 × 10 minutes a little slower than CS. When CS
      differs from your threshold pace by more than 3%, <SettingsLink /> suggests an update. A hard
      3–20 minute effort, such as a 5K race, a time trial or hard reps, keeps the model current.
    </p>
  ),
  whatItNeeds: (
    <p>
      <ImportLink>Runs</ImportLink> with speed data. For the model, your bests at 3 or more of 2, 3,
      5, 10 and 20 minutes in the last 90 days, fitting it closely (R² at least 0.9) with a D′ of at
      least 100 m.
    </p>
  ),
  terms: ['cs', 'd-prime', 'cp', 'w-prime', 'gap'],
};

/** The same explainer for the power curve, with Critical Power and W′ in place of Critical Speed and D′. */
const power: Explainer = {
  ...SHARED,
  subtitle:
    'Your highest average running power for every effort length, from 5 seconds to an hour.',
  whatItShows: (
    <p>
      Each point is your best average power, in watts, for that long in a single Run. Blue is the
      last 90 days and grey is all time; click a point to open its Run. The dashed line is your{' '}
      <Term id="cp">Critical Power (CP)</Term> model, CP + <Term id="w-prime" /> ÷ time, fitted to
      your 2–20 minute bests.
    </p>
  ),
  howToRead: (
    <ul>
      <li>Higher is more power. The curve falls because nobody holds a sprint for an hour.</li>
      <li>Grey above blue is power you’ve had before but not recently.</li>
      <li>Critical Power is the highest power you can hold without steadily tiring.</li>
      <li>W′ is how much work, in kilojoules, you can do above CP before easing off.</li>
    </ul>
  ),
  whatToDo: (
    <p>
      Use CP to pace threshold sessions, such as 3 × 10 minutes a little below CP. When CP differs
      from your critical power Threshold by more than 3%, <SettingsLink /> suggests an update. A
      hard 3–20 minute effort, such as a 5K race, a time trial or hard reps, keeps the model
      current.
    </p>
  ),
  whatItNeeds: (
    <p>
      <ImportLink>Runs</ImportLink> with power data. For the model, your bests at 3 or more of 2, 3,
      5, 10 and 20 minutes in the last 90 days, fitting it closely (R² at least 0.9) with a W′ of at
      least 5 kJ.
    </p>
  ),
  terms: ['cp', 'w-prime'],
};

/** The explainer for each mode of the chart; both share one id, so its open state follows a mode switch. */
export const PACE_DURATION_EXPLAINERS: Readonly<Record<PdcMode, Explainer>> = {
  pace,
  power,
};

/** The pace explainer, which the Guide lists. */
export const paceDurationExplainer = pace;
