import { gapCategory, METRICS, transitionCells } from './presentation.js';

const metrics = Object.keys(METRICS);

// The introductory group is exactly the blue-to-orange band, including
// scoring eligibility. A brush in the analysis view can replace it.
export function defaultTrace(nodes) {
  const metric = 'betweenness', comparisonMetric = 'eigenvector', threshold = 1;
  const ids = transitionCells(nodes, metric, comparisonMetric, threshold)[6].studentIds;
  return { metric, comparisonMetric, threshold, ids, classId: null };
}

export function traceCohort(nodes, preset, all = false) {
  const ids = new Set(preset.ids);
  const members = all ? nodes : nodes.filter(node => ids.has(node.id));
  const axes = [...new Set([preset.metric, preset.comparisonMetric, ...metrics])];
  const valid = members.filter(node => axes.every(key => Number.isFinite(node.gaps[key])));
  return {
    nodes: members, valid, axes, threshold: preset.threshold,
    classId: all ? null : preset.classId, communityId: all ? null : preset.communityId,
  };
}

// Groups are based on the sign of the raw gap. The reversal threshold affects
// the source selection, never the meaning of "equal" on a single axis.
export function groupByGap(nodes, metric) {
  const groups = { over: [], equal: [], under: [] };
  for (const node of nodes) {
    const category = gapCategory(node.gaps[metric]);
    groups[category]?.push(node);
  }
  return groups;
}
