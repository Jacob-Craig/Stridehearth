import type { ReactNode } from 'react';
import type { TermId } from './terms';

/**
 * Plain-language explanation of one chart or metric, in the layers of docs/ux/explainer-copy.md. Mirrors a
 * GLOSSARY.md term and never contradicts it.
 */
export interface Explainer {
  /** Kebab-case and stable: the Guide page's anchor (`/analytics/guide#<id>`) and the open-state key. */
  readonly id: string;
  /** The glossary term as UI copy says it, such as "Performance Management Chart". */
  readonly title: string;
  /** L1: one always-visible sentence of at most 20 words. */
  readonly subtitle: string;
  /** L3 parts, each 1–3 sentences or at most 4 bullets. */
  readonly whatItShows: ReactNode;
  readonly howToRead: ReactNode;
  readonly whatToDo: ReactNode;
  /** The data and Thresholds it needs, linking to where to fix each. */
  readonly whatItNeeds?: ReactNode;
  /** The Terms this explainer introduces, listed with it on the Guide page. */
  readonly terms?: readonly TermId[];
}

/** A one-sentence definition of an abbreviation or jargon term, shown by `Term`. */
export interface TermDefinition {
  readonly id: TermId;
  /** The term as the UI writes it, such as "CTL". */
  readonly label: string;
  /** What the abbreviation stands for, such as "Chronic Training Load". */
  readonly expansion?: string;
  /** At most 25 words, in the copy style of docs/ux/explainer-copy.md. */
  readonly definition: string;
}
