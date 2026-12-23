import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChartExplainer } from '../src/features/explainers/ChartExplainer';
import type { Explainer } from '../src/features/explainers/explainer';
import { EXPLAINERS } from '../src/features/explainers/registry';
import { Term, TermText } from '../src/features/explainers/Term';
import { TERM_IDS, TERMS } from '../src/features/explainers/terms';

const EXAMPLE: Explainer = {
  id: 'example-chart',
  title: 'Example Chart',
  subtitle: 'What the example chart shows, in one sentence.',
  whatItShows: 'The shows part.',
  howToRead: 'The read part.',
  whatToDo: 'The do part.',
  whatItNeeds: 'The needs part.',
};

const STORAGE_KEY = 'stridehearth.explainer-open.example-chart';

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
});

/** The explainer inside a router's context, so its Guide link resolves while it renders synchronously. */
function renderExplainer(props: Partial<Parameters<typeof ChartExplainer>[0]> = {}) {
  const router = createRouter({
    routeTree: createRootRoute(),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  return render(
    <RouterContextProvider router={router}>
      <section aria-labelledby="example-heading">
        <ChartExplainer explainer={EXAMPLE} headingId="example-heading" {...props} />
      </section>
    </RouterContextProvider>,
  );
}

describe('ChartExplainer', () => {
  it('shows the heading and subtitle, with the explanation closed', () => {
    renderExplainer();

    expect(screen.getByRole('heading', { level: 2, name: 'Example Chart' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Example Chart' })).toBeInTheDocument();
    expect(screen.getByText(EXAMPLE.subtitle)).toBeInTheDocument();
    const toggle = screen.getByRole('button', { name: 'How to read this' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('The shows part.')).not.toBeInTheDocument();
  });

  it('opens the four headed parts beneath the toggle, and closes them again', async () => {
    const user = userEvent.setup();
    renderExplainer();
    const toggle = screen.getByRole('button', { name: 'How to read this' });

    await user.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const panel = document.getElementById(toggle.getAttribute('aria-controls')!);
    expect(panel).not.toBeNull();
    expect(panel).toHaveTextContent('The shows part.');
    for (const heading of [
      'What it shows',
      'How to read it',
      'What to do with it',
      'What it needs',
    ]) {
      expect(screen.getByRole('heading', { level: 3, name: heading })).toBeInTheDocument();
    }

    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('The shows part.')).not.toBeInTheDocument();
  });

  it('leaves out "What it needs" when the explainer has none', async () => {
    const user = userEvent.setup();
    renderExplainer({ explainer: { ...EXAMPLE, whatItNeeds: undefined } });

    await user.click(screen.getByRole('button', { name: 'How to read this' }));

    expect(screen.queryByRole('heading', { name: 'What it needs' })).not.toBeInTheDocument();
  });

  it('toggles from the keyboard', async () => {
    const user = userEvent.setup();
    renderExplainer();

    await user.tab();
    const toggle = screen.getByRole('button', { name: 'How to read this' });
    expect(toggle).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await user.keyboard(' ');
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows the insight between the subtitle and the explanation', () => {
    renderExplainer({ insight: 'Your number is normal.' });

    expect(screen.getByText('Your number is normal.')).toBeInTheDocument();
  });

  it('keeps any panel actions on the heading row', () => {
    renderExplainer({ actions: <button type="button">90 days</button> });

    expect(screen.getByRole('button', { name: '90 days' })).toBeInTheDocument();
  });

  it('links to the Guide only when asked to', async () => {
    const user = userEvent.setup();
    const { unmount } = renderExplainer();
    await user.click(screen.getByRole('button', { name: 'How to read this' }));
    expect(screen.queryByRole('link', { name: /Guide/ })).not.toBeInTheDocument();
    unmount();

    renderExplainer({ guideLink: true });
    expect(screen.getByRole('link', { name: 'See all metrics in the Guide →' })).toHaveAttribute(
      'href',
      '/analytics/guide#example-chart',
    );
  });

  it('remembers an opened explanation for the session', async () => {
    const user = userEvent.setup();
    const { unmount } = renderExplainer();
    await user.click(screen.getByRole('button', { name: 'How to read this' }));
    unmount();

    renderExplainer();

    expect(screen.getByRole('button', { name: 'How to read this' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(sessionStorage.getItem(STORAGE_KEY)).toBe('open');
  });

  it('forgets a closed explanation', async () => {
    sessionStorage.setItem(STORAGE_KEY, 'open');
    const user = userEvent.setup();
    renderExplainer();

    await user.click(screen.getByRole('button', { name: 'How to read this' }));

    expect(sessionStorage.getItem(STORAGE_KEY)).toBeNull();
  });

  it('still works when session storage throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    const user = userEvent.setup();
    renderExplainer();
    const toggle = screen.getByRole('button', { name: 'How to read this' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    await user.click(toggle);

    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });
});

describe('Term', () => {
  const ctl = TERMS.ctl;

  it('is announced with its definition without being opened', () => {
    render(<Term id="ctl">Fitness (CTL)</Term>);

    const trigger = screen.getByRole('button', { name: 'Fitness (CTL)' });
    expect(trigger).toHaveAccessibleDescription(`CTL, ${ctl.expansion}: ${ctl.definition}`);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('shows its label when it has no children', () => {
    render(<Term id="lthr" />);

    expect(screen.getByRole('button', { name: 'LTHR' })).toBeInTheDocument();
  });

  it('opens on focus and closes on Escape', async () => {
    const user = userEvent.setup();
    render(<Term id="ctl">Fitness (CTL)</Term>);

    await user.tab();

    const tooltip = await screen.findByRole('tooltip');
    expect(tooltip).toHaveTextContent(`CTL — ${ctl.expansion}`);
    expect(tooltip).toHaveTextContent(ctl.definition);
    expect(screen.getByRole('button', { name: 'Fitness (CTL)' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('closes when focus leaves it', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Term id="ctl">Fitness (CTL)</Term>
        <button type="button">Next</button>
      </>,
    );

    await user.tab();
    expect(await screen.findByRole('tooltip')).toBeInTheDocument();
    await user.tab();

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('opens on hover and closes when the pointer leaves', async () => {
    const user = userEvent.setup();
    render(<Term id="atl">Fatigue (ATL)</Term>);
    const trigger = screen.getByRole('button', { name: 'Fatigue (ATL)' });

    await user.hover(trigger);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(TERMS.atl.definition);

    await user.unhover(trigger);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('opens on a tap and closes on a tap outside', async () => {
    render(
      <>
        <Term id="tsb">Form (TSB)</Term>
        <p>Elsewhere</p>
      </>,
    );
    const trigger = screen.getByRole('button', { name: 'Form (TSB)' });

    fireEvent.pointerDown(trigger, { pointerType: 'touch' });
    fireEvent.click(trigger);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(TERMS.tsb.definition);

    await act(async () => {
      fireEvent.pointerDown(screen.getByText('Elsewhere'), { pointerType: 'touch' });
      fireEvent.pointerUp(screen.getByText('Elsewhere'), { pointerType: 'touch' });
      fireEvent.click(screen.getByText('Elsewhere'));
    });
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('adds a detail after the definition', async () => {
    const user = userEvent.setup();
    render(
      <Term id="vo2max" detail="Before the Correction Factor: 50.3 ml/kg/min.">
        52.1
      </Term>,
    );

    await user.tab();

    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Before the Correction Factor: 50.3 ml/kg/min.',
    );
    expect(screen.getByRole('button', { name: '52.1' })).toHaveAccessibleDescription(
      `VO2max, ${TERMS.vo2max.expansion}: ${TERMS.vo2max.definition} Before the Correction Factor: 50.3 ml/kg/min.`,
    );
  });
});

describe('TermText', () => {
  it('makes the first use of each known term a Term and leaves the rest as text', () => {
    render(
      <p>
        <TermText text="Fitness (CTL) 2.9 · Fatigue (ATL) 0.0 · CTL again · ACWR — · CSV" />
      </p>,
    );

    expect(screen.getByRole('button', { name: 'CTL' })).toHaveAccessibleDescription(
      new RegExp(TERMS.ctl.definition.slice(0, 20)),
    );
    expect(screen.getByRole('button', { name: 'ATL' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'ACWR' })).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(3);
    expect(screen.getByRole('paragraph')).toHaveTextContent(
      'Fitness (CTL) 2.9 · Fatigue (ATL) 0.0 · CTL again · ACWR — · CSV',
    );
  });

  it('matches terms that end in a prime', () => {
    render(<TermText text="CS 06:03 /km · D′ 166 m" />);

    expect(screen.getByRole('button', { name: 'CS' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'D′' })).toBeInTheDocument();
  });

  it('prefers the longest term', () => {
    render(<TermText text="Effective VO2max 52.0" />);

    expect(screen.getByRole('button', { name: 'Effective VO2max' })).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
});

describe('term registry', () => {
  it.each(TERM_IDS)('%s is a sentence of at most 25 words, keyed by its own id', (id) => {
    const term = TERMS[id];
    expect(term.id).toBe(id);
    expect(term.definition.split(/\s+/).length).toBeLessThanOrEqual(25);
    expect(term.definition).toMatch(/\.$/);
  });

  it('defines every abbreviation the UI uses', () => {
    const labels = TERM_IDS.map((id) => TERMS[id].label);
    expect(labels).toEqual(
      expect.arrayContaining([
        'CTL',
        'ATL',
        'TSB',
        'ACWR',
        'Monotony',
        'Strain',
        'Training Load',
        'CS',
        'D′',
        'CP',
        'W′',
        'LTHR',
        'Max HR',
        'Resting HR',
        'Threshold pace',
        'NGP',
        'GAP',
        'EF',
        'Aerobic Decoupling',
        'VDOT',
        'VO2max',
        'Effective VO2max',
        'Marathon Shape',
        'Seiler zone',
        'Intensity Distribution',
        'Stamina',
      ]),
    );
  });

  it('starts the Guide list with stable, unique kebab-case ids', () => {
    const ids = EXPLAINERS.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });
});
