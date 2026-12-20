import { CATEGORY_COLORS, CATEGORY_LABELS, METRICS, escapeHtml, formatGap, gapCategory } from './presentation.js';
import { simulateRemoval } from './networkExperiment.js';
import { createRectangleBrush } from './rectangleBrush.js';
import { createNetworkMap } from './networkMap.js?v=2';
import { createNetworkFocus } from './networkFocus.js';
import { motionOK } from './motion.js';

const NEIGHBOR_EDGE = '#79e2dc';
const CROSS_COMMUNITY_EDGE = '#ffae78';
const GOLD = '#ffd298';
const NODE_SCALE_RATIO = 0.6;
const HULL_PADDING_DIRECTIONS = Array.from({ length: 12 }, (_, index) => {
  const angle = index * Math.PI / 6;
  return [Math.cos(angle), Math.sin(angle)];
});

function convexHull(points) {
  const sorted = [...points].sort(([ax, ay], [bx, by]) => ax - bx || ay - by);
  if (sorted.length < 3) return sorted;
  const turn = ([ax, ay], [bx, by], [cx, cy]) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  function half(ordered) {
    const chain = [];
    for (const point of ordered) {
      while (chain.length > 1 && turn(chain.at(-2), chain.at(-1), point) <= 0) chain.pop();
      chain.push(point);
    }
    return chain.slice(0, -1);
  }
  return half(sorted).concat(half([...sorted].reverse()));
}

export function networkLayout(nodes, edges, removedId) {
  const groupsById = new Map();
  for (const node of nodes) {
    if (!groupsById.has(node.communityId)) {
      groupsById.set(node.communityId, { id: node.communityId, members: [], ties: new Map(), externalDegree: 0 });
    }
    groupsById.get(node.communityId).members.push(node);
  }

  const studentsById = new Map(nodes.map((node) => [node.id, node]));
  for (const { source, target } of edges) {
    const first = groupsById.get(studentsById.get(source).communityId);
    const second = groupsById.get(studentsById.get(target).communityId);
    if (first === second) continue;
    first.ties.set(second.id, (first.ties.get(second.id) ?? 0) + 1);
    second.ties.set(first.id, (second.ties.get(first.id) ?? 0) + 1);
    first.externalDegree += 1;
    second.externalDegree += 1;
  }

  const groups = [...groupsById.values()].sort((first, second) =>
    second.externalDegree - first.externalDegree || second.members.length - first.members.length ||
    first.id.localeCompare(second.id, 'zh-CN', { numeric: true })
  );
  for (const group of groups) {
    group.radius = 28 * Math.sqrt(group.members.length - 1);
    group.x = 0;
    group.y = 0;
  }

  // Position the most connected community at the center when there is room, then
  // order the outer communities so their stronger connections tend to stay local.
  const orbit = groups.length > 4 ? groups.slice(1) : [...groups];
  for (let index = 1; index < orbit.length; index += 1) {
    const previous = orbit[index - 1];
    let closest = index;
    for (let candidate = index + 1; candidate < orbit.length; candidate += 1) {
      if ((previous.ties.get(orbit[candidate].id) ?? 0) > (previous.ties.get(orbit[closest].id) ?? 0)) {
        closest = candidate;
      }
    }
    [orbit[index], orbit[closest]] = [orbit[closest], orbit[index]];
  }

  if (orbit.length > 1) {
    const spacing = 34;
    const angleOffset = orbit.length % 2 ? -Math.PI / 2 : -Math.PI / orbit.length;
    const offsets = orbit.map((group, index) => {
      const angle = angleOffset + index * 2 * Math.PI / orbit.length;
      return { group, x: Math.cos(angle), y: 0.8 * Math.sin(angle) };
    });
    if (groups.length > 4) offsets.push({ group: groups[0], x: 0, y: 0 });
    let radius = 0;
    for (const [index, first] of offsets.entries()) {
      for (const second of offsets.slice(index + 1)) {
        const separation = Math.hypot(first.x - second.x, first.y - second.y);
        radius = Math.max(radius, (first.group.radius + second.group.radius + spacing) / separation);
      }
    }
    offsets.forEach(({ group, x, y }) => {
      group.x = radius * x;
      group.y = radius * y;
    });
  }

  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const positions = new Map();
  for (const group of groups) {
    group.members.sort((first, second) => second.indegree - first.indegree || first.id.localeCompare(second.id));
    group.members.forEach((node, memberIndex) => {
      const radius = 28 * Math.sqrt(memberIndex);
      const angle = goldenAngle * memberIndex;
      positions.set(node.id, {
        x: group.x + radius * Math.cos(angle),
        y: group.y + radius * Math.sin(angle),
      });
    });
    // Preserve the original positions even when a community loses its hub.
    group.hull = convexHull(group.members.filter(node => node.id !== removedId).map(({ id }) => {
      const { x, y } = positions.get(id);
      return [x, y];
    }));
  }

  const points = nodes.filter(node => node.id !== removedId).map(node => positions.get(node.id));
  const minX = Math.min(...points.map(({ x }) => x));
  const maxX = Math.max(...points.map(({ x }) => x));
  const minY = Math.min(...points.map(({ y }) => y));
  const maxY = Math.max(...points.map(({ y }) => y));
  const outline = {
    left: Math.max(...groups.map(({ x, radius }) => minX - (x - radius))),
    right: Math.max(...groups.map(({ x, radius }) => x + radius - maxX)),
    top: Math.max(...groups.map(({ y, radius }) => minY - (y - radius))),
    bottom: Math.max(...groups.map(({ y, radius }) => y + radius - maxY)),
  };
  return { positions, groups, studentsById, outline, width: maxX - minX || 2, height: maxY - minY || 2, nodeCount: nodes.length };
}

function graphBounds(chart, layout, autoClass) {
  const chartWidth = chart.getWidth();
  const chartHeight = chart.getHeight();
  const topMargin = autoClass ? 51 : 30;
  const chartPadding = chartWidth < 400 ? 18 : 24;
  const availableWidth = Math.max(1, chartWidth - 2 * chartPadding);
  const availableHeight = Math.max(1, chartHeight - topMargin - 24);
  const maxScale = layout.nodeCount < 6 ? 1.15 : 1.6;
  const { outline } = layout;
  const totalWidth = layout.width + outline.left + outline.right;
  const totalHeight = layout.height + outline.top + outline.bottom;
  // ECharts clips arrowheads using the horizontal scale. Keep both axes at the same scale.
  const scale = Math.min(availableWidth / totalWidth, availableHeight / totalHeight, maxScale);
  // Preserve space for arrowheads in a short chart or a particularly large class.
  layout.density = Math.min(1, Math.max(.47, scale * 1.48));
  return {
    left: chartPadding + (availableWidth - totalWidth * scale) / 2 + outline.left * scale,
    top: topMargin + (availableHeight - totalHeight * scale) / 2 + outline.top * scale,
    width: layout.width * scale,
    height: layout.height * scale,
  };
}

function diameter(node, metric, layout) {
  const rank = node.actualDeciles[metric];
  const base = layout.nodeCount > 65 ? 7.8 : 8.5;
  return (Number.isFinite(rank) ? base + (rank - 1) * 1.15 : 6) * layout.density;
}

function tooltipFor(metric, comparisonMetric) {
  return ({ data, dataType }) => {
    if (dataType === 'edge') return `${escapeHtml(data.source)} → ${escapeHtml(data.target)}`;

    const node = data.student;
    const crossCommunityRatio = node.crossCommunityNeighborRatio;
    const crossCommunityText = crossCommunityRatio == null ? '—' : `${Math.round(crossCommunityRatio * 100)}%`;
    const reading = key => {
      const category = gapCategory(node.gaps[key]);
      return `${METRICS[key]} ${node.actualDeciles[key] ?? '—'} 档 · <b style="color:${CATEGORY_COLORS[category]}">${CATEGORY_LABELS[category]} ${formatGap(node.gaps[key])}</b>`;
    };

    return [
      `<strong style="color:${GOLD}">学生 ${escapeHtml(node.id)}</strong> · 班级 ${escapeHtml(node.classId)} · 社区 ${escapeHtml(node.communityId.split(':').at(-1))}`,
      `入度 ${node.indegree} · 跨社区邻居占比 ${crossCommunityText}`,
      node.perceivedDecile == null ? '缺少自评' : `自评 ${node.perceivedDecile} 档`,
      reading(metric),
      comparisonMetric && comparisonMetric !== metric ? reading(comparisonMetric) : '',
    ].filter(Boolean).join('<br>');
  };
}

// Project the same coordinates for picking, preview strokes and diagram handoffs.
function project(chart, layout, metric, ids) {
  const points = new Map();
  if (!layout) return points;
  const coord = chart.getModel().getSeriesByIndex(0).coordinateSystem;
  const scale = 1 + (coord.getZoom() - 1) * NODE_SCALE_RATIO;
  for (const [id, position] of layout.positions) {
    if (id === layout.removedId || (ids && !ids.has(id))) continue;
    const [px, py] = coord.dataToPoint([position.x, position.y]);
    const node = layout.studentsById.get(id);
    points.set(id, {
      px, py, node, size: diameter(node, metric, layout) * scale / 2,
      color: CATEGORY_COLORS[gapCategory(node.gaps[metric])],
    });
  }
  return points;
}

export function createNetworkView(container, onSelect, onPreview) {
  const { color, graphic, init } = window.echarts;
  const chart = init(container);
  const chartRenderer = chart.getZr();
  const miniMap = createNetworkMap(container, chart);
  const communityLayer = new graphic.Group({ silent: true });
  const nodeFills = Object.fromEntries(Object.entries(CATEGORY_COLORS).map(([category, base]) => [
    category,
    new graphic.RadialGradient(0.4, 0.35, 0.7, [
      { offset: 0, color: color.lerp(.91, [base, '#fff']) },
      { offset: .30, color: color.lerp(.23, [base, '#fff']) },
      { offset: .62, color: base },
      { offset: 1, color: color.lerp(.29, [base, '#152d4b']) },
    ]),
  ]));
  const edgeDraw = createNetworkFocus(container, chart);
  const classPickerInput = document.getElementById('network-class-view');
  const classPicker = classPickerInput.closest('.network-class-picker');
  let previewClass = null;
  let preferredClass = null;
  let displayedClass = null;
  let lastExplicitClass = '71';
  let countsByClass = new Map();
  let savedCamera;
  let viewportChanged = () => {};
  let listedClasses = '';
  let currentScope = null;
  let layout = null;
  let autoClass = false;
  let selectedIds = new Set();
  let focusedStudentId = null;
  const remove = document.getElementById('network-remove');
  const experiment = document.getElementById('network-experiment');
  let lastView = null;
  let simulation = null;
  let lastMetric = null;
  let previewIds = [];
  function preview(ids, animate = true) {
    if (animate && !ids.length && !previewIds.length && focusedStudentId && edgeDraw.visible()) return;
    previewIds = ids;
    const active = ids.length ? ids : focusedStudentId ? [focusedStudentId] : [];
    if (!active.length || !layout) return edgeDraw.stop();
    const points = project(chart, layout, lastMetric);
    miniMap.avoid(active.map(id => points.get(id)).filter(Boolean));
    edgeDraw.show(active, points, animate);
  }
  const brush = createRectangleBrush(chart, document.getElementById('network-brush'), () => {
    // Read the current camera transform after every pan or zoom.
    return Array.from(layout.positions, ([id, position]) => {
      const [x, y] = chart.convertToPixel({ seriesId: 'class-network' }, [position.x, position.y]);
      return { id, x, y };
    });
  }, onSelect, onPreview);

  function resetCamera() {
    if (!layout) return;
    onPreview([]);
    edgeDraw.stop();
    chart.dispatchAction({ type: 'hideTip' });
    const center = chart.getModel().getSeriesByIndex(0).coordinateSystem.getDefaultCenter();
    chart.setOption({ series: [{ id: 'class-network', center, zoom: 1 }] });
    drawCommunityHulls();
    preview([], false);
    viewportChanged();
  }

  remove.addEventListener('click', () => {
    simulation = simulation ? null : { id: lastView.selectedIds.values().next().value, scope: currentScope };
    render(lastView);
    viewportChanged();
  });

  function updateExperiment(id, nodes, scopeLabel) {
    const available = id !== null && nodes.some(node => node.id === id);
    remove.disabled = !available;
    remove.classList.toggle('simulating', !!simulation);
    remove.textContent = simulation ? '恢复节点' : '模拟移除';
    remove.title = available ? (simulation ? '恢复原始关系网' : '模拟移除学生 ' + id) : '请先选中一名学生';
    experiment.hidden = !simulation;
    if (!simulation) return;
    const { before, after, edges } = simulation;
    const lost = before.pairs - after.pairs;
    document.getElementById('experiment-title').textContent =
      `${scopeLabel} · 模拟移除学生 ${id} 后，剩余学生间减少 ${lost} 对有向可达关系`;
    document.getElementById('experiment-note').textContent =
      `剩余 ${simulation.nodes.length} 人、${edges.length} 条边。分量忽略方向，可达性沿箭头计算，两次均排除该生作为起点或终点。档位和其他图表仍用原始数据。`;
    for (const key of ['components', 'largest', 'pairs']) {
      document.getElementById('experiment-' + key).textContent = before[key] + ' → ' + after[key];
    }
  }

  classPickerInput.addEventListener('change', () => {
    preferredClass = classPickerInput.value;
    render(lastView);
    viewportChanged();
  });

  function syncClassPicker(view) {
    const { classId, nodes, selectedIds } = view;
    countsByClass = new Map();
    if (classId != null) {
      lastExplicitClass = classId;
      preferredClass = null;
    } else {
      for (const node of nodes) {
        if (selectedIds.size && !selectedIds.has(node.id)) continue;
        countsByClass.set(node.classId, (countsByClass.get(node.classId) ?? 0) + 1);
      }
    }
    classPicker.hidden = countsByClass.size <= 1;
    if (classPicker.hidden) {
      previewClass = null;
      return;
    }

    const classes = [...countsByClass].sort(([a, n], [b, m]) =>
      (selectedIds.size ? m - n : 0) || a.localeCompare(b, 'zh-CN', { numeric: true }));
    // A transient hover must not replace the manual class, including on undo.
    previewClass = [preferredClass, selectedIds.size ? null : lastExplicitClass, classes[0][0]]
      .find(id => countsByClass.has(id));

    const signature = JSON.stringify([!!selectedIds.size, classes]);
    if (signature !== listedClasses) {
      classPickerInput.replaceChildren(...classes.map(([id, count]) =>
        new Option(`班级 ${id} · ${selectedIds.size ? '已选 ' : ''}${count} 人`, id)));
      listedClasses = signature;
    }
    classPickerInput.value = previewClass;
  }

  function peekClass(id) {
    if (!lastView || !previewClass) return displayedClass;
    const next = countsByClass.has(id) ? id : previewClass;
    if (next === displayedClass) return displayedClass;
    // Save the user's viewport once per hover sequence, then return to it.
    if (displayedClass === previewClass && layout) {
      const coords = chart.getModel().getSeriesByIndex(0).coordinateSystem;
      savedCamera = { center: [...coords.getCenter()], zoom: coords.getZoom() };
    }
    render(lastView, next);
    return displayedClass;
  }

  function drawCommunityHulls() {
    communityLayer.removeAll();
    if (!layout) {
      miniMap.hide();
      chartRenderer.remove(communityLayer);
      return;
    }

    const toPixel = (point) => chart.convertToPixel({ seriesId: 'class-network' }, point);
    const zoom = chart.getModel().getSeriesByIndex(0).coordinateSystem.getZoom();
    const padding = 12 * layout.density * (1 + (zoom - 1) * NODE_SCALE_RATIO) + 4;
    const occupied = [];
    const markers = [...project(chart, layout, lastMetric).values()];
    for (const group of layout.groups) {
      if (!group.hull.length) continue;
      // The outer ring leaves room for the node markers, including one- and two-node communities.
      const points = convexHull(group.hull.map(toPixel).flatMap(([x, y]) =>
        HULL_PADDING_DIRECTIONS.map(([dx, dy]) => [x + dx * padding, y + dy * padding])
      ));
      const xs = points.map(([x]) => x);
      const ys = points.map(([, y]) => y);
      const top = Math.min(...ys), bottom = Math.max(...ys);
      const left = Math.min(...xs), right = Math.max(...xs);
      const selected = group.members.some(n => selectedIds.has(n.id));
      communityLayer.add(new graphic.Polygon({
        name: group.id,
        shape: { points, smooth: .18 },
        style: {
          fill: new graphic.RadialGradient(.5, .5, .64, [
            { offset: 0, color: 'rgba(94,163,244,.14)' },
            { offset: 1, color: 'rgba(78,157,237,.035)' },
          ]),
          stroke: selected ? 'rgba(255,210,152,.57)' : 'rgba(145,197,242,.47)',
          lineWidth: 1, lineJoin: 'round', lineDash: [3, 4],
        },
      }));
      // Place each community name outside its contour without obscuring
      // nearby students. Dense views reveal additional names as they zoom.
      const x = (left + right) / 2, y = (top + bottom) / 2;
      const spot = [[x, top - 9], [x, bottom + 9], [right + 22, y], [left - 22, y]].find(([u, v]) =>
        u > 21 && u < chart.getWidth() - 21 && v > (autoClass ? 35 : 8) && v < chart.getHeight() - 8 &&
        !occupied.some(([a, b]) => Math.abs(u - a) < 45 && Math.abs(v - b) < 17) &&
        !markers.some(p => Math.abs(u - p.px) < 21 + p.size && Math.abs(v - p.py) < 9 + p.size));
      if (!spot) continue;
      occupied.push(spot);
      communityLayer.add(new graphic.Text({
        z: 1,
        style: {
          text: `社区 ${group.id.split(':').at(-1)}`,
          x: spot[0],
          y: spot[1],
          align: 'center',
          verticalAlign: 'middle',
          font: '500 11px "Microsoft YaHei",sans-serif',
          fill: selected ? GOLD : '#a5c2de',
          backgroundColor: 'rgba(10,27,48,.9)',
          borderRadius: 4,
          padding: [2, 5],
        },
        silent: true,
      }));
    }
    chartRenderer.add(communityLayer);
    miniMap.update(layout, selectedIds, resetCamera);
    miniMap.avoid(markers.filter(p => selectedIds.has(p.node.id)));
  }

  chart.on('mouseover', { seriesType: 'graph' }, ({ data, dataType }) => {
    onPreview(dataType === 'edge' ? [data.source, data.target] : [data.id]);
  });
  chart.on('mouseout', { seriesType: 'graph' }, () => onPreview([]));
  chartRenderer.on('globalout', () => onPreview([]));
  chart.on('click', { seriesType: 'graph', dataType: 'node' }, ({ data }) => {
    onSelect([data.id], true);
  });
  chart.on('graphRoam', ({ zoom }) => {
    onPreview([]);
    edgeDraw.stop();
    if (zoom != null) {
      const series = chart.getModel().getSeriesByIndex(0);
      const coordinates = series.coordinateSystem;
      const { min, max } = series.get('scaleLimit');
      const currentZoom = coordinates.getZoom();
      if (currentZoom <= min || currentZoom >= max) {
        // ECharts can compute the center with the requested zoom while the graph
        // on screen already uses the clamped zoom. Recover the center from that graph.
        const { group } = chart.getViewOfSeriesModel(series);
        group.getComputedTransform();
        const viewportCenter = coordinates.dataToPoint(coordinates.getDefaultCenter(), true);
        const center = group.transformCoordToLocal(...viewportCenter);
        coordinates.setCenter(center, chart);
        series.setCenter(center);
      }
    }
    drawCommunityHulls();
    preview([], false);
    viewportChanged();
  });
  chartRenderer.on('click', (event) => {
    if (!event.target) onSelect([]);
  });

  function render(view, temporaryClass = null) {
    if (temporaryClass === null) {
      onPreview([]);
      syncClassPicker(view);
    }
    previewIds = [];
    edgeDraw.stop();
    lastView = view;
    const single = view.selectedIds.size === 1 ? view.selectedIds.values().next().value : null;
    const explicitClass = view.classId;
    const visibleClass = temporaryClass ?? explicitClass ?? previewClass ?? countsByClass.keys().next().value ?? null;
    displayedClass = visibleClass;
    if (previewClass) classPickerInput.value = visibleClass;
    const restoring = temporaryClass && temporaryClass === previewClass;
    const camera = restoring ? savedCamera : null;
    if (!temporaryClass || restoring) savedCamera = null;
    const original = view.nodes.filter((node) => node.classId === visibleClass);
    const scope = `${visibleClass}/${view.communityId ?? ''}/${explicitClass ?? 'auto'}`;
    const ids = new Set(original.map(node => node.id));
    const originalEdges = view.edges.filter(({ source, target }) => ids.has(source) && ids.has(target));
    if (simulation && (scope !== simulation.scope || single !== simulation.id || !ids.has(single))) simulation = null;
    if (simulation && !simulation.before) Object.assign(simulation, simulateRemoval(original, originalEdges, single));
    const nodes = simulation?.nodes ?? original;
    const edges = simulation?.edges ?? originalEdges;
    const scopeLabel = view.communityId ? '社区 ' + view.communityId : '班级 ' + visibleClass;
    updateExperiment(single, original, scopeLabel);
    if (!temporaryClass) brush.refresh(simulation ? '恢复节点后可以框选' : nodes.length ? '' : '请先选择一个班级');
    selectedIds = simulation ? new Set() : view.selectedIds;
    const nextFocus = simulation ? null : single;
    const isNewFocus = nextFocus !== null && nextFocus !== focusedStudentId;
    focusedStudentId = nextFocus;
    document.getElementById('network-encoding').textContent =
      (simulation ? '模拟移除 ' + single + ' · ' : '') + '点越大，' + METRICS[view.metric] + '档位越高。箭头指向被提名者';
    autoClass = explicitClass == null && previewClass === null;

    if (!nodes.length) {
      currentScope = null;
      layout = null;
      const message = visibleClass ? '当前范围内没有学生' : '选择一个班级查看关系';
      chart.setOption({
        title: {
          text: message,
          subtext: visibleClass ? '' : '也可在散点图中点选学生',
          left: 'center',
          top: 'middle',
          textStyle: { color: '#d9ebfc', fontSize: 15, fontWeight: 600 },
          subtextStyle: { color: '#a4bace', fontSize: 13 },
        },
        aria: { enabled: true, label: { description: message } },
      }, { notMerge: true });
      drawCommunityHulls();
      return;
    }

    const isNewScope = scope !== currentScope || layout?.removedId !== (simulation?.id ?? null);
    currentScope = scope;
    const hasSelection = !simulation && (selectedIds.size > 0 || view.selectionSource != null);
    if (isNewScope) {
      const removedId = simulation?.id ?? null;
      layout = { ...networkLayout(original, originalEdges, removedId), removedId };
    }

    const neighbors = new Set();
    const crossCommunityNeighbors = new Set();
    const directions = new Set(edges.map(({ source, target }) => `${source}/${target}`));
    const links = edges.map(({ source, target }) => {
      const sourceSelected = selectedIds.has(source);
      const targetSelected = selectedIds.has(target);
      const isIncident = nextFocus !== null && (sourceSelected || targetSelected);
      const isCrossCommunity = layout.studentsById.get(source).communityId !== layout.studentsById.get(target).communityId;
      const isFocusedCrossEdge = isIncident && isCrossCommunity;
      if (isIncident) {
        const neighbor = sourceSelected ? target : source;
        neighbors.add(neighbor);
        if (isFocusedCrossEdge) crossCommunityNeighbors.add(neighbor);
      }
      const emphasisLevel = isFocusedCrossEdge ? 2 : Number(isIncident || (sourceSelected && targetSelected));
      const isReciprocal = directions.has(`${target}/${source}`);
      return {
        source,
        target,
        emphasisLevel,
        symbolSize: [0, emphasisLevel ? 7 : original.length > 65 ? 4 : 5],
        lineStyle: {
          color: isCrossCommunity ? CROSS_COMMUNITY_EDGE : NEIGHBOR_EDGE,
          opacity: emphasisLevel ? .93 : (hasSelection ? .12 : isCrossCommunity ? .51 : .39),
          width: [1, 1.65, 2.15][emphasisLevel],
          curveness: isReciprocal ? .16 : isCrossCommunity ? .09 : .04,
        },
      };
    });
    links.sort((first, second) => first.emphasisLevel - second.emphasisLevel);

    const focusDescription = nextFocus
      ? `。聚焦学生 ${nextFocus}，当前范围内 ${neighbors.size} 位直接邻居，其中 ${crossCommunityNeighbors.size} 位来自其他社区`
      : '';

    const selectionDescription = previewClass && selectedIds.size ? `。其中 ${countsByClass.get(visibleClass)} 位学生已选中` : '';
    const metricChanged = !isNewScope && lastMetric !== view.metric;
    const animate = !temporaryClass && (isNewScope || metricChanged) && motionOK();
    lastMetric = view.metric;
    const option = {
      animation: animate,
      animationDuration: 360,
      animationEasing: 'cubicOut',
      animationDelay: i => Math.min(170, i * 3),
      animationDurationUpdate: 430,
      animationEasingUpdate: 'cubicInOut',
      title: {
        show: autoClass,
        text: `班级 ${visibleClass}`,
        left: 'center',
        top: 8,
        textStyle: { color: '#dbedff', fontSize: 13, fontWeight: 600 },
      },
      tooltip: {
        trigger: 'item', confine: true, className: 'chart-tooltip', hideDelay: 0,
        backgroundColor: 'rgba(10,28,48,.96)', borderWidth: 1, borderColor: '#43637d', padding: [9, 12],
        textStyle: { color: '#e1f1ff', fontSize: 12, lineHeight: 21 },
        formatter: tooltipFor(view.metric, view.comparisonMetric),
      },
      aria: { enabled: true, label: { description: `班级 ${visibleClass}关系图，${nodes.length} 位学生，${edges.length} 条有向关系${focusDescription}${selectionDescription}` } },
      series: [{
        id: 'class-network',
        type: 'graph',
        layout: 'none',
        ...graphBounds(chart, layout, autoClass),
        ...camera,
        roam: true,
        scaleLimit: { min: 0.7, max: 4 },
        nodeScaleRatio: NODE_SCALE_RATIO,
        symbolSize: (_, { data }) => diameter(data.student, view.metric, layout),
        labelLayout: { hideOverlap: true },
        data: nodes.map((node) => {
          const isSelected = selectedIds.has(node.id);
          const isNeighbor = neighbors.has(node.id);
          const neighborColor = crossCommunityNeighbors.has(node.id) ? CROSS_COMMUNITY_EDGE : NEIGHBOR_EDGE;
          const gap = node.gaps[view.metric];
          const faded = hasSelection && !isSelected && !isNeighbor;
          return {
            id: node.id,
            name: node.id,
            student: node,
            ...layout.positions.get(node.id),
            itemStyle: {
              color: nodeFills[gapCategory(gap)],
              opacity: faded ? (nextFocus ? .47 : .31) : 1,
              borderColor: isSelected ? GOLD : (isNeighbor ? neighborColor : 'rgba(220,240,255,.61)'),
              borderWidth: isSelected ? 2 : (isNeighbor ? 1.6 : .75),
              shadowBlur: isSelected ? 12 : (faded ? 0 : 6),
              shadowColor: isSelected ? 'rgba(255,210,152,.68)' : color.modifyAlpha(CATEGORY_COLORS[gapCategory(gap)], .46),
            },
            label: {
              show: isSelected && selectedIds.size > 1 && selectedIds.size <= 4,
              position: 'top', distance: 4, fontSize: 11, fontWeight: 600,
              color: '#13233c', backgroundColor: GOLD, borderRadius: 4, padding: [2, 4],
            },
          };
        }),
        links,
        edgeSymbol: ['none', 'arrow'],
        emphasis: { scale: false, label: { show: false }, itemStyle: { opacity: 1 }, lineStyle: { opacity: .9 } },
      }],
    };
    chart.setOption(option, { notMerge: isNewScope });
    drawCommunityHulls();
    if (isNewScope && motionOK()) {
      container.getAnimations().forEach(a => a.cancel());
      // Keep the coordinate system stable for the cross-chart overlay.
      container.animate([{ opacity: temporaryClass ? .57 : .28 }, { opacity: 1 }],
        { duration: temporaryClass ? 165 : 390, easing: 'cubic-bezier(.25,.65,.3,1)' });
    }
    // During a metric transition the shared link renderer calls preview()
    // after the new radii settle. Painting immediately would mask the tween.
    if (nextFocus && ids.has(nextFocus) && !(metricChanged && animate)) preview([], isNewFocus);
  }

  return {
    render,
    preview,
    anchors(ids) {
      const points = new Map();
      if (!layout) return points;
      const rect = container.getBoundingClientRect();
      if (!rect.width) return points;
      for (const [id, { px: x, py: y, color, size }] of project(chart, layout, lastMetric, ids)) {
        if (x < 0 || y < 0 || x > chart.getWidth() || y > chart.getHeight()) continue;
        points.set(id, {
          x: rect.left + x * rect.width / chart.getWidth(), y: rect.top + y * rect.height / chart.getHeight(),
          color, r: size,
        });
      }
      return points;
    },
    preferClass(classId) { preferredClass = classId; },
    visibleClass: () => displayedClass,
    manualClass: () => previewClass,
    peekClass,
    onViewportChange(callback) { viewportChanged = callback; },
    resize() {
      if (chart.getWidth() === container.clientWidth && chart.getHeight() === container.clientHeight) return;
      brush.cancel();
      edgeDraw.stop();
      chart.dispatchAction({ type: 'hideTip' });
      chart.resize();
      if (layout) {
        chart.setOption({ series: [{ id: 'class-network', ...graphBounds(chart, layout, autoClass) }] });
        drawCommunityHulls();
        preview(previewIds, false);
      }
    },
  };
}
