import { gapCategory, METRICS } from './presentation.js';

function hasScore(node, metric) {
  return Number.isFinite(node.perceivedDecile) && Number.isFinite(node.actualDeciles[metric]) &&
    Number.isFinite(node.gaps[metric]);
}

export function summarizeGaps(nodes, metric) {
  const valid = nodes.filter(n => hasScore(n, metric));
  const mean = value => valid.length ? valid.reduce((s, n) => s + value(n), 0) / valid.length : null;
  const over = valid.filter(n => n.gaps[metric] > 0).length;
  const under = valid.filter(n => n.gaps[metric] < 0).length;
  return {
    valid, over, under, equal: valid.length - over - under,
    self: mean(n => n.perceivedDecile), actual: mean(n => n.actualDeciles[metric]),
    signed: mean(n => n.gaps[metric]), absolute: mean(n => Math.abs(n.gaps[metric])),
  };
}

// Keep empty bins. A tied score can leave several actual ranks empty.
export function gapBins(valid, metric, byRank) {
  const bins = Array.from({ length: byRank ? 10 : 19 }, (_, i) => ({
    value: i + (byRank ? 1 : -9), members: [],
  }));
  for (const node of valid) {
    const index = byRank ? node.actualDeciles[metric] - 1 : node.gaps[metric] + 9;
    bins[index].members.push(node);
  }
  if (byRank) {
    for (const bin of bins) bin.members.sort((a, b) => a.gaps[metric] - b.gaps[metric]);
  }
  return bins;
}

// A selection follows student IDs, even if a different metric moves those
// students across zero or changes which rank they occupy.
export function gapSelection(valid, metric, type, value) {
  return new Set(valid.filter(n => {
    if (type === 'rank') return n.actualDeciles[metric] === value;
    if (type === 'middle') return n.actualDeciles[metric] > 1 && n.actualDeciles[metric] < 10;
    if (type === 'sign') return gapCategory(n.gaps[metric]) === value;
    if (type === 'absolute') return Math.abs(n.gaps[metric]) >= value;
    return n.gaps[metric] === value;
  }).map(n => n.id));
}

export function communityProfiles(nodes, classId) {
  const groups = new Map();
  const metrics = Object.keys(METRICS);
  for (const node of nodes) {
    if (node.classId !== classId) continue;
    if (!groups.has(node.communityId)) groups.set(node.communityId, []);
    groups.get(node.communityId).push(node);
  }
  return [...groups].map(([id, members]) => {
    const valid = members.filter(n => metrics.every(metric => hasScore(n, metric)));
    const scores = Object.fromEntries(metrics.map(metric => [metric, summarizeGaps(valid, metric)]));
    return { id, number: Number(id.split(':').at(-1)), total: members.length, valid, scores };
  }).sort((a, b) => b.valid.length - a.valid.length || a.number - b.number);
}
