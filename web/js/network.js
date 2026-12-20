import { CATEGORY_COLORS, CATEGORY_LABELS, METRICS, escapeHtml, formatGap, gapCategory } from './presentation.js';
import { simulateRemoval } from './networkExperiment.js';
import { createRectangleBrush } from './rectangleBrush.js';
import { createNetworkMap } from './networkMap.js';
import { motionOK } from './motion.js';

const NEIGHBOR_EDGE = '#247d72';
const CROSS_COMMUNITY_EDGE = '#c86425';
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
  const topMargin = autoClass ? 57 : 40;
  const chartPadding = chartWidth < 400 ? 25 : 35;
  const availableWidth = Math.max(1, chartWidth - 2 * chartPadding);
  const availableHeight = Math.max(1, chartHeight - topMargin - 32);
  const maxScale = layout.nodeCount < 6 ? 1.15 : 1.6;
  const { outline } = layout;
  const totalWidth = layout.width + outline.left + outline.right;
  const totalHeight = layout.height + outline.top + outline.bottom;
  // ECharts clips arrowheads using the horizontal scale. Keep both axes at the same scale.
  const scale = Math.min(availableWidth / totalWidth, availableHeight / totalHeight, maxScale);
  return {
    left: chartPadding + (availableWidth - totalWidth * scale) / 2 + outline.left * scale,
    top: topMargin + (availableHeight - totalHeight * scale) / 2 + outline.top * scale,
    width: layout.width * scale,
    height: layout.height * scale,
  };
}

function tooltipFor(metric, comparisonMetric) {
  return ({ data, dataType }) => {
    if (dataType === 'edge') return `${escapeHtml(data.source)} → ${escapeHtml(data.target)}`;

    const node = data.student;
    const gap = node.gaps[metric];
    const crossCommunityRatio = node.crossCommunityNeighborRatio;
    const crossCommunityText = crossCommunityRatio == null ? '—' : `${Math.round(crossCommunityRatio * 100)}%`;
    const comparisonLine = comparisonMetric && comparisonMetric !== metric
      ? `${METRICS[comparisonMetric]}十分位 ${node.actualDeciles[comparisonMetric] ?? '—'}（偏差 ${formatGap(node.gaps[comparisonMetric])}）`
      : '';

    return [
      `<strong>学生 ${escapeHtml(node.id)}</strong>`,
      `班级 ${escapeHtml(node.classId)} · 社区 ${escapeHtml(node.communityId)}`,
      `入度 ${node.indegree} · 跨社区邻居占比 ${crossCommunityText}`,
      `自评十分位 ${node.perceivedDecile ?? '—'}`,
      `${METRICS[metric]}十分位 ${node.actualDeciles[metric] ?? '—'}`,
      `偏差 ${formatGap(gap)} · ${CATEGORY_LABELS[gapCategory(gap)]}`,
      comparisonLine,
    ].filter(Boolean).join('<br>');
  };
}

const labelStyle = {
  position: 'top',
  distance: 5,
  fontSize: 11,
  fontWeight: 600,
  color: '#fff',
  backgroundColor: '#162d40',
  borderRadius: 4,
  padding: [3, 5],
};

function svgElement(name, attributes) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [attribute, value] of Object.entries(attributes)) element.setAttribute(attribute, value);
  return element;
}

function createEdgeDraw(container, chart) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const duration = 580;
  let overlay;
  let removalTimer;

  function stop() {
    window.clearTimeout(removalTimer);
    overlay?.remove();
    overlay = null;
  }

  reducedMotion.addEventListener('change', stop);

  function play(studentId) {
    if (reducedMotion.matches) return;
    const outgoing = [];
    const incoming = [];
    const toPixel = (point) => chart.convertToPixel({ seriesId: 'class-network' }, point);

    // Use the graph's adjusted edge layout so the stroke follows curves and stops at the arrowhead.
    const graph = chart.getModel().getSeriesByIndex(0).getGraph();
    graph.eachEdge((edge) => {
      const leavesStudent = edge.node1.id === studentId;
      if (!leavesStudent && edge.node2.id !== studentId) return;
      const [from, to, control] = edge.getLayout().map(toPixel);
      const length = Math.hypot(from[0] - to[0], from[1] - to[1]);
      if (!Number.isFinite(length) || length < 12) return;
      const d = control ? `M ${from.join(' ')} Q ${control.join(' ')} ${to.join(' ')}` : `M ${from.join(' ')} L ${to.join(' ')}`;
      const color = edge.getModel().get(['lineStyle', 'color']);
      (leavesStudent ? outgoing : incoming).push({ d, length, color });
    });

    outgoing.sort((first, second) => second.length - first.length);
    incoming.sort((first, second) => second.length - first.length);
    const edges = [...outgoing.slice(0, 3), ...incoming.slice(0, 3), ...outgoing.slice(3), ...incoming.slice(3)].slice(0, 6);
    if (!edges.length) return;

    overlay = svgElement('svg', {
      class: 'network-edge-draw',
      'aria-hidden': 'true',
      viewBox: `0 0 ${chart.getWidth()} ${chart.getHeight()}`,
    });
    Object.assign(overlay.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', zIndex: '1', pointerEvents: 'none' });
    for (const { d, color } of edges) {
      const path = svgElement('path', {
        d,
        pathLength: 1,
        fill: 'none',
        stroke: color,
        'stroke-width': 3,
        'stroke-linecap': 'round',
        'stroke-dasharray': '1 1',
        'stroke-dashoffset': 1,
      });
      path.append(
        svgElement('animate', { attributeName: 'stroke-dashoffset', from: 1, to: 0, dur: '450ms', fill: 'freeze' }),
        svgElement('animate', { attributeName: 'opacity', values: '1;1;0', keyTimes: '0;0.72;1', dur: `${duration}ms`, fill: 'freeze' })
      );
      overlay.append(path);
    }
    container.append(overlay);
    removalTimer = window.setTimeout(stop, duration + 30);
  }

  return { play, stop };
}

export function createNetworkView(container, onSelect, onPreview) {
  const { color, graphic, init } = window.echarts;
  const chart = init(container);
  const chartRenderer = chart.getZr();
  const miniMap = createNetworkMap(container, chart);
  const communityLayer = new graphic.Group({ silent: true });
  const nodeFills = Object.fromEntries(Object.entries(CATEGORY_COLORS).map(([category, base]) => [
    category,
    new graphic.RadialGradient(0.32, 0.26, 0.78, [
      { offset: 0, color: color.lerp(0.30, [base, '#fff']) },
      { offset: 0.53, color: base },
      { offset: 1, color: color.lerp(0.21, [base, '#162d40']) },
    ]),
  ]));
  const edgeDraw = createEdgeDraw(container, chart);
  const classPickerInput = document.getElementById('network-class-view');
  const classPicker = classPickerInput.closest('.network-class-picker');
  let previewClass = null;
  let preferredClass = null;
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
  }

  remove.addEventListener('click', () => {
    simulation = simulation ? null : { id: lastView.selectedIds.values().next().value, scope: currentScope };
    render(lastView);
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
    previewClass = classPickerInput.value;
    preferredClass = previewClass;
    render(lastView);
  });

  function syncClassPicker(countsByClass) {
    const showPicker = countsByClass.size > 1;
    classPicker.hidden = !showPicker;
    if (!showPicker) {
      previewClass = null;
      return;
    }

    const classes = [...countsByClass].sort(([firstId, firstCount], [secondId, secondCount]) =>
      secondCount - firstCount || firstId.localeCompare(secondId, 'zh-CN', { numeric: true })
    );
    // Return to the user's class after inspecting an individual or undoing
    // an intersection. The preview never changes the global sample.
    if (countsByClass.has(preferredClass)) previewClass = preferredClass;
    else if (!countsByClass.has(previewClass)) previewClass = classes[0][0];

    const signature = JSON.stringify(classes);
    if (signature !== listedClasses) {
      classPickerInput.replaceChildren(...classes.map(([id, count]) => new Option(`班级 ${id} · 已选 ${count} 人`, id)));
      listedClasses = signature;
    }
    classPickerInput.value = previewClass;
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
    const padding = 12 * (1 + (zoom - 1) * NODE_SCALE_RATIO) + 4;
    for (const group of layout.groups) {
      if (!group.hull.length) continue;
      // The outer ring leaves room for the node markers, including one- and two-node communities.
      const points = convexHull(group.hull.map(toPixel).flatMap(([x, y]) =>
        HULL_PADDING_DIRECTIONS.map(([dx, dy]) => [x + dx * padding, y + dy * padding])
      ));
      const xs = points.map(([x]) => x);
      const minY = Math.min(...points.map(([, y]) => y));
      communityLayer.add(new graphic.Polygon({
        name: group.id,
        shape: { points },
        style: { fill: 'rgba(29, 185, 195, .08)', stroke: '#92bfc2', lineWidth: 1.5, lineJoin: 'round' },
      }));
      communityLayer.add(new graphic.Text({
        z: 1,
        style: {
          text: `社区 ${group.id.split(':').at(-1)}`,
          x: (Math.min(...xs) + Math.max(...xs)) / 2,
          y: minY - 2,
          align: 'center',
          verticalAlign: 'bottom',
          font: '600 10px sans-serif',
          fill: '#386d6c',
          backgroundColor: '#f1f8f7',
          borderRadius: 4,
          padding: [2, 5],
        },
        silent: true,
      }));
    }
    chartRenderer.add(communityLayer);
    miniMap.update(layout, selectedIds, resetCamera);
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
  });
  chartRenderer.on('click', (event) => {
    if (!event.target) onSelect([]);
  });

  function render(view) {
    onPreview([]);
    edgeDraw.stop();
    lastView = view;
    const single = view.selectedIds.size === 1 ? view.selectedIds.values().next().value : null;
    const explicitClass = view.classId;
    const countsByClass = new Map();
    if (explicitClass == null && view.selectedIds.size > 0) {
      for (const { id, classId } of view.nodes) {
        if (view.selectedIds.has(id)) countsByClass.set(classId, (countsByClass.get(classId) ?? 0) + 1);
      }
    }
    syncClassPicker(countsByClass);
    const visibleClass = explicitClass ?? previewClass ?? countsByClass.keys().next().value ?? null;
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
    brush.refresh(simulation ? '恢复节点后可以框选' : nodes.length ? '' : '请先选择一个班级');
    selectedIds = simulation ? new Set() : view.selectedIds;
    const nextFocus = simulation ? null : single;
    const isNewFocus = nextFocus !== null && nextFocus !== focusedStudentId;
    focusedStudentId = nextFocus;
    document.getElementById('network-encoding').textContent =
      (simulation ? '模拟移除 ' + single + ' · ' : '') + '节点越大，' + METRICS[view.metric] + '档位越高。颜色表示自评偏差。';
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
          textStyle: { color: '#344f55', fontSize: 15, fontWeight: 600 },
          subtextStyle: { color: '#567078', fontSize: 13 },
        },
        aria: { enabled: true, label: { description: message } },
      }, { notMerge: true });
      drawCommunityHulls();
      return;
    }

    const isNewScope = scope !== currentScope || layout?.removedId !== (simulation?.id ?? null);
    currentScope = scope;
    const hasSelection = !simulation && view.selectionSource != null;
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
        symbolSize: [0, emphasisLevel ? 9 : 6],
        lineStyle: {
          color: isCrossCommunity ? CROSS_COMMUNITY_EDGE : NEIGHBOR_EDGE,
          opacity: emphasisLevel ? 0.96 : (hasSelection ? 0.08 : 0.24),
          width: [1.05, 2.15, 3.2][emphasisLevel],
          curveness: isFocusedCrossEdge ? 0.22 : (isReciprocal ? 0.13 : 0),
        },
      };
    });
    links.sort((first, second) => first.emphasisLevel - second.emphasisLevel);

    const focusDescription = nextFocus
      ? `。聚焦学生 ${nextFocus}，当前范围内 ${neighbors.size} 位直接邻居，其中 ${crossCommunityNeighbors.size} 位来自其他社区`
      : '';

    const selectionDescription = previewClass === null ? '' : `。其中 ${countsByClass.get(previewClass)} 位学生已选中`;
    const animate = !isNewScope && lastMetric !== view.metric && motionOK();
    lastMetric = view.metric;
    const option = {
      animation: animate,
      animationDurationUpdate: 430,
      animationEasingUpdate: 'cubicInOut',
      title: {
        show: autoClass,
        text: `班级 ${visibleClass}`,
        left: 'center',
        top: 8,
        textStyle: { color: '#162d40', fontSize: 13, fontWeight: 600 },
      },
      tooltip: {
        trigger: 'item', confine: true, className: 'chart-tooltip', hideDelay: 0,
        backgroundColor: 'rgba(255,255,255,.92)', formatter: tooltipFor(view.metric, view.comparisonMetric),
      },
      aria: { enabled: true, label: { description: `班级 ${visibleClass}关系图，${nodes.length} 位学生，${edges.length} 条有向关系${focusDescription}${selectionDescription}` } },
      series: [{
        id: 'class-network',
        type: 'graph',
        layout: 'none',
        ...graphBounds(chart, layout, autoClass),
        roam: true,
        scaleLimit: { min: 0.7, max: 4 },
        nodeScaleRatio: NODE_SCALE_RATIO,
        data: nodes.map((node) => {
          const isSelected = selectedIds.has(node.id);
          const isNeighbor = neighbors.has(node.id);
          const neighborColor = crossCommunityNeighbors.has(node.id) ? CROSS_COMMUNITY_EDGE : NEIGHBOR_EDGE;
          const gap = node.gaps[view.metric];
          const faded = hasSelection && !isSelected && !isNeighbor;
          const rank = node.actualDeciles[view.metric];
          const baseSize = original.length > 65 ? 7 : 9;
          return {
            id: node.id,
            name: node.id,
            student: node,
            ...layout.positions.get(node.id),
            symbolSize: Number.isFinite(rank) ? baseSize + (rank - 1) * 1.25 : 6,
            itemStyle: {
              color: nodeFills[gapCategory(gap)],
              opacity: faded ? 0.22 : 1,
              borderColor: isSelected ? '#162d40' : (isNeighbor ? neighborColor : '#fff'),
              borderWidth: isSelected ? 3 : (isNeighbor ? 2 : 1),
              shadowBlur: isSelected ? 8 : (faded ? 0 : 4),
              shadowColor: 'rgba(35, 87, 137, 0.33)',
            },
            label: { ...labelStyle, show: isSelected && selectedIds.size <= 4 },
          };
        }),
        links,
        edgeSymbol: ['none', 'arrow'],
        emphasis: { label: { ...labelStyle, show: true }, itemStyle: { opacity: 1 }, lineStyle: { opacity: 0.7 } },
      }],
    };
    chart.setOption(option, { notMerge: isNewScope });
    drawCommunityHulls();
    if (isNewScope && motionOK()) {
      container.getAnimations().forEach(a => a.cancel());
      // Keep the coordinate system stable for the cross-chart overlay.
      container.animate([{ opacity: .22 }, { opacity: 1 }],
        { duration: 340, easing: 'cubic-bezier(.25,.65,.3,1)' });
    }
    if (isNewFocus && ids.has(nextFocus)) edgeDraw.play(nextFocus);
  }

  return {
    render,
    anchors(ids) {
      const points = new Map();
      if (!layout) return points;
      const rect = container.getBoundingClientRect();
      if (!rect.width) return points;
      const coord = chart.getModel().getSeriesByIndex(0).coordinateSystem;
      const scale = 1 + (coord.getZoom() - 1) * NODE_SCALE_RATIO;
      for (const [id, pos] of layout.positions) {
        if (id === layout.removedId || (ids && !ids.has(id))) continue;
        const [x, y] = chart.convertToPixel({ seriesId: 'class-network' }, [pos.x, pos.y]);
        if (x < 0 || y < 0 || x > chart.getWidth() || y > chart.getHeight()) continue;
        const node = layout.studentsById.get(id);
        const rank = node.actualDeciles[lastMetric];
        const size = Number.isFinite(rank) ? (layout.nodeCount > 65 ? 7 : 9) + (rank - 1) * 1.25 : 6;
        points.set(id, {
          x: rect.left + x * rect.width / chart.getWidth(), y: rect.top + y * rect.height / chart.getHeight(),
          color: CATEGORY_COLORS[gapCategory(node.gaps[lastMetric])], r: size * scale / 2,
        });
      }
      return points;
    },
    preferClass(classId) { preferredClass = classId; },
    resize() {
      if (chart.getWidth() === container.clientWidth && chart.getHeight() === container.clientHeight) return;
      brush.cancel();
      edgeDraw.stop();
      chart.dispatchAction({ type: 'hideTip' });
      chart.resize();
      if (layout) {
        chart.setOption({ series: [{ id: 'class-network', ...graphBounds(chart, layout, autoClass) }] });
        drawCommunityHulls();
      }
    },
  };
}
