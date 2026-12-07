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

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);
}
