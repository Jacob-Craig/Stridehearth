import { EXPLAINERS } from '../explainers/registry';
import { TERMS } from '../explainers/terms';
import { GuidePage } from './GuidePage';

export function GuideRoute() {
  return <GuidePage explainers={EXPLAINERS} terms={TERMS} />;
}
