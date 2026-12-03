import * as Popover from '@radix-ui/react-popover';
import { type ReactNode, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { TERM_IDS, TERMS, type TermId } from './terms';

interface TermProps {
  readonly id: TermId;
  /** What the page shows, such as "Fitness (CTL)" or a value; the term's label without it. */
  readonly children?: ReactNode;
  /** A sentence about this use of the term, shown after its definition. */
  readonly detail?: string;
}

/**
 * A jargon term or abbreviation (L4) with its one-sentence definition from the term registry. It is a
 * button with a dotted underline that opens a small popover on hover, focus and tap, and closes on Escape,
 * on blur and on a tap outside. Screen readers hear the definition as the button's description without
 * opening it.
 */
export function Term({ id, children, detail }: TermProps) {
  const term = TERMS[id];
  const [open, setOpen] = useState(false);
  const descriptionId = useId();
  const description = [
    `${term.label}${term.expansion ? `, ${term.expansion}` : ''}: ${term.definition}`,
    detail,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Anchor asChild>
        <button
          type="button"
          aria-expanded={open}
          aria-describedby={descriptionId}
          onPointerEnter={(event) => {
            if (event.pointerType === 'mouse') setOpen(true);
          }}
          onPointerLeave={(event) => {
            if (event.pointerType === 'mouse') setOpen(false);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          // A tap opens it; a tap outside, Escape or blur closes it. Toggling here would close it again
          // straight after the focus that the same tap caused.
          onClick={() => setOpen(true)}
          className="cursor-help underline decoration-dotted decoration-slate-400 underline-offset-4 focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 dark:decoration-slate-500"
        >
          {children ?? term.label}
        </button>
      </Popover.Anchor>
      {/* Out in the body, so the definition never joins the surrounding text (a readout's copy or
          textContent) while still describing the button. */}
      {createPortal(
        <span id={descriptionId} hidden>
          {description}
        </span>,
        document.body,
      )}
      <Popover.Portal>
        <Popover.Content
          role="tooltip"
          side="top"
          sideOffset={6}
          collisionPadding={16}
          // Focus stays on the term, so moving it into the popover cannot blur and close it.
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          className="z-50 max-w-xs rounded-md border border-slate-200 bg-white px-3 py-2 text-left text-sm font-normal normal-case tracking-normal text-slate-700 shadow-lg dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          <p className="font-semibold text-slate-900 dark:text-slate-100">
            {term.label}
            {term.expansion && <span className="font-normal"> — {term.expansion}</span>}
          </p>
          <p className="mt-1">{term.definition}</p>
          {detail && <p className="mt-1 tabular-nums">{detail}</p>}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Term labels, longest first so "Effective VO2max" wins over "VO2max". */
const LABELS = TERM_IDS.map((id) => [TERMS[id].label, id] as const).sort(
  ([a], [b]) => b.length - a.length,
);
const ESCAPED = LABELS.map(([label]) => label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
/** A label standing alone: not part of a longer word, so "CS" never matches inside "CSV". */
const LABEL_PATTERN = new RegExp(
  `(?<![\\p{L}\\p{N}])(${ESCAPED.join('|')})(?![\\p{L}\\p{N}])`,
  'gu',
);
const ID_BY_LABEL = new Map<string, TermId>(LABELS);

/**
 * A plain-text string, such as a chart readout or legend, with the first use of each known term label
 * made a `Term`. Use it where a pure formatter builds the copy as a string (so the formatter stays easy
 * to test); where a component writes its own JSX, use `Term` directly instead.
 */
export function TermText({ text }: { readonly text: string }) {
  const nodes: ReactNode[] = [];
  const seen = new Set<TermId>();
  let last = 0;
  for (const match of text.matchAll(LABEL_PATTERN)) {
    const [label] = match;
    const id = ID_BY_LABEL.get(label)!;
    if (seen.has(id)) continue;
    seen.add(id);
    nodes.push(text.slice(last, match.index));
    nodes.push(
      <Term key={match.index} id={id}>
        {label}
      </Term>,
    );
    last = match.index + label.length;
  }
  nodes.push(text.slice(last));
  return <>{nodes}</>;
}
