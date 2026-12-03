import { ChevronDown } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import type { Explainer } from './explainer';

const STORAGE_PREFIX = 'stridehearth.explainer-open.';

/** Whether this session opened [id]'s explanation; closed when storage is unavailable. */
function readOpen(id: string): boolean {
  try {
    return sessionStorage.getItem(STORAGE_PREFIX + id) === 'open';
  } catch {
    return false;
  }
}

function writeOpen(id: string, open: boolean): void {
  try {
    if (open) sessionStorage.setItem(STORAGE_PREFIX + id, 'open');
    else sessionStorage.removeItem(STORAGE_PREFIX + id);
  } catch {
    // Storage is a convenience: without it the explanation still opens, it is only not remembered.
  }
}

interface ChartExplainerProps {
  readonly explainer: Explainer;
  /** The id the enclosing panel's `aria-labelledby` names; the heading gets it. */
  readonly headingId: string;
  /** L2: one sentence the feature computes from the athlete's own data. */
  readonly insight?: ReactNode;
  /** Controls that sit on the heading row before the toggle, such as range buttons. */
  readonly actions?: ReactNode;
  /** Link to the explainer's entry on the Guide page (`/analytics/guide#<id>`). */
  readonly guideLink?: boolean;
}

/**
 * A panel's heading with its explainer: the subtitle (L1) always, the insight (L2) when given, and a
 * "How to read this" disclosure (L3) that is closed by default and stays open for the session once opened.
 * It is a disclosure, not a dialog, so the chart stays in view while the athlete reads.
 */
export function ChartExplainer({
  explainer,
  headingId,
  insight,
  actions,
  guideLink = false,
}: ChartExplainerProps) {
  const [open, setOpen] = useState(() => readOpen(explainer.id));
  const panelId = useId();
  const parts: ReadonlyArray<readonly [string, ReactNode]> = [
    ['What it shows', explainer.whatItShows],
    ['How to read it', explainer.howToRead],
    ['What to do with it', explainer.whatToDo],
    ...(explainer.whatItNeeds ? [['What it needs', explainer.whatItNeeds] as const] : []),
  ];

  const toggle = () => {
    setOpen(!open);
    writeOpen(explainer.id, !open);
  };

  return (
    <div className="mb-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h2 id={headingId} className="text-lg font-bold">
          {explainer.title}
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          {actions}
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={toggle}
            className="inline-flex items-center gap-1 rounded-md text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            How to read this
            <ChevronDown
              aria-hidden="true"
              className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`}
            />
          </button>
        </div>
      </div>
      <p className="text-sm text-slate-600 dark:text-slate-400">{explainer.subtitle}</p>
      {insight && (
        <p className="mt-1 text-sm font-semibold text-slate-800 dark:text-slate-200">{insight}</p>
      )}
      <div id={panelId} hidden={!open}>
        {open && (
          <div className="mt-3 rounded-md bg-slate-50 dark:bg-slate-800/60 p-4 text-sm text-slate-700 dark:text-slate-300">
            <div className="grid gap-4 md:grid-cols-2">
              {parts.map(([heading, body]) => (
                <div key={heading}>
                  <h3 className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    {heading}
                  </h3>
                  <div className="space-y-1 [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5">
                    {body}
                  </div>
                </div>
              ))}
            </div>
            {guideLink && (
              // A plain link until the Analytics routes exist; it can become a router Link then.
              <a
                href={`/analytics/guide#${explainer.id}`}
                className="mt-3 inline-block font-semibold text-blue-600 dark:text-blue-400 hover:underline"
              >
                See all metrics in the Guide →
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
