import type { TermDefinition } from './explainer';

// Stub of the term registry from the explainer-foundation ticket (#139), which ships every definition and
// replaces this file when it merges.

export type TermId = string;

/** Every Term the UI explains; the Guide lists them A–Z. */
export const TERMS: readonly TermDefinition[] = [];
