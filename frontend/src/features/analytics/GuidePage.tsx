import { Link } from '@tanstack/react-router';
import { type ReactNode, useId, useState } from 'react';
import type { Explainer, TermDefinition } from '../explainers/explainer';
import { PageQuestion } from './AnalyticsLayout';

interface GuidePageProps {
  readonly explainers: readonly Explainer[];
  readonly terms: readonly TermDefinition[];
}

/** The anchor of a Term on the Guide, kept apart from the Explainers' anchors, which are their bare ids. */
export const termAnchor = (id: string) => `term-${id}`;

const normalise = (text: string) => text.toLocaleLowerCase().trim();

/**
 * Whether an Explainer matches the filter: by its title, its subtitle, or any Term it introduces. The
 * L3 parts are free-form nodes, so they are not searched.
 */
function explainerMatches(
  explainer: Explainer,
  query: string,
  terms: ReadonlyMap<string, TermDefinition>,
): boolean {
  const texts = [
    explainer.title,
    explainer.subtitle,
    ...(explainer.terms ?? []).flatMap((id) => {
      const term = terms.get(id);
      return term ? [term.label, term.expansion ?? ''] : [];
    }),
  ];
  return texts.some((text) => normalise(text).includes(query));
}

function termMatches(term: TermDefinition, query: string): boolean {
  return [term.label, term.expansion ?? '', term.definition].some((text) =>
    normalise(text).includes(query),
  );
}

/**
 * Every chart's explanation and every Term on one page, for reading rather than glancing: each Explainer
 * with its parts open, then the Terms A–Z. Each section has an anchor (`#<id>`, `#term-<id>`) so a chart
 * can link straight to its entry. A filter narrows both lists by title, Term or definition.
 */
export function GuidePage({ explainers, terms }: GuidePageProps) {
  const [filter, setFilter] = useState('');
  const filterId = useId();
  const query = normalise(filter);
  const termsById = new Map(terms.map((term) => [term.id, term]));
  const shownExplainers = query
    ? explainers.filter((e) => explainerMatches(e, query, termsById))
    : explainers;
  const shownTerms = [...terms]
    .filter((term) => !query || termMatches(term, query))
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
  const nothingMatches = query !== '' && shownExplainers.length === 0 && shownTerms.length === 0;

  return (
    <div className="space-y-6">
      <PageQuestion page="/analytics/guide" />
      <div>
        <label htmlFor={filterId} className="block text-sm font-medium">
          Filter
        </label>
        <input
          id={filterId}
          type="search"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="For example Fitness, CTL or pace"
          className="mt-1 block w-full max-w-sm rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-sm"
        />
      </div>
      {nothingMatches && (
        <p role="status" className="text-sm text-slate-600 dark:text-slate-400">
          Nothing matches &ldquo;{filter.trim()}&rdquo;. Try a shorter word.
        </p>
      )}

      <section aria-labelledby="guide-charts-heading" className="space-y-4">
        <h2 id="guide-charts-heading" className="text-lg font-bold">
          Charts
        </h2>
        {explainers.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-400">
            No chart is explained here yet.
          </p>
        ) : (
          shownExplainers.map((explainer) => (
            <ExplainerEntry key={explainer.id} explainer={explainer} terms={termsById} />
          ))
        )}
      </section>

      <section aria-labelledby="guide-terms-heading" className="space-y-3">
        <h2 id="guide-terms-heading" className="text-lg font-bold">
          Terms A–Z
        </h2>
        {terms.length === 0 ? (
          <p className="text-sm text-slate-600 dark:text-slate-400">No term is defined here yet.</p>
        ) : (
          shownTerms.length > 0 && (
            <dl className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              {shownTerms.map((term) => (
                <div key={term.id} id={termAnchor(term.id)} className="scroll-mt-20 px-4 py-3">
                  <dt className="font-semibold">
                    {term.label}
                    {term.expansion && (
                      <span className="font-normal text-slate-600 dark:text-slate-400">
                        {' '}
                        ({term.expansion})
                      </span>
                    )}
                  </dt>
                  <dd className="mt-0.5 text-sm text-slate-700 dark:text-slate-300">
                    {term.definition}
                  </dd>
                </div>
              ))}
            </dl>
          )
        )}
      </section>
    </div>
  );
}

function ExplainerEntry({
  explainer,
  terms,
}: {
  explainer: Explainer;
  terms: ReadonlyMap<string, TermDefinition>;
}) {
  const headingId = `${explainer.id}-guide-heading`;
  const introduced = (explainer.terms ?? []).flatMap((id) => {
    const term = terms.get(id);
    return term ? [term] : [];
  });
  return (
    <article
      id={explainer.id}
      aria-labelledby={headingId}
      // Clears the sticky app header when an anchor scrolls here.
      className="scroll-mt-20 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm"
    >
      <h3 id={headingId} className="text-lg font-bold">
        {explainer.title}
      </h3>
      <p className="text-sm text-slate-600 dark:text-slate-400">{explainer.subtitle}</p>
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <Part title="What it shows">{explainer.whatItShows}</Part>
        <Part title="How to read it">{explainer.howToRead}</Part>
        <Part title="What to do with it">{explainer.whatToDo}</Part>
        {explainer.whatItNeeds && <Part title="What it needs">{explainer.whatItNeeds}</Part>}
      </div>
      {introduced.length > 0 && (
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">
          Terms:{' '}
          {introduced.map((term, index) => (
            <span key={term.id}>
              {index > 0 && ', '}
              <Link
                to="/analytics/guide"
                hash={termAnchor(term.id)}
                className="font-semibold text-blue-600 dark:text-blue-400 hover:underline"
              >
                {term.label}
              </Link>
            </span>
          ))}
        </p>
      )}
    </article>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h4 className="text-sm font-semibold text-slate-700 dark:text-slate-200">{title}</h4>
      <div className="mt-1 text-sm text-slate-700 dark:text-slate-300">{children}</div>
    </div>
  );
}
