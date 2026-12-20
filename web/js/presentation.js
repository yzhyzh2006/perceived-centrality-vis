export const METRICS = {
  indegree: "入度",
  betweenness: "介数中心性",
  eigenvector: "特征向量中心性",
};

export const CATEGORY_COLORS = {
  over: "#b44a2b",
  equal: "#527077",
  under: "#23699b",
  missing: "#9ca9ac",
};

export const CATEGORY_LABELS = {
  over: "高估",
  equal: "一致",
  under: "低估",
  missing: "缺少评分",
};

export function gapCategory(gap) {
  if (!Number.isFinite(gap)) return "missing";
  if (gap > 0) return "over";
  if (gap < 0) return "under";
  return "equal";
}

export function formatGap(gap) {
  if (!Number.isFinite(gap)) return "—";
  return gap > 0 ? `+${gap}` : String(gap);
}

export function countReversals(nodes, { metric, comparisonMetric, threshold }) {
  const ids = new Set();
  let eligibleCount = 0;
  for (const node of nodes) {
    const primary = node.gaps[metric];
    const comparison = node.gaps[comparisonMetric];
    if (!Number.isFinite(primary) || !Number.isFinite(comparison)) continue;
    eligibleCount++;
    if ((primary >= threshold && comparison <= -threshold) ||
        (primary <= -threshold && comparison >= threshold)) {
      ids.add(node.id);
    }
  }
  return { eligibleCount, count: ids.size, ids };
}

// The matrix and flow diagram share the same row/column order and membership.
export function transitionCells(nodes, metric, comparisonMetric, threshold) {
  const cells = Array.from({ length: 9 }, (_, index) => ({
    value: [index % 3, Math.floor(index / 3), 0],
    studentIds: [],
  }));
  const category = gap => gap >= threshold ? 0 : gap <= -threshold ? 2 : 1;
  for (const node of nodes) {
    const first = node.gaps[metric];
    const second = node.gaps[comparisonMetric];
    if (!Number.isFinite(first) || !Number.isFinite(second)) continue;
    const cell = cells[category(first) * 3 + category(second)];
    cell.studentIds.push(node.id);
    cell.value[2]++;
  }
  return cells;
}

export function groupCrossCommunityReversals({ nodes, metric, comparisonMetric, reversal }, grouping = "presence") {
  const byShare = grouping === "share";
  const names = byShare ? ["0%", "(0%, 50%]", "(50%, 100%]"] : ["无跨社区邻居", "有跨社区邻居"];
  const groups = names.map(name => ({ name, total: 0, studentIds: [] }));
  for (const node of nodes) {
    const ratio = node.crossCommunityNeighborRatio;
    if (!Number.isFinite(ratio) || ratio < 0 || ratio > 1 || !Number.isFinite(node.gaps[metric]) ||
        !Number.isFinite(node.gaps[comparisonMetric])) continue;
    let index = ratio === 0 ? 0 : 1;
    if (byShare && ratio > 0.5) index = 2;
    const group = groups[index];
    group.total++;
    if (reversal.ids.has(node.id)) group.studentIds.push(node.id);
  }
  return groups;
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}
