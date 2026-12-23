import { Link } from '@tanstack/react-router';
import type { Explainer } from '../explainers/explainer';
import { Term } from '../explainers/Term';
import { ACWR_CORRIDOR_LABEL, FORM_ZONES, formatZoneRange } from './formZones';

/** The five **Form Zones**, each with its range of Form and what it means, straight from `formZones.ts`. */
function FormZoneTable() {
  return (
    <table className="mt-2 w-full text-left text-xs">
      <caption className="mb-1 text-left font-semibold">Form Zones</caption>
      <thead>
        <tr className="text-slate-500 dark:text-slate-400">
          <th scope="col" className="pr-2 font-semibold">
            Zone
          </th>
          <th scope="col" className="pr-2 font-semibold">
            Form
          </th>
          <th scope="col" className="font-semibold">
            Meaning
          </th>
        </tr>
      </thead>
      <tbody>
        {FORM_ZONES.map((zone) => (
          <tr key={zone.id} className="align-top">
            <th scope="row" className="pr-2 font-semibold whitespace-nowrap">
              {zone.label}
            </th>
            <td className="pr-2 whitespace-nowrap tabular-nums">{formatZoneRange(zone)}</td>
            <td>{zone.meaning}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * The **Performance Management Chart** explainer. Copy follows GLOSSARY.md's Training Load, Fitness (CTL),
 * Fatigue (ATL), Form (TSB), Form Zone, ACWR, ACWR Corridor, Monotony and Strain, and the Training Load
 * Methods' Thresholds as `TrainingLoadCalculator` applies them.
 */
export const pmcExplainer: Explainer = {
  id: 'pmc',
  title: 'Performance Management Chart',
  subtitle: 'How fit, how tired and how ready you are, from the Training Load of every day.',
  whatItShows: (
    <ul>
      <li>
        Day’s load: each day’s <Term id="training-load" />. One hour at threshold scores 100.
      </li>
      <li>
        <Term id="ctl">Fitness (CTL)</Term>: your load averaged over about 6 weeks. What you’ve
        built.
      </li>
      <li>
        <Term id="atl">Fatigue (ATL)</Term>: your load averaged over about 1 week. What you’re
        carrying now.
      </li>
      <li>
        <Term id="tsb">Form (TSB)</Term>: yesterday’s Fitness minus yesterday’s Fatigue. How ready
        you are today.
      </li>
    </ul>
  ),
  howToRead: (
    <>
      <ul>
        <li>
          Fitness (blue) rising: getting fitter. Fatigue (orange) above it: tired, so Form goes
          below 0.
        </li>
        <li>
          <Term id="acwr" /> compares this week’s load with the 4 weeks before it.
        </li>
        <li>
          Inside the shaded {ACWR_CORRIDOR_LABEL} corridor, load is rising no faster than you’re
          used to.
        </li>
        <li>
          <Term id="monotony" /> above about 2: your days are too alike. <Term id="strain" /> is the
          week’s load × Monotony.
        </li>
      </ul>
      <FormZoneTable />
    </>
  ),
  whatToDo: (
    <ul>
      <li>In a training block, raise Fitness gradually and expect Form in Optimal.</li>
      <li>Before a race, ease off so Form reaches Fresh on race day.</li>
      <li>If ACWR jumps above the corridor or Form drops into High Risk, add easy days.</li>
      <li>Mix hard and easy days to keep Monotony down.</li>
    </ul>
  ),
  whatItNeeds: (
    <>
      <p>
        Activities need a Training Load, which needs your Thresholds in{' '}
        <Link
          to="/settings"
          className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
        >
          Settings
        </Link>
        :
      </p>
      <ul>
        <li>
          Heart rate: <Term id="max-hr" /> and <Term id="resting-hr" />, plus <Term id="lthr" /> if
          you know it.
        </li>
        <li>
          Runs: <Term id="threshold-pace">threshold pace</Term>. Power, for Runs, Walks and Hikes:{' '}
          <Term id="cp">critical power</Term>.
        </li>
        <li>Activities without a Training Load count as 0.</li>
        <li>ACWR needs 5 weeks of history; Monotony and Strain need a week.</li>
      </ul>
    </>
  ),
  terms: ['training-load', 'ctl', 'atl', 'tsb', 'acwr', 'monotony', 'strain'],
};
