import type { ReactNode } from 'react';
import { Hint } from './Hint';
import { TERM_IDS, TERMS, type TermId } from './terms';

interface TermProps {
  readonly id: TermId;
  /** What the page shows, such as "Fitness (CTL)" or a value; the term's label without it. */
  readonly children?: ReactNode;
  /** A sentence about this use of the term, shown after its definition. */
  readonly detail?: string;
}

/**
 * A jargon term or abbreviation (L4) with its one-sentence definition from the term registry, shown by a
 * `Hint`: a popover on hover, focus and tap that screen readers hear as the button's description.
 */
export function Term({ id, children, detail }: TermProps) {
  const term = TERMS[id];
  return (
    <Hint title={term.label} titleNote={term.expansion} body={term.definition} detail={detail}>
      {children ?? term.label}
    </Hint>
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
