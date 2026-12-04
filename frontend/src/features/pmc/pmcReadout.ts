import type { PmcDayDto } from '../../api/generated/types.gen';
import { formatDate, MISSING } from '../../lib/format';
import type { TermId } from '../explainers/terms';
import { formZoneOf } from './formZones';
import { acwrWithheldReason, monotonyWithheldReason } from './pmcWithheld';

/** One labelled value of the readout. */
export interface PmcReadoutItem {
  /** The value's name as the readout writes it, such as "Fitness (CTL)". */
  readonly label: string;
  /** The Term that defines the label. */
  readonly term: TermId;
  /** The value, or a dash when it is withheld. */
  readonly value: string;
  /** Why the value is withheld; absent when it is shown. */
  readonly withheld?: string;
}

export interface PmcReadout {
  readonly date: string;
  readonly items: readonly PmcReadoutItem[];
}

const oneDecimal = (value: number) => value.toFixed(1);
const twoDecimals = (value: number) => value.toFixed(2);
const whole = (value: number) => Math.round(value).toFixed(0);

function optional(
  label: string,
  term: TermId,
  value: number | null,
  format: (value: number) => string,
  reason: string | null,
): PmcReadoutItem {
  return value == null
    ? { label, term, value: MISSING, ...(reason ? { withheld: reason } : {}) }
    : { label, term, value: format(value) };
}

/**
 * Every value of one day of the **Performance Management Chart**, as read out under the cursor: loads and
 * Form to one decimal, ACWR and Monotony to two, Strain whole, and a withheld value as a dash with the
 * reason it is withheld. Form carries its **Form Zone** by name, so the zone never depends on colour alone.
 * `firstDay` is the athlete's first scored day, which the reasons count from.
 */
export function pmcReadout(day: PmcDayDto, firstDay: string): PmcReadout {
  const monotonyReason = monotonyWithheldReason(day, firstDay);
  return {
    date: formatDate(day.date),
    items: [
      { label: 'Day’s load', term: 'training-load', value: oneDecimal(day.trainingLoad) },
      { label: 'Fitness (CTL)', term: 'ctl', value: oneDecimal(day.ctl) },
      { label: 'Fatigue (ATL)', term: 'atl', value: oneDecimal(day.atl) },
      {
        label: 'Form (TSB)',
        term: 'tsb',
        value: `${oneDecimal(day.tsb)} ${formZoneOf(day.tsb).label}`,
      },
      optional('ACWR', 'acwr', day.acwr, twoDecimals, acwrWithheldReason(day, firstDay)),
      optional('Monotony', 'monotony', day.monotony, twoDecimals, monotonyReason),
      optional('Strain', 'strain', day.strain, whole, monotonyReason),
    ],
  };
}
