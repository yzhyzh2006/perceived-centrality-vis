import { createNetworkView } from "./network.js";
import { CATEGORY_LABELS, countReversals, formatGap, gapCategory, groupCrossCommunityReversals, METRICS } from "./presentation.js";
import { ratingGroups } from "./ratingLegend.js";
import { createStory } from "./story.js";
import { createLinkPreview } from "./linkPreview.js";
import { createSelectionTools } from "./selectionTools.js";
import { createScatterView } from "./scatter.js";
import { showGroupDetails } from "./groupDetails.js";
import { summarizeCoverage } from "./coverage.js";

const byId = (id) => document.getElementById(id);
const percentFormat = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 1 });

async function loadData() {
  const response = await fetch(new URL("../data/centrality.json", import.meta.url));
  if (!response.ok) throw new Error(`数据请求返回 HTTP ${response.status}`);

  const dataset = await response.json();
  if (![dataset.nodes, dataset.edges, dataset.classes].every(Array.isArray) || !dataset.classes.length) {
    throw new Error("数据缺少班级、学生或关系字段");
  }
  return dataset;
}

function rankingText(value) {
  return Number.isFinite(value) ? `${value} 档` : "—";
}

function rankScale(student, metric) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 240 34");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("rank-scale", `rank-${gapCategory(student.gaps[metric])}`);
  svg.dataset.metric = metric;
  function add(tag, attrs) {
    const element = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
    svg.append(element);
    return element;
  }
  const x = (rank) => 12 + 24 * (rank - 1);
  add("line", { x1: x(1), x2: x(10), y1: 11, y2: 11, class: "rank-track" });
  for (let i = 1; i <= 10; i++) {
    add("line", { x1: x(i), x2: x(i), y1: 8, y2: 14, class: "rank-tick" });
    if (i === 1 || i === 10) add("text", { x: x(i), y: 30, "text-anchor": "middle" }).textContent = i;
  }
  const self = student.perceivedDecile;
  const actual = student.actualDeciles[metric];
  if (Number.isFinite(self) && Number.isFinite(actual) && self !== actual) {
    add("line", { x1: x(self), x2: x(actual), y1: 11, y2: 11, pathLength: 1, class: "rank-gap" });
  }
  if (Number.isFinite(self)) add("circle", { cx: x(self), cy: 11, r: 5.5, class: "rank-self" });
  if (Number.isFinite(actual)) add("circle", { cx: x(actual), cy: 11, r: self === actual ? 3 : 4.5, class: "rank-actual" });
  return svg;
}

function renderOverview(view, groups) {
  const counts = Object.fromEntries(Object.entries(groups).map(([key, ids]) => [key, ids.length]));
  const validCount = view.nodes.length - counts.missing;
  byId("scope-name").textContent = [
    view.classId === null ? "全部班级" : `班级 ${view.classId}`,
    view.communityId === null ? null : `社区 ${view.communityId.split(":").at(-1)}`,
  ].filter(Boolean).join(" / ");
  byId("scope-valid").textContent = `${METRICS[view.metric]} · 有效样本 ${validCount}/${view.nodes.length} 人`;
  byId("scope-students").textContent = view.nodes.length;
  byId("scope-edges").textContent = view.edges.length;
  byId("scope-communities").textContent = new Set(view.nodes.map(({ communityId }) => communityId)).size;
  const { count, eligibleCount } = view.reversal;
  byId("reversal-count").textContent = count;
  byId("reversal-threshold-note").textContent = `阈值 ≥ ${view.threshold} 档`;
  byId("reversal-rate").textContent = eligibleCount ? percentFormat.format(count / eligibleCount) : "—";
  byId("reversal-base").textContent = `${count}/${eligibleCount} 人`;

  const formatShare = (n, total) => `${percentFormat.format(n / total)}（${n}/${total}）`;
  byId("insight-gaps").textContent = validCount
    ? `高估 ${formatShare(counts.over, validCount)} · 低估 ${formatShare(counts.under, validCount)}`
    : "当前范围没有可计算的偏差";
  const crossGroup = view.crossCommunityGroups?.[1];
  byId("insight-cross").textContent = !crossGroup ? "选择一个班级查看反转率"
    : crossGroup.total ? `反转率 ${formatShare(crossGroup.studentIds.length, crossGroup.total)} · 阈值 ${view.threshold} 档`
    : "当前范围没有符合条件的学生";
}

function showStudentDetails(container, view) {
  const multiple = view.selectedIds.size > 1;
  byId("selection-title").textContent = multiple ? "群体分析" : "学生详情";
  if (view.selectedIds.size !== 1) {
    delete container.dataset.reading;
    if (multiple) {
      showGroupDetails(container, view, percentFormat);
      return;
    }
    const message = document.createElement("p");
    message.textContent = view.selectionSource === null
      ? "点选一人查看详情，点击图表右上角的「框选」后拖动，可比较选中群体和其余学生。"
      : "已选中 0 名学生。";
    container.replaceChildren(message);
    return;
  }

  const student = view.nodes.find((node) => view.selectedIds.has(node.id));
  const readingKey = JSON.stringify([student.id, view.metric, view.comparisonMetric, view.threshold]);
  if (container.dataset.reading === readingKey) return;
  container.dataset.reading = readingKey;
  const isReversal = view.reversal.ids.has(student.id);
  const compareIsValid = [view.metric, view.comparisonMetric].every((metric) => Number.isFinite(student.gaps[metric]));
  const identity = document.createElement("div");
  identity.className = "student-identity";
  const name = document.createElement("h3");
  name.textContent = `学生 ${student.id}`;
  const state = document.createElement("span");
  state.className = isReversal ? "profile-state profile-state-active" : "profile-state";
  state.textContent = compareIsValid ? `${isReversal ? "已反转" : "未反转"} · 阈值 ${view.threshold} 档` : "缺少评分";
  identity.append(name, state);
  const details = [
    ["所在社区", `班级 ${student.classId} / 社区 ${student.communityId.split(":").at(-1)}`],
    ["自评十分位", rankingText(student.perceivedDecile)],
    ["入度（关系数）", String(student.indegree)],
    ["跨社区邻居比例", Number.isFinite(student.crossCommunityNeighborRatio)
      ? percentFormat.format(student.crossCommunityNeighborRatio) : "—"],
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
    reading.append(" ", badge, rankScale(student, metric));
    group.append(term, reading);
    rankings.append(group);
  }
  const comparison = document.createElement("div");
  comparison.className = "rank-comparison";
  const key = document.createElement("p");
  key.className = "rank-key";
  key.textContent = "班内十分位 · 空心点为自评，实心点为实际";
  comparison.append(key, rankings);
  identity.append(list);
  container.replaceChildren(identity, comparison);
}

function startDashboard(dataset, track) {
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
  const tools = createSelectionTools(byId("selection-tools"), {
    apply: (ids, source = "tools") => setSelection(ids, source),
    track: () => track({
      classId: state.classId, communityId: state.communityId, ids: [...state.selectedIds],
      metric: state.metric, comparisonMetric: state.comparisonMetric, threshold: state.threshold,
    }),
  });
  function selectFromPlot(source, ids, toggle) {
    const next = tools.combine(ids, toggle);
    setSelection(next, !next.length && tools.isCombining() ? "tools" : source);
  }
  const previewPlot = source => (ids, brushing) => {
    // Show what releasing the brush would select, including set operations.
    links.preview(source, brushing ? tools.combine(ids) : ids);
  };
  const scatter = createScatterView(byId("scatter-view"), ids => selectFromPlot("scatter", ids), previewPlot("scatter"));
  const network = createNetworkView(byId("network-view"), (ids, toggle) => selectFromPlot("network", ids, toggle), previewPlot("network"));
  let comparisonView;
  const links = createLinkPreview(document.querySelector('.chart-grid'), scatter, network,
    () => comparisonView, new Map(nodes.map(node => [node.id, node])), state);
  const layoutButton = byId('view-layout');
  const lab = byId('explore');
  let groups;
  const legend = [...lab.querySelectorAll('.legend [data-rating]')];
  for (const button of legend) {
    const key = button.dataset.rating;
    button.onpointerenter = event => {
      if (event.pointerType !== 'touch' && !button.disabled) links.preview('legend', groups[key]);
    };
    button.onfocus = () => { if (button.matches(':focus-visible')) links.preview('legend', groups[key]); };
    button.onpointerleave = button.onblur = () => links.preview('legend', []);
    button.onclick = () => {
      if (button.getAttribute('aria-pressed') === 'true') clearSelectionAndRender();
      else setSelection(groups[key], 'tools');
    };
  }
  function switchLayout(compact) {
    links.clear();
    const animate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Move the two plots together with their connecting overlay. Animate only
    // translation so ECharts can redraw labels at their final, unscaled size.
    const panels = [...lab.querySelectorAll('.chart-grid, .comparison-panel')];
    const before = panels.map(panel => panel.getBoundingClientRect());
    for (const panel of panels) panel.getAnimations().forEach(animation => animation.cancel());
    lab.classList.toggle('linked-layout', compact);
    layoutButton.setAttribute('aria-pressed', String(compact));
    layoutButton.textContent = compact ? '常规布局' : '三图同屏';
    layoutButton.title = compact ? '还原概览与详情布局' : '同时查看散点图、关系网与对比面板';
    window.scrollTo(0, 0);
    if (!animate) return;
    for (const [i, panel] of panels.entries()) {
      const after = panel.getBoundingClientRect();
      const dx = before[i].left - after.left;
      const dy = Math.max(-180, Math.min(180, before[i].top - after.top));
      panel.animate([
        { opacity: .43, transform: `translate(${dx}px, ${dy}px)` },
        { opacity: 1, transform: 'none' },
      ], { duration: 380, easing: 'cubic-bezier(.2,.7,.22,1)' });
    }
  }
  layoutButton.onclick = () => switchLayout(!lab.classList.contains('linked-layout'));
  let pendingComparison;
  let scopedNodes;
  let scopedEdges;
  let coverage;
  let visibleIds;
  let reversalIds;
  const exampleButton = byId("show-reversal");
  const insights = byId("insights");
  const toggleInsights = byId("toggle-insights");
  const missingButton = byId("coverage-missing");
  const recipientButton = byId("coverage-recipients");
  const scatterNote = byId("scatter-note");
  const defaultNote = scatterNote.textContent;
  missingButton.onclick = () => setSelection(coverage.missingIds, "tools");
  recipientButton.onclick = () => setSelection(coverage.recipientIds, "tools");
  toggleInsights.onclick = () => {
    insights.hidden = !insights.hidden;
    toggleInsights.setAttribute("aria-expanded", String(!insights.hidden));
    toggleInsights.textContent = insights.hidden ? "展开关键发现" : "收起关键发现";
  };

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

  function clearSelectionAndRender() {
    clearSelection();
    render();
  }

  function renderCoverage() {
    const { missingIds, recipientIds, involved, toRated } = coverage;
    byId("insight-coverage").textContent = scopedEdges.length
      ? `缺自评者涉及 ${involved}/${scopedEdges.length} 条提名`
      : "当前范围内没有提名";
    byId("coverage-direction").textContent = !missingIds.length ? "本范围内所有学生均有自评"
      : toRated ? `提名 ${toRated} 次 →` : "未向有自评者发出提名";
    for (const [button, ids, label, description] of [
      [missingButton, missingIds, "缺自评", "缺少自评的学生"],
      [recipientButton, recipientIds, "有自评", "受缺自评者提名的有自评学生"],
    ]) {
      button.hidden = !ids.length;
      button.disabled = ids.length === state.selectedIds.size && ids.every(id => state.selectedIds.has(id));
      button.textContent = `${label} ${ids.length} 人`;
      button.title = `${button.disabled ? "已选中" : "选中"} ${ids.length} 名${description}`;
      button.setAttribute("aria-label", button.title);
    }
    const absent = missingIds.filter(id => state.selectedIds.has(id)).length;
    const note = absent ? `已选学生中有 ${absent} 人缺少自评，仅在关系网中显示为灰点。` : defaultNote;
    if (scatterNote.textContent !== note) scatterNote.textContent = note;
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
    coverage = summarizeCoverage(scopedNodes, scopedEdges);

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
    state.selectionSource = state.selectedIds.size > 0 || source === "comparison" || source === "tools" ? source : null;
    render();
    if (state.selectedIds.size === 1) links.pulse([...state.selectedIds], source);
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

  // Save the current analysis on its own history entry, not in the URL.
  // Navigating back to an earlier cohort must not reuse a newer selection.
  function rememberAnalysis() {
    if (location.hash !== "#explore" || !comparisonView) return;
    const picker = byId("network-class-view");
    const analysis = {
      classId: state.classId, communityId: state.communityId, metric: state.metric,
      comparisonMetric: state.comparisonMetric, threshold: state.threshold,
      ids: [...state.selectedIds], source: state.selectionSource,
      preview: picker.closest(".network-class-picker").hidden ? null : picker.value,
      ...comparisonView.getMode(),
    };
    try {
      history.replaceState({ analysis }, "");
    } catch (error) {
      // A browser may throttle history writes during rapid slider input.
      if (error.name !== "SecurityError") throw error;
    }
  }
  byId("network-class-view").addEventListener("change", rememberAnalysis);

  function render() {
    links.clear();
    const view = {
      ...state,
      selectedIds: new Set(state.selectedIds),
      dataset,
      nodes: scopedNodes,
      edges: scopedEdges,
      classes,
      reversal: countReversals(scopedNodes, state),
    };
    if (view.classId !== null) view.crossCommunityGroups = groupCrossCommunityReversals(view);
    groups = ratingGroups(scopedNodes, state.metric);
    for (const button of legend) {
      const key = button.dataset.rating;
      const ids = groups[key];
      const active = ids.length && ids.length === state.selectedIds.size && ids.every(id => state.selectedIds.has(id));
      button.setAttribute('aria-pressed', String(!!active));
      button.disabled = !ids.length;
      button.querySelector('b').textContent = ids.length;
      button.title = active ? '清除选择' : `选择主指标下${CATEGORY_LABELS[key]}的 ${ids.length} 人`;
    }
    renderOverview(view, groups);
    renderCoverage();
    tools.render(view);
    reversalIds = view.reversal.ids;
    const selectedExample = state.selectedIds.size === 1 && reversalIds.has(state.selectedIds.values().next().value);
    exampleButton.disabled = reversalIds.size === 0 || (selectedExample && reversalIds.size === 1);
    let exampleLabel = "查看反转案例";
    if (!reversalIds.size) exampleLabel = "暂无反转案例";
    else if (selectedExample) exampleLabel = reversalIds.size > 1 ? "下一个反转案例" : "已定位反转案例";
    exampleButton.querySelector("span").textContent = exampleLabel;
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
        rememberAnalysis();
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
        onKeepSelection: (ids) => setSelection(ids, "tools"),
        onPreview: (ids) => links.preview("comparison", ids),
        onClearSelection: clearSelectionAndRender,
        onModeChange: rememberAnalysis,
      });
      if (pendingComparison) comparisonView.setMode(...pendingComparison);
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
  clearButton.addEventListener("click", clearSelectionAndRender);
  exampleButton.addEventListener("click", () => {
    const cases = scopedNodes.filter((node) => reversalIds.has(node.id));
    if (!cases.length) return;
    const strength = ({ gaps }) => Math.min(Math.abs(gaps[state.metric]), Math.abs(gaps[state.comparisonMetric]));
    cases.sort((a, b) => strength(b) - strength(a));
    const current = state.selectedIds.size === 1 ? cases.findIndex(({ id }) => state.selectedIds.has(id)) : -1;
    setSelection([cases[(current + 1) % cases.length].id], "search");
  });

  updateScope();
  byId("dashboard-controls").disabled = false;
  studentInput.disabled = false;
  byId("locate-student").disabled = false;

  const resizeObserver = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      if (!target.clientWidth || !target.clientHeight) continue;
      if (target.id === "scatter-view") scatter.resize();
      else network.resize();
    }
    links.refresh();
  });
  resizeObserver.observe(byId("scatter-view"));
  resizeObserver.observe(byId("network-view"));
  void loadComparison();
  function openDashboard(preset) {
    if (preset) {
      tools.reset();
      const { classId, metric, mode, ids, cellKey, crossGrouping, source = "comparison" } = preset;
      Object.assign(state, {
        classId, communityId: preset.communityId ?? null, metric,
        comparisonMetric: preset.comparisonMetric, threshold: preset.threshold,
      });
      primaryMetric.value = metric;
      comparisonMetric.value = state.comparisonMetric;
      threshold.value = state.threshold;
      clearSelection();
      updateScope();
      state.selectedIds = new Set(ids.filter(id => visibleIds.has(id)));
      state.selectionSource = source;
      if (preset.preview) network.preferClass(preset.preview);
      pendingComparison = [mode, crossGrouping, cellKey];
      comparisonView?.setMode(...pendingComparison);
    }
    render();
  }
  openDashboard.anchors = () => {
    const ids = state.selectedIds.size ? state.selectedIds : null;
    // Prefer the scatter when an observation has a position in both charts.
    return new Map([...network.anchors(ids), ...scatter.anchors(ids)]);
  };
  openDashboard.clearPreview = links.clear;
  return openDashboard;
}

async function initialize() {
  const status = byId("app-status");
  const filterToggle = byId("filter-toggle");
  filterToggle.addEventListener("click", () => {
    const expanded = filterToggle.getAttribute("aria-expanded") === "false";
    filterToggle.setAttribute("aria-expanded", String(expanded));
    filterToggle.textContent = expanded ? "收起筛选" : "展开筛选";
  });
  try {
    const dataset = await loadData();
    status.hidden = true;
    byId("dataset-summary").textContent = `${dataset.classes.length} 个班级 · ${dataset.nodes.length} 名学生 · ${dataset.edges.length.toLocaleString("zh-CN")} 条有向提名`;
    let showDashboard;
    createStory(dataset, (preset, track) => {
      if (!window.echarts) {
        status.textContent = "图表库载入失败，请检查 web/vendor 目录后刷新。";
        status.hidden = false;
        status.classList.add("status-error");
        return;
      }
      showDashboard ??= startDashboard(dataset, track);
      showDashboard(preset);
      return showDashboard;
    });
  } catch (error) {
    console.error(error);
    status.hidden = false;
    status.textContent = "页面初始化失败，请从 web 目录启动本地 HTTP 服务后重新载入。";
    status.classList.add("status-error");
  }
}

if (document.readyState === "complete") {
  void initialize();
} else {
  window.addEventListener("load", initialize, { once: true });
}
