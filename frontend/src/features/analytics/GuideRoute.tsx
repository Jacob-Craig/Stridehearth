import { EXPLAINERS } from '../explainers/registry';
import { TERM_IDS, TERMS } from '../explainers/terms';
import { GuidePage } from './GuidePage';

/** The Terms in registry order; the Guide sorts them A–Z. */
const TERM_LIST = TERM_IDS.map((id) => TERMS[id]);

export function GuideRoute() {
  return <GuidePage explainers={EXPLAINERS} terms={TERM_LIST} />;
}
