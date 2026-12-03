import type { ReactNode } from 'react';
import type { TermId } from './terms';

// Stub of the content model from the explainer-foundation ticket (#139), copied verbatim so the Analytics
// Guide (#140) can be built in parallel. #139's version replaces this file when it merges.

/** Plain-language explanation of one chart or metric. Mirrors a GLOSSARY.md term; never contradicts it. */
export interface Explainer {
  readonly id: string; // kebab-case, stable: used for anchors (/analytics/guide#pmc) and tests
  readonly title: string; // the glossary term as UI copy says it, e.g. "Performance Management Chart"
  readonly subtitle: string; // L1: one sentence, ≤ 20 words, always visible
  readonly whatItShows: ReactNode; // L3 parts: 1–3 sentences or bullets each
  readonly howToRead: ReactNode;
  readonly whatToDo: ReactNode;
  readonly whatItNeeds?: ReactNode; // data/Threshold prerequisites, with links to the fix
  readonly terms?: readonly TermId[]; // Terms this explainer introduces, listed on the Guide page
}

/** One-sentence definitions for abbreviations/jargon, keyed by id. */
export interface TermDefinition {
  readonly id: TermId;
  readonly label: string;
  readonly expansion?: string;
  readonly definition: string;
}
