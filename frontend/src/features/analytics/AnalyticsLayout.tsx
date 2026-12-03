import { Link, Outlet } from '@tanstack/react-router';

/** The Analytics pages, each answering one question about the athlete's training. */
export const ANALYTICS_PAGES = [
  {
    to: '/analytics/training-load',
    label: 'Training Load',
    question: 'How much you train, how well you are coping with it, and how hard it is.',
  },
  {
    to: '/analytics/performance',
    label: 'Performance',
    question: 'How fast you can run for any time, and how your records have improved.',
  },
  {
    to: '/analytics/racing',
    label: 'Racing',
    question: 'What your fitness predicts for race day, and how to plan one.',
  },
  {
    to: '/analytics/guide',
    label: 'Guide',
    question: 'What every chart and term means, all on one page.',
  },
] as const;

export type AnalyticsPagePath = (typeof ANALYTICS_PAGES)[number]['to'];

const TAB_CLASS =
  'whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors hover:text-slate-900 dark:hover:text-slate-100';

/**
 * The Analytics section's frame: a heading, a one-line intro and a sub-nav of its pages. The sub-nav is a
 * list of page links marked with `aria-current`, not a tablist, because each is a page with its own URL. On a
 * phone it scrolls sideways inside its own strip, never the page.
 */
export function AnalyticsLayout() {
  return (
    <div className="space-y-6">
      <header className="space-y-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Analytics</h1>
          <p className="mt-1 text-slate-600 dark:text-slate-400">
            Your charts, grouped by the question they answer. Each explains how to read it.
          </p>
        </div>
        <nav aria-label="Analytics" className="-mb-px overflow-x-auto">
          <ul className="flex gap-1">
            {ANALYTICS_PAGES.map((page) => (
              <li key={page.to}>
                <Link
                  to={page.to}
                  className={TAB_CLASS}
                  activeProps={{
                    className:
                      'border-blue-600 text-blue-700 dark:border-blue-400 dark:text-blue-300',
                  }}
                  inactiveProps={{
                    className: 'border-transparent text-slate-600 dark:text-slate-400',
                  }}
                >
                  {page.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <Outlet />
    </div>
  );
}

/** The one-line question an Analytics page answers, under the sub-nav. */
export function PageQuestion({ page }: { page: AnalyticsPagePath }) {
  const question = ANALYTICS_PAGES.find((p) => p.to === page)?.question;
  return <p className="text-sm text-slate-600 dark:text-slate-400">{question}</p>;
}
