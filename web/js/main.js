import { createNetworkView } from "./network.js";
import { CATEGORY_LABELS, formatGap, gapCategory, METRICS } from "./presentation.js";
import { createScatterView } from "./scatter.js";

const byId = (id) => document.getElementById(id);

async function loadData() {
  const response = await fetch(new URL("../data/centrality.json", import.meta.url));
  if (!response.ok) throw new Error(`数据请求返回 HTTP ${response.status}`);

  const dataset = await response.json();
  if (![dataset.nodes, dataset.edges, dataset.classes].every(Array.isArray) || !dataset.classes.length) {
    throw new Error("数据缺少班级、学生或关系字段");
  }
  return dataset;
}

function countReversals(nodes, { metric, comparisonMetric, threshold }) {
  const ids = new Set();
  let eligibleCount = 0;
  for (const node of nodes) {
    const primary = node.gaps[metric];
    const comparison = node.gaps[comparisonMetric];
    if (!Number.isFinite(primary) || !Number.isFinite(comparison)) continue;

    eligibleCount += 1;
    if ((primary >= threshold && comparison <= -threshold) ||
        (primary <= -threshold && comparison >= threshold)) {
      ids.add(node.id);
    }
  }
  return { eligibleCount, count: ids.size, ids };
}

function rankingText(value) {
  return Number.isFinite(value) ? `${value} 档` : "—";
}

function showStudentDetails(container, view) {
  container.replaceChildren();
  if (view.selectedIds.size !== 1) {
    const message = document.createElement("p");
    message.textContent = view.selectionSource === null
      ? "点选任一图中的学生，可查看两项指标的实际十分位与偏差。"
      : `已选中 ${view.selectedIds.size} 名学生。`;
    container.append(message);
    return;
  }

  const student = view.nodes.find((node) => view.selectedIds.has(node.id));
  const formatting = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 1 });
  const details = [
    ["匿名 ID", student.id],
    ["班级 / 社区", `${student.classId} / ${student.communityId.split(":").at(-1)}`],
    ["自评十分位", rankingText(student.perceivedDecile)],
    ["入度（关系数）", String(student.indegree)],
    ["跨社区邻居比例", Number.isFinite(student.crossCommunityNeighborRatio)
      ? formatting.format(student.crossCommunityNeighborRatio) : "—"],
  ];
  const list = document.createElement("dl");
  list.className = "student-details";
  for (const [label, value] of details) {
    const group = document.createElement("div");
    const term = document.createElement("dt");
    const description = document.createElement("dd");
    term.textContent = label;
    description.textContent = value;
    group.append(term, description);
    list.append(group);
  }
  const rankings = document.createElement("dl");
  rankings.className = "rankings";
  for (const metric of new Set([view.metric, view.comparisonMetric])) {
    const group = document.createElement("div");
    const term = document.createElement("dt");
    term.textContent = METRICS[metric];
    const reading = document.createElement("dd");
    reading.textContent = `实际 ${rankingText(student.actualDeciles[metric])}`;
    const badge = document.createElement("span");
    const gap = student.gaps[metric];
    const category = gapCategory(gap);
    badge.className = `gap gap-${category}`;
    badge.textContent = `${CATEGORY_LABELS[category]} · 偏差 ${formatGap(gap)}`;
    reading.append(" ", badge);
    group.append(term, reading);
    rankings.append(group);
  }
  container.append(list, rankings);
}

function startDashboard(dataset) {
  const { nodes, edges, classes } = dataset;
  const classIds = new Set(classes.map(({ classId }) => classId));
  const communitiesByClass = new Map(classes.map(({ classId }) => [classId, new Set()]));
  const communityClasses = new Map();
  for (const { classId, communityId } of nodes) {
    communitiesByClass.get(classId).add(communityId);
    communityClasses.set(communityId, classId);
  }

  const state = {
    classId: classIds.has("71") ? "71" : classes[0].classId,
    communityId: null,
    metric: "betweenness",
    comparisonMetric: "eigenvector",
    threshold: 1,
    selectedIds: new Set(),
    selectionSource: null,
  };
  const classFilter = byId("class-filter");
  const communityFilter = byId("community-filter");
  const primaryMetric = byId("primary-metric");
  const comparisonMetric = byId("comparison-metric");
  const threshold = byId("reversal-threshold");
  const studentInput = byId("student-id");
  const clearButton = byId("clear-selection");
  const comparisonContainer = byId("comparison-view");
  const comparisonStatus = byId("comparison-status");
  byId("dataset-summary").textContent = `全量数据　${classes.length} 个班级 · ${nodes.length} 名学生`;
  const scatter = createScatterView(byId("scatter-view"), (ids) => setSelection(ids, "scatter"));
  const network = createNetworkView(byId("network-view"), (ids) => setSelection(ids, "network"));
  let comparisonView;
  let scopedNodes;
  let scopedEdges;
  let visibleIds;

  for (const { classId } of classes) {
    classFilter.add(new Option(`班级 ${classId}`, classId));
  }
  for (const [key, label] of Object.entries(METRICS)) {
    primaryMetric.add(new Option(label, key));
    comparisonMetric.add(new Option(label, key));
  }
  primaryMetric.value = state.metric;
  comparisonMetric.value = state.comparisonMetric;

  function clearSelection() {
    state.selectedIds.clear();
    state.selectionSource = null;
  }

  function updateScope() {
    classFilter.value = state.classId ?? "";
    communityFilter.replaceChildren(new Option("全部社区", ""));
    for (const id of communitiesByClass.get(state.classId) ?? []) {
      communityFilter.add(new Option(`社区 ${id.split(":").at(-1)}`, id));
    }
    communityFilter.value = state.communityId ?? "";
    communityFilter.disabled = state.classId === null;

    scopedNodes = nodes.filter((node) =>
      (state.classId === null || node.classId === state.classId) &&
      (state.communityId === null || node.communityId === state.communityId));
    visibleIds = new Set(scopedNodes.map(({ id }) => id));
    scopedEdges = edges.filter(({ source, target }) => visibleIds.has(source) && visibleIds.has(target));

    state.selectedIds = new Set([...state.selectedIds].filter((id) => visibleIds.has(id)));
    if (state.selectedIds.size === 0 || state.selectionSource === "comparison") clearSelection();

    const options = document.createDocumentFragment();
    for (const { id, classId } of scopedNodes) {
      options.append(new Option(`班级 ${classId}`, id));
    }
    byId("student-options").replaceChildren(options);
  }

  function selectClass(classId) {
    if (classId !== null && !classIds.has(classId)) return;
    if (classId === state.classId && state.communityId === null) return;
    state.classId = classId;
    state.communityId = null;
    updateScope();
    render();
  }

  function selectCommunity(communityId) {
    if (communityId !== null && !communityClasses.has(communityId)) return;
    if (communityId === state.communityId) return;
    state.classId = communityClasses.get(communityId) ?? state.classId;
    state.communityId = communityId;
    updateScope();
    render();
  }

  function setSelection(ids, source) {
    state.selectedIds = new Set(ids.filter((id) => visibleIds.has(id)));
    state.selectionSource = state.selectedIds.size > 0 || source === "comparison" ? source : null;
    render();
  }

  function changeSetting(key, value) {
    state[key] = value;
    if (state.selectionSource === "comparison") clearSelection();
    render();
  }

  function showComparisonError(error) {
    console.error(error);
    comparisonView = undefined;
    comparisonStatus.hidden = false;
    comparisonStatus.querySelector("p").textContent = "对比面板载入失败，请重新载入页面。";
    comparisonContainer.replaceChildren(comparisonStatus);
  }

  function render() {
    const view = {
      ...state,
      selectedIds: new Set(state.selectedIds),
      dataset,
      nodes: scopedNodes,
      edges: scopedEdges,
      classes,
      reversal: countReversals(scopedNodes, state),
    };
    const validCount = scopedNodes.filter((node) => Number.isFinite(node.gaps[state.metric])).length;
    byId("scope-name").textContent = [
      state.classId === null ? "全部班级" : `班级 ${state.classId}`,
      state.communityId === null ? null : `社区 ${state.communityId.split(":").at(-1)}`,
    ].filter(Boolean).join(" / ");
    byId("scope-students").textContent = `${scopedNodes.length} 名学生`;
    byId("scope-edges").textContent = `${scopedEdges.length} 条关系`;
    byId("scope-valid").textContent = `主指标有效 ${validCount}/${scopedNodes.length} 人`;
    byId("reversal-count").textContent = String(view.reversal.count);
    byId("reversal-base").textContent = `/${view.reversal.eligibleCount} 人`;
    byId("threshold-value").value = `≥ ${state.threshold} 档`;
    threshold.setAttribute("aria-valuetext", `两项绝对偏差均至少 ${state.threshold} 档`);
    clearButton.disabled = state.selectionSource === null;
    studentInput.setCustomValidity("");
    studentInput.value = state.selectedIds.size === 1 ? state.selectedIds.values().next().value : "";
    showStudentDetails(byId("selection-detail"), view);
    scatter.render(view);
    network.render(view);
    if (comparisonView) {
      try {
        comparisonView.render(view);
      } catch (error) {
        showComparisonError(error);
      }
    }
  }

  async function loadComparison() {
    const modulePath = comparisonContainer.dataset.module;
    if (!modulePath) return;
    try {
      const { createComparisonView } = await import(modulePath);
      comparisonStatus.hidden = true;
      comparisonView = createComparisonView(comparisonContainer, {
        onClassSelect: selectClass,
        onCommunitySelect: selectCommunity,
        onStudentsSelect: (ids) => setSelection(ids, "comparison"),
      });
      render();
    } catch (error) {
      showComparisonError(error);
    }
  }

  classFilter.addEventListener("change", () => selectClass(classFilter.value || null));
  communityFilter.addEventListener("change", () => selectCommunity(communityFilter.value || null));
  primaryMetric.addEventListener("change", () => changeSetting("metric", primaryMetric.value));
  comparisonMetric.addEventListener("change", () => changeSetting("comparisonMetric", comparisonMetric.value));
  threshold.addEventListener("input", () => changeSetting("threshold", Number(threshold.value)));

  studentInput.addEventListener("input", () => studentInput.setCustomValidity(""));
  byId("student-search").addEventListener("submit", (event) => {
    event.preventDefault();
    const id = studentInput.value.trim();
    if (!visibleIds.has(id)) {
      studentInput.setCustomValidity("当前范围内没有这个学生 ID。");
      studentInput.reportValidity();
      return;
    }
    setSelection([id], "search");
  });
  clearButton.addEventListener("click", () => {
    clearSelection();
    render();
  });

  updateScope();
  render();
  byId("dashboard-controls").disabled = false;
  studentInput.disabled = false;
  byId("locate-student").disabled = false;

  const resizeObserver = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      if (target.id === "scatter-view") scatter.resize();
      else network.resize();
    }
  });
  resizeObserver.observe(byId("scatter-view"));
  resizeObserver.observe(byId("network-view"));
  void loadComparison();
}

async function initialize() {
  const status = byId("app-status");
  const filterToggle = byId("filter-toggle");
  filterToggle.addEventListener("click", () => {
    const expanded = filterToggle.getAttribute("aria-expanded") === "false";
    filterToggle.setAttribute("aria-expanded", String(expanded));
    filterToggle.textContent = expanded ? "收起筛选" : "展开筛选";
  });
  if (!window.echarts) {
    status.textContent = "图表库载入失败，请确认网络可访问 jsDelivr，然后重新载入页面。";
    status.classList.add("status-error");
    return;
  }

  try {
    startDashboard(await loadData());
    status.hidden = true;
  } catch (error) {
    console.error(error);
    status.textContent = "页面初始化失败，请从 web 目录启动本地 HTTP 服务后重新载入。";
    status.classList.add("status-error");
  }
}

if (document.readyState === "complete") {
  void initialize();
} else {
  window.addEventListener("load", initialize, { once: true });
}
