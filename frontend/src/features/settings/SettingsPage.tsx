import {
  type FormEvent,
  type ReactNode,
  type Ref,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  browserTimeZone,
  useAcceptProposal,
  useDeleteThreshold,
  useDismissProposal,
  useRecordThreshold,
  useSetTimeZone,
} from '../../api/athlete';
import type {
  AthleteThresholdsResponseDto,
  HeartRateZoneDto,
  PaceZoneDto,
  ThresholdEntryDto,
  ThresholdKind,
  ThresholdProposalDto,
} from '../../api/generated/types.gen';
import { ErrorAlert } from '../../components/ErrorAlert';
import { formatDate } from '../../lib/format';
import { parseApiError } from '../../utils/error';
import { ChartExplainer } from '../explainers/ChartExplainer';
import { Term } from '../explainers/Term';
import { formatPace, parsePace } from './pace';
import { THRESHOLD_GUIDE, thresholdsExplainer, unsetText, ZONE_PURPOSES } from './thresholdGuide';

const KINDS: readonly ThresholdKind[] = [
  'LTHR',
  'MAX_HR',
  'RESTING_HR',
  'THRESHOLD_PACE',
  'CRITICAL_POWER',
];

const KIND_LABELS: Readonly<Record<ThresholdKind, string>> = {
  MAX_HR: THRESHOLD_GUIDE.MAX_HR.label,
  RESTING_HR: THRESHOLD_GUIDE.RESTING_HR.label,
  LTHR: THRESHOLD_GUIDE.LTHR.label,
  THRESHOLD_PACE: THRESHOLD_GUIDE.THRESHOLD_PACE.label,
  CRITICAL_POWER: THRESHOLD_GUIDE.CRITICAL_POWER.label,
};

/** What a suggestion's `source` code reads as; an unknown code is shown as sent. */
const SOURCE_LABELS: Readonly<Record<string, string>> = {
  CRITICAL_SPEED: 'Critical Speed',
};

const VALUE_LABELS: Readonly<Record<ThresholdKind, string>> = {
  MAX_HR: 'Value (bpm)',
  RESTING_HR: 'Value (bpm)',
  LTHR: 'Value (bpm)',
  THRESHOLD_PACE: 'Pace (min:sec per km)',
  CRITICAL_POWER: 'Value (W)',
};

const RECALCULATING =
  'Saved. Metrics that depend on your Thresholds are recalculated in the background.';

/** A Threshold value in its unit: whole bpm or watts, threshold pace as `m:ss /km`. */
function formatThreshold(kind: ThresholdKind, value: number): string {
  if (kind === 'THRESHOLD_PACE') return `${formatPace(value)} /km`;
  return `${Math.round(value)} ${kind === 'CRITICAL_POWER' ? 'W' : 'bpm'}`;
}

/** Today in the browser's calendar, as `YYYY-MM-DD`. */
function today(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Every IANA zone the browser knows, always including the athlete's own. */
function timeZoneOptions(current: string): string[] {
  const known =
    typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  return Array.from(new Set([current, 'UTC', ...known])).sort();
}

/** A heart-rate zone's range in whole bpm: each zone ends one beat below the next one's lower bound. */
function heartRateRange(zone: HeartRateZoneDto): string {
  if (zone.lowerBpm === null) return `Below ${zone.upperBpm} bpm`;
  if (zone.upperBpm === null) return `${zone.lowerBpm} bpm and above`;
  const upper = zone.zone === 5 ? zone.upperBpm : zone.upperBpm - 1;
  return `${zone.lowerBpm}–${upper} bpm`;
}

/** A pace zone's range, from its slower to its faster pace. */
function paceRange(zone: PaceZoneDto): string {
  if (zone.lowerSpeedMps === null) return `Slower than ${formatPace(zone.upperSpeedMps ?? 0)} /km`;
  if (zone.upperSpeedMps === null) return `Faster than ${formatPace(zone.lowerSpeedMps)} /km`;
  return `${formatPace(zone.lowerSpeedMps)}–${formatPace(zone.upperSpeedMps)} /km`;
}

const cardClass =
  'rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3';
const inputClass =
  'rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm';
const primaryButtonClass =
  'rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50';
const tableClass = 'w-full text-left text-sm';
const hintClass = 'text-sm text-slate-600 dark:text-slate-400';
const linkButtonClass =
  'font-semibold text-blue-600 dark:text-blue-400 hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600';
const theadClass = 'bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400';

interface SettingsPageProps {
  readonly userId: number | undefined;
  readonly timeZone: string | null;
  readonly thresholds: AthleteThresholdsResponseDto;
}

/** The athlete's settings: time zone, **Thresholds** with their history, **Zones** and suggested updates. */
export function SettingsPage({ userId, timeZone, thresholds }: SettingsPageProps) {
  const entryForm = useRef<EntryFormHandle>(null);
  const zonePurposesId = useId();
  return (
    <div className="space-y-6">
      <header className="border-b border-slate-200 dark:border-slate-800 pb-4">
        <h1 className="text-2xl font-bold tracking-tight">Settings</h1>
        <p className="mt-1 text-slate-600 dark:text-slate-400">
          Your Thresholds set your training Zones and the metrics derived from your Activities. Each
          entry applies from its date until the next one; the earliest also covers everything before
          it.
        </p>
      </header>

      {thresholds.proposals.length > 0 && (
        <SuggestedUpdates userId={userId} proposals={thresholds.proposals} />
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <CurrentThresholds userId={userId} thresholds={thresholds} formRef={entryForm} />
        <TimeZoneSetting userId={userId} timeZone={timeZone} />
      </div>

      <section aria-labelledby="zones-heading" className="space-y-3">
        <div>
          <h2 id="zones-heading" className="text-lg font-semibold">
            Zones
          </h2>
          {(thresholds.heartRateZones !== null || thresholds.paceZones !== null) && (
            // One caption for both tables, not a column, so the ranges keep their width on a phone.
            <p id={zonePurposesId} className={hintClass}>
              {ZONE_PURPOSES.map((purpose, i) => `Z${i + 1} ${purpose}`).join(' · ')}. Seiler zones
              group the five into easy (1), threshold (2) and hard (3); Polarized Load Focus uses
              them.
            </p>
          )}
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <HeartRateZones
            zones={thresholds.heartRateZones}
            purposesId={zonePurposesId}
            onAdd={() => entryForm.current?.start('LTHR')}
          />
          <PaceZones
            zones={thresholds.paceZones}
            purposesId={zonePurposesId}
            onAdd={() => entryForm.current?.start('THRESHOLD_PACE')}
          />
        </div>
      </section>

      <History userId={userId} entries={thresholds.entries} />
    </div>
  );
}

function SuggestedUpdates({
  userId,
  proposals,
}: {
  readonly userId: number | undefined;
  readonly proposals: readonly ThresholdProposalDto[];
}) {
  const accept = useAcceptProposal(userId);
  const dismiss = useDismissProposal(userId);
  const failure = accept.error ?? dismiss.error;
  return (
    <section
      aria-labelledby="suggested-updates-heading"
      className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 p-4 space-y-3"
    >
      <h2 id="suggested-updates-heading" className="font-semibold">
        Suggested updates
      </h2>
      <p className="text-sm text-slate-700 dark:text-slate-300">
        Suggested from your recent hard efforts, by your <Term id="cs">Critical Speed</Term> or{' '}
        <Term id="cp">Critical Power</Term>. Accept to use it from that date; dismiss and we won’t
        suggest a value within 3% of it again.
      </p>
      {failure && <ErrorAlert>{parseApiError(failure).generalError}</ErrorAlert>}
      <ul className="divide-y divide-blue-200 dark:divide-blue-900">
        {proposals.map((proposal) => (
          <li key={proposal.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
            <span className="text-sm">
              <span className="font-medium">{KIND_LABELS[proposal.kind]}</span>{' '}
              {formatThreshold(proposal.kind, proposal.value)} from{' '}
              {formatDate(proposal.effectiveDate)}
              <span className="text-slate-500 dark:text-slate-400">
                {' '}
                · {SOURCE_LABELS[proposal.source] ?? proposal.source}
              </span>
            </span>
            <span className="flex gap-2">
              <button
                type="button"
                onClick={() => accept.mutate(proposal.id)}
                disabled={accept.isPending}
                className={primaryButtonClass}
              >
                Accept
              </button>
              <button
                type="button"
                onClick={() => dismiss.mutate(proposal.id)}
                disabled={dismiss.isPending}
                className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                Dismiss
              </button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What a Zones empty state uses to start an entry in the Add-an-entry form. */
interface EntryFormHandle {
  /** Selects a Threshold, clears what was typed for another one and focuses the value. */
  start(kind: ThresholdKind): void;
}

function CurrentThresholds({
  userId,
  thresholds,
  formRef,
}: {
  readonly userId: number | undefined;
  readonly thresholds: AthleteThresholdsResponseDto;
  readonly formRef: Ref<EntryFormHandle>;
}) {
  const { current } = thresholds;
  const values: ReadonlyArray<[ThresholdKind, number | null]> = [
    ['LTHR', current.lthr],
    ['MAX_HR', current.maxHr],
    ['RESTING_HR', current.restingHr],
    ['THRESHOLD_PACE', current.thresholdSpeedMps],
    ['CRITICAL_POWER', current.criticalPowerWatts],
  ];
  return (
    <section aria-labelledby="thresholds-heading" className={cardClass}>
      <ChartExplainer explainer={thresholdsExplainer} headingId="thresholds-heading" guideLink />
      {/* One row per Threshold, so an unset one's "unlocks" line has the card's width to wrap in. */}
      <dl className="grid grid-cols-[6.75rem_1fr] gap-x-3 gap-y-1.5 text-sm">
        {values.map(([kind, value]) => (
          <div key={kind} className="contents">
            <dt className="text-slate-500 dark:text-slate-400">
              <Term id={THRESHOLD_GUIDE[kind].termId}>{KIND_LABELS[kind]}</Term>
            </dt>
            <dd className="font-medium tabular-nums">
              {value === null ? (
                <>
                  —{' '}
                  <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                    {unsetText(kind)}
                  </span>
                </>
              ) : (
                formatThreshold(kind, value)
              )}
            </dd>
          </div>
        ))}
      </dl>
      <AddEntryForm userId={userId} ref={formRef} />
    </section>
  );
}

/** The Server's valid range for a threshold pace, as speeds in m/s (16:40 to 2:05 per km). */
const THRESHOLD_SPEED_RANGE = { min: 1.0, max: 8.0 };

function AddEntryForm({
  userId,
  ref,
}: {
  readonly userId: number | undefined;
  readonly ref: Ref<EntryFormHandle>;
}) {
  const record = useRecordThreshold(userId);
  const dateHintId = useId();
  const valueHintId = useId();
  const valueRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState<ThresholdKind>('LTHR');
  const [effectiveDate, setEffectiveDate] = useState(today);
  const [value, setValue] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // A value or an error belongs to the Threshold it was typed for, so neither outlives a new choice.
  const selectKind = (next: ThresholdKind) => {
    setKind(next);
    setValue('');
    setLocalError(null);
    record.reset();
  };
  useImperativeHandle(ref, () => ({
    start: (next) => {
      selectKind(next);
      valueRef.current?.focus();
    },
  }));

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setSaved(false);
    const parsed = kind === 'THRESHOLD_PACE' ? parsePace(value) : Number(value);
    if (parsed === null || value.trim() === '' || !Number.isFinite(parsed)) {
      setLocalError(
        kind === 'THRESHOLD_PACE' ? 'Enter the pace as min:sec, such as 4:30' : 'Enter a number',
      );
      return;
    }
    if (
      kind === 'THRESHOLD_PACE' &&
      (parsed < THRESHOLD_SPEED_RANGE.min || parsed > THRESHOLD_SPEED_RANGE.max)
    ) {
      // The Server's range is in m/s, a unit this form never shows: say it as paces.
      setLocalError(
        `Enter a pace between ${formatPace(THRESHOLD_SPEED_RANGE.max)} and ${formatPace(THRESHOLD_SPEED_RANGE.min)} per km`,
      );
      return;
    }
    setLocalError(null);
    record.mutate(
      { kind, effectiveDate, value: parsed },
      {
        onSuccess: () => {
          setValue('');
          setSaved(true);
        },
      },
    );
  };

  const apiErrors = record.error ? parseApiError(record.error) : null;
  const fieldError = (field: string) => apiErrors?.fieldErrors[field];
  const valueError = localError ?? fieldError('value') ?? fieldError('kind');
  const dateError = fieldError('effectiveDate');

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-3"
    >
      <h3 className="text-sm font-semibold">Add an entry</h3>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col gap-1 text-sm">
          <span>Threshold</span>
          <select
            value={kind}
            onChange={(e) => selectKind(e.target.value as ThresholdKind)}
            className={inputClass}
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span>Effective from</span>
          <input
            type="date"
            required
            value={effectiveDate}
            onChange={(e) => setEffectiveDate(e.target.value)}
            aria-describedby={dateHintId}
            className={inputClass}
          />
          {dateError && <span className="text-red-600 dark:text-red-400">{dateError}</span>}
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span>{VALUE_LABELS[kind]}</span>
          <input
            ref={valueRef}
            type="text"
            aria-describedby={valueHintId}
            inputMode={kind === 'THRESHOLD_PACE' ? 'text' : 'decimal'}
            placeholder={kind === 'THRESHOLD_PACE' ? '4:30' : undefined}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className={inputClass}
          />
          {valueError && <span className="text-red-600 dark:text-red-400">{valueError}</span>}
        </label>
        {/* Full width, so the hints read as sentences rather than narrow columns. */}
        <div className={`space-y-1 sm:col-span-3 ${hintClass}`}>
          <p id={dateHintId}>
            The date this became true. Analytics from this date on are recalculated.
          </p>
          <p id={valueHintId}>How to measure: {THRESHOLD_GUIDE[kind].howToMeasure}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={record.isPending} className={primaryButtonClass}>
          {record.isPending ? 'Saving…' : 'Add entry'}
        </button>
        {saved && (
          <output className="text-sm text-slate-600 dark:text-slate-400">{RECALCULATING}</output>
        )}
        {apiErrors && Object.keys(apiErrors.fieldErrors).length === 0 && (
          <ErrorAlert>{apiErrors.generalError}</ErrorAlert>
        )}
      </div>
    </form>
  );
}

function TimeZoneSetting({
  userId,
  timeZone,
}: {
  readonly userId: number | undefined;
  readonly timeZone: string | null;
}) {
  const setTimeZone = useSetTimeZone(userId);
  const current = timeZone ?? browserTimeZone() ?? 'UTC';
  const [selected, setSelected] = useState(current);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setTimeZone.mutate(selected);
  };

  return (
    <section aria-labelledby="time-zone-heading" className={cardClass}>
      <h2 id="time-zone-heading" className="text-lg font-semibold">
        Your time zone
      </h2>
      <p className="text-sm text-slate-600 dark:text-slate-400">
        Your calendar days, such as the day an Activity counts towards, are counted in this zone.
      </p>
      <form onSubmit={handleSubmit} className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          <span>Time zone</span>
          <select
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
            className={inputClass}
          >
            {timeZoneOptions(current).map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          disabled={setTimeZone.isPending || selected === timeZone}
          className={primaryButtonClass}
        >
          Save time zone
        </button>
      </form>
      {setTimeZone.isSuccess && (
        <output className="block text-sm text-slate-600 dark:text-slate-400">
          {RECALCULATING}
        </output>
      )}
      {setTimeZone.error && (
        <ErrorAlert>
          {parseApiError(setTimeZone.error).fieldErrors.timeZone ??
            parseApiError(setTimeZone.error).generalError}
        </ErrorAlert>
      )}
    </section>
  );
}

/**
 * Why a Zones table is empty and a button that starts an entry for the Threshold it needs, whose measuring
 * hint then shows under Value.
 */
function ZonesEmptyState({
  children,
  action,
  onAdd,
}: {
  readonly children: ReactNode;
  readonly action: string;
  readonly onAdd: () => void;
}) {
  return (
    <p className={hintClass}>
      {children}{' '}
      <button type="button" onClick={onAdd} className={linkButtonClass}>
        {action}
      </button>
    </p>
  );
}

function HeartRateZones({
  zones,
  purposesId,
  onAdd,
}: {
  readonly zones: readonly HeartRateZoneDto[] | null;
  readonly purposesId: string;
  readonly onAdd: () => void;
}) {
  return (
    <div className={cardClass}>
      <h3 className="font-semibold">Heart rate</h3>
      {zones === null ? (
        <ZonesEmptyState action="Add LTHR" onAdd={onAdd}>
          Heart-rate Zones need your <Term id="lthr" /> (lactate-threshold heart rate). How to
          measure: {THRESHOLD_GUIDE.LTHR.howToMeasure}
        </ZonesEmptyState>
      ) : (
        <ZoneTable
          caption="Heart-rate zones"
          purposesId={purposesId}
          rows={zones.map((zone) => ({
            zone: zone.zone,
            range: heartRateRange(zone),
            seilerZone: zone.seilerZone,
          }))}
        />
      )}
    </div>
  );
}

function PaceZones({
  zones,
  purposesId,
  onAdd,
}: {
  readonly zones: readonly PaceZoneDto[] | null;
  readonly purposesId: string;
  readonly onAdd: () => void;
}) {
  return (
    <div className={cardClass}>
      <h3 className="font-semibold">Pace</h3>
      {zones === null ? (
        <ZonesEmptyState action="Add threshold pace" onAdd={onAdd}>
          Pace Zones need your <Term id="threshold-pace">threshold pace</Term>.
        </ZonesEmptyState>
      ) : (
        <ZoneTable
          caption="Pace zones"
          purposesId={purposesId}
          rows={zones.map((zone) => ({
            zone: zone.zone,
            range: paceRange(zone),
            seilerZone: zone.seilerZone,
          }))}
        />
      )}
    </div>
  );
}

function ZoneTable({
  caption,
  purposesId,
  rows,
}: {
  readonly caption: string;
  /** The id of the caption that says what each Zone is for. */
  readonly purposesId: string;
  readonly rows: ReadonlyArray<{ zone: number; range: string; seilerZone: number }>;
}) {
  return (
    <table className={tableClass} aria-describedby={purposesId}>
      <caption className="sr-only">{caption}</caption>
      <thead className={theadClass}>
        <tr>
          <th scope="col" className="px-3 py-2 font-medium">
            Zone
          </th>
          <th scope="col" className="px-3 py-2 font-medium">
            Range
          </th>
          <th scope="col" className="px-3 py-2 font-medium">
            <Term id="seiler-zone" />
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
        {rows.map((row) => (
          <tr key={row.zone}>
            <th scope="row" className="px-3 py-2 font-medium">
              Z{row.zone}
            </th>
            <td className="px-3 py-2 tabular-nums">{row.range}</td>
            <td className="px-3 py-2 tabular-nums">{row.seilerZone}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function History({
  userId,
  entries,
}: {
  readonly userId: number | undefined;
  readonly entries: readonly ThresholdEntryDto[];
}) {
  const remove = useDeleteThreshold(userId);
  return (
    <section aria-labelledby="history-heading" className="space-y-3">
      <h2 id="history-heading" className="text-lg font-semibold">
        History
      </h2>
      {remove.error && <ErrorAlert>{parseApiError(remove.error).generalError}</ErrorAlert>}
      {entries.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center">
          <p className="font-medium">No entries yet.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <table className={tableClass}>
            <caption className="sr-only">Threshold history</caption>
            <thead className={theadClass}>
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">
                  Threshold
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  From
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Value
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {entries.map((entry) => (
                <tr key={entry.id}>
                  <td className="px-3 py-2">{KIND_LABELS[entry.kind]}</td>
                  <td className="px-3 py-2 tabular-nums">{formatDate(entry.effectiveDate)}</td>
                  <td className="px-3 py-2 tabular-nums">
                    {formatThreshold(entry.kind, entry.value)}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => remove.mutate(entry.id)}
                      disabled={remove.isPending}
                      aria-label={`Delete the ${KIND_LABELS[entry.kind]} entry from ${formatDate(entry.effectiveDate)}`}
                      className="rounded-md px-2 py-1 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 disabled:opacity-50"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
