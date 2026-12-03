# 0018. Charts Live in Analytics; the Dashboard Shows Headlines

Status: accepted. Issue #140, epic #138.

The Dashboard stacked every analysis as a full-width card: the Personal Record cards, then Personal Record Progression, the Performance Management Chart, Polarized Load Focus, the Pace-Duration Curve, Race Prognosis and a placeholder. Each new analysis made the page longer, and the explainers of epic #138 (a subtitle, an insight and an opening "How to read this" under each chart) need room that a page of stacked charts cannot give. The landing page should answer "how am I doing today?" at a glance; the charts need a place built for reading and exploring them.

We split the two:

- **Analytics** (`/analytics`, in the main nav after the Dashboard) holds every full chart, on pages grouped by the question they answer: **Training Load** (Performance Management Chart, Polarized Load Focus), **Performance** (Pace-Duration Curve, Personal Record Progression) and **Racing** (Race Prognosis, with a pointer to Race Split Plans, which open from an Activity). A fourth page, the **Guide**, lists every chart's Explainer and every Term on one filterable page, built from the same registry the charts use, so nothing is written twice. `/analytics` redirects to Training Load.
- The **Dashboard** keeps its Personal Records and gets **at most one headline tile per chart**: today's figure, the chart's one-line subtitle and a "View chart" link to the chart's heading on its Analytics page. A tile without a figure says why and links to the fix.
- **New charts go into Analytics, never onto the Dashboard.** A new chart may add a headline tile when one figure from it is worth seeing daily.

Decisions made building #140:

- Each Analytics page's loader prefetches only its own queries, and never fails the route on them: each panel shows its own loading and error state, as on the old Dashboard. The Dashboard prefetches only what its tiles read.
- Tiles add **no endpoint and no backend change**. They read the responses the charts already use (the PMC's latest day, the 28-day Load Focus window, today's Race Prognosis, the Critical Speed fit), under the same query keys, so opening a chart from a tile reuses the cached data.
- The Analytics sub-nav is a list of page links marked with `aria-current`, not an ARIA tablist, because each page has its own URL and history entry.

## Considered Options

- **Keep the charts on the Dashboard, collapsed by default**: Rejected. The page still grows with every chart, a collapsed chart hides its figure, and explainers inside collapsed cards nest one disclosure inside another.
- **One Analytics page with every chart**: Rejected. It moves the long scroll instead of removing it; grouping by question keeps each page to two charts and tells a new athlete where to look.
- **A tile endpoint returning every headline in one response**: Rejected for now. The four responses are already fetched for the charts and are cached; a separate endpoint would duplicate the derivations on the Server and could disagree with the charts.

## Consequences

- The Dashboard's height no longer grows with the number of charts, only (by one compact tile at most) with the number of headline figures.
- An athlete who used to scroll the Dashboard for a chart now opens Analytics; the Dashboard says so under its tiles, and each tile links to its chart.
- Personal Record Progression has no tile: the Personal Record cards are its headline, and a link under them opens it.
