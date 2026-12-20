import { createRectangleBrush } from './rectangleBrush.js';
import { motionOK } from './motion.js';
import {
  CATEGORY_COLORS,
  CATEGORY_LABELS,
  METRICS,
  escapeHtml,
  formatGap,
  gapCategory,
} from './presentation.js';

const STUDENT_SERIES = 'ranked-students';
const AXIS_COLOR = '#576c73';

function rankRegions(_params, api) {
  const [left, bottom] = api.coord([0, 0]);
  const [right, top] = api.coord([11, 11]);
  const [middleX, middleY] = api.coord([5.5, 5.5]);
  const regions = [
    { x: left, y: top, width: middleX - left, height: middleY - top,
      label: '低估自己', tint: 'rgba(35, 105, 155, .09)', color: CATEGORY_COLORS.under, labelX: left + 7, labelY: top + 6 },
    { x: middleX, y: top, width: right - middleX, height: middleY - top,
      label: '自评与实际均较高', tint: 'rgba(29, 185, 195, .08)', color: '#2d686e', labelX: right - 7, labelY: top + 6,
      align: 'right' },
    { x: left, y: middleY, width: middleX - left, height: bottom - middleY,
      label: '自评与实际均较低', tint: 'rgba(82, 112, 119, .07)', color: '#4f636f', labelX: left + 7, labelY: bottom - 6,
      verticalAlign: 'bottom' },
    { x: middleX, y: middleY, width: right - middleX, height: bottom - middleY,
      label: '高估自己', tint: 'rgba(255, 138, 52, .09)', color: CATEGORY_COLORS.over, labelX: right - 7, labelY: bottom - 6,
      align: 'right', verticalAlign: 'bottom' },
  ];
  const boundaryStyle = { stroke: '#99b2bd', lineWidth: 1, lineDash: [3, 3] };
  return {
    type: 'group',
    children: [
      ...regions.map(({ x, y, width, height, tint }) => ({
        type: 'rect', shape: { x, y, width, height }, style: { fill: tint },
      })),
      {
        type: 'line', shape: { x1: middleX, x2: middleX, y1: top, y2: bottom }, style: boundaryStyle,
      },
      {
        type: 'line', shape: { x1: left, x2: right, y1: middleY, y2: middleY }, style: boundaryStyle,
      },
      ...regions.map(({ label, color, labelX, labelY, align = 'left', verticalAlign = 'top' }) => ({
        type: 'text',
        style: {
          text: label, x: labelX, y: labelY, align, verticalAlign, fill: color,
          font: '600 11px sans-serif',
        },
      })),
    ],
  };
}

function rankAxis(name, location, gap) {
  return {
    type: 'value',
    min: 0,
    max: 11,
    interval: 1,
    name,
    nameLocation: location,
    nameGap: gap,
    nameTextStyle: { color: AXIS_COLOR, fontSize: 12, align: location === 'end' ? 'left' : 'center' },
    axisLabel: { color: AXIS_COLOR, formatter: value => value > 0 && value < 11 ? value : '' },
    axisLine: { show: true, lineStyle: { color: '#c7d1cf' } },
    axisTick: { show: false },
    splitLine: { lineStyle: { color: '#e8efee' } },
  };
}

function buildPoints({ nodes, metric, selectedIds, selectionSource }) {
  const rankPairs = new Map();
  for (const node of nodes) {
    const perceived = node.perceivedDecile;
    const actual = node.actualDeciles[metric];
    if (!Number.isFinite(perceived) || !Number.isFinite(actual)) continue;

    const pair = `${perceived}:${actual}`;
    if (!rankPairs.has(pair)) rankPairs.set(pair, []);
    rankPairs.get(pair).push(node);
  }

  const points = [];
  const selectedPoints = [];
  const selectionActive = selectionSource != null || selectedIds.size > 0;
  const pointSize = nodes.length > 200 ? 6.5 : 8.5;
  for (const group of rankPairs.values()) {
    // Open up coincident points within their rank cell without changing the reported ranks.
    const columns = Math.ceil(Math.sqrt(group.length));
    const rows = Math.ceil(group.length / columns);
    const spacing = columns === 1 ? 0 : Math.min(0.4, 0.72 / (columns - 1));
    const diagonalSpacing = group.length === 1 ? 0 : Math.min(0.36, 0.82 / (group.length - 1));
    group.forEach((node, index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      const rowSize = Math.min(columns, group.length - row * columns);
      const selected = selectedIds.has(node.id);
      const actual = node.actualDeciles[metric];
      const onDiagonal = node.perceivedDecile === actual;
      const diagonalOffset = (index - (group.length - 1) / 2) * diagonalSpacing;
      const offsetX = onDiagonal ? diagonalOffset : (column - (rowSize - 1) / 2) * spacing;
      const offsetY = onDiagonal ? diagonalOffset : (row - (rows - 1) / 2) * spacing;
      const point = {
        id: node.id,
        name: node.id,
        node,
        value: [node.perceivedDecile + offsetX, actual + offsetY],
        symbolSize: selected ? pointSize + 5 : pointSize,
        itemStyle: {
          color: CATEGORY_COLORS[gapCategory(node.gaps[metric])],
          opacity: selectionActive && !selected ? 0.21 : 0.94,
          borderColor: selected ? '#14323d' : '#ffffff',
          borderWidth: selected ? 2.1 : 0.7,
          shadowBlur: selected ? 6 : 0,
          shadowColor: 'rgba(24, 51, 59, 0.22)',
        },
        label: { show: selected && selectedIds.size === 1 },
      };
      (selected ? selectedPoints : points).push(point);
    });
  }
  return points.concat(selectedPoints);
}

function rankComparison(point, { metric, comparisonMetric }) {
  if (!point || metric === comparisonMetric) return null;
  const { perceivedDecile, actualDeciles, gaps } = point.node;
  const ranks = [actualDeciles[metric], actualDeciles[comparisonMetric]];
  if (!ranks.every(Number.isFinite)) return null;
  const readings = [metric, comparisonMetric].map((key, index) => ({
    label: `${METRICS[key]} · ${ranks[index]} 档`,
    color: CATEGORY_COLORS[gapCategory(gaps[key])],
  }));
  return { ranks: [perceivedDecile, ...ranks], readings };
}

function drawRankComparison({ coordSys }, api, { ranks: [self, primary, comparison], readings }) {
  const [x, fromY] = api.coord([self, primary]);
  const [, toY] = api.coord([self, comparison]);
  const right = x < coordSys.x + coordSys.width / 2;
  const [first, second] = readings;
  const lineColor = '#195c61';
  const label = (text, color, y) => ({
    type: 'text',
    style: {
      text, x: x + (right ? 13 : -13), y,
      align: right ? 'left' : 'right',
      verticalAlign: 'middle',
      font: '600 11px sans-serif',
      lineHeight: 16,
      fill: color,
      backgroundColor: '#fff',
      borderRadius: 4,
      padding: [2, 5],
    },
  });
  const marker = (y, color, filled) => ({
    type: 'circle',
    shape: { cx: x, cy: y, r: filled ? 5.5 : 6.5 },
    style: { fill: filled ? color : '#fff', stroke: filled ? '#fff' : color, lineWidth: 2 },
  });

  if (primary === comparison) {
    return {
      type: 'group',
      children: [
        marker(fromY, first.color, false),
        { ...marker(fromY, first.color, true), shape: { cx: x, cy: fromY, r: 4 } },
        label(`${first.label}\n${second.label}`, first.color, fromY),
      ],
    };
  }

  const direction = Math.sign(toY - fromY);
  const tail = fromY + direction * 6;
  const tip = toY - direction * 8;
  const line = { x1: x, y1: tail, x2: x, y2: tip };
  const arrow = { points: [[x, tip], [x - 4, tip - direction * 7], [x + 4, tip - direction * 7]] };
  return {
    type: 'group',
    children: [
      { type: 'line', shape: line, style: { stroke: '#fff', lineWidth: 6 } },
      { type: 'line', shape: line, style: { stroke: lineColor, lineWidth: 2.4 } },
      { type: 'polygon', shape: arrow, style: { fill: lineColor } },
      marker(fromY, first.color, true),
      marker(toY, second.color, false),
      label(first.label, first.color, fromY),
      label(second.label, second.color, toY),
    ],
  };
}

function tooltip(node, metric, comparisonMetric) {
  const readings = [metric];
  if (comparisonMetric && comparisonMetric !== metric) readings.push(comparisonMetric);
  const metricRows = readings.map(key => {
    const gap = node.gaps[key];
    const category = gapCategory(gap);
    const reading = node.actualDeciles[key];
    const actual = Number.isFinite(reading) ? `${reading} 档` : '—';
    const difference = Number.isFinite(gap) ? `${CATEGORY_LABELS[category]} ${formatGap(gap)}` : CATEGORY_LABELS[category];
    return `<div style="display:flex;justify-content:space-between;gap:16px;margin-top:4px">
      <span>${METRICS[key]} <strong>${actual}</strong></span>
      <strong style="color:${CATEGORY_COLORS[category]}">${difference}</strong>
    </div>`;
  });
  return `<div style="min-width:160px">
    <div style="display:flex;justify-content:space-between;gap:16px;padding-bottom:5px;margin-bottom:4px;border-bottom:1px solid #dde9e8">
      <strong>学生 ${escapeHtml(node.id)}</strong>
      <span style="color:#526b74">班级 ${escapeHtml(node.classId)}</span>
    </div>
    <div>自评 <strong>${node.perceivedDecile} 档</strong></div>
    ${metricRows.join('')}
  </div>`;
}

export function createScatterView(container, onSelect, onPreview) {
  const chart = window.echarts.init(container);
  let points = [];
  let lastMetric, lastScope;
  const brush = createRectangleBrush(chart, document.getElementById('scatter-brush'), () =>
    points.map(({ id, value }) => {
      // Use the displayed (jittered) point, not the raw decile pair.
      const [x, y] = chart.convertToPixel({ seriesId: STUDENT_SERIES }, value);
      return { id, x, y };
    }), onSelect, onPreview);

  chart.on('mouseover', { seriesId: STUDENT_SERIES }, ({ data }) => {
    if (data?.node) onPreview([data.id]);
  });
  chart.on('mouseout', { seriesId: STUDENT_SERIES }, () => onPreview([]));
  chart.getZr().on('globalout', () => onPreview([]));

  chart.on('click', { seriesId: STUDENT_SERIES }, ({ data }) => {
    if (!data?.node) return;
    onSelect([data.id]);
    chart.dispatchAction({ type: 'hideTip' });
  });

  return {
    anchors(ids) {
      const pointsById = new Map();
      const rect = container.getBoundingClientRect();
      if (!rect.width) return pointsById;
      for (const { id, value, itemStyle, symbolSize } of points) {
        if (ids && !ids.has(id)) continue;
        const [x, y] = chart.convertToPixel({ seriesId: STUDENT_SERIES }, value);
        pointsById.set(id, { x: x + rect.left, y: y + rect.top, color: itemStyle.color, r: symbolSize / 2 });
      }
      return pointsById;
    },
    render(view) {
      const scope = [view.classId, view.communityId].join('/');
      const move = lastScope === scope && lastMetric !== view.metric && motionOK();
      lastScope = scope;
      lastMetric = view.metric;
      points = buildPoints(view);
      brush.refresh(points.length ? '' : '当前范围没有可框选的散点');
      const lastPoint = points.at(-1);
      const selectedPoint = view.selectedIds.size === 1 && view.selectedIds.has(lastPoint?.id) ? lastPoint : null;
      const comparison = rankComparison(selectedPoint, view);
      const chartDescription = `${METRICS[view.metric]}与自评的散点图，共 ${points.length} 位有两项读数的学生。`;
      if (comparison) {
        // Align the focused point to the exact rank instead of its usual jittered position.
        selectedPoint.value = comparison.ranks.slice(0, 2);
        selectedPoint.label.show = false;
      }
      chart.setOption({
        animation: move,
        animationDuration: 0,
        animationDurationUpdate: 430,
        animationEasingUpdate: 'cubicInOut',
        aria: {
          enabled: true,
          label: {
            description: comparison
              ? `${chartDescription}学生 ${selectedPoint.id}，自评 ${comparison.ranks[0]} 档，${comparison.readings.map(({ label }) => label).join('，')}。`
              : chartDescription,
          },
        },
        grid: { left: 44, right: 18, top: 33, bottom: 48 },
        tooltip: {
          trigger: 'item',
          confine: true,
          className: 'chart-tooltip',
          hideDelay: 0,
          backgroundColor: 'rgba(255,255,255,.92)',
          borderColor: '#d6e3e1',
          padding: [8, 11],
          textStyle: { color: '#18333b', fontSize: 12, lineHeight: 20 },
          formatter: ({ data }) => data?.node ? tooltip(data.node, view.metric, view.comparisonMetric) : '',
        },
        xAxis: rankAxis('自评（班内十分位）', 'middle', 28),
        yAxis: rankAxis('实际中心性（班内十分位）', 'end', 12),
        graphic: [{
          id: 'empty-scatter',
          type: 'text',
          left: 'center',
          top: 'middle',
          silent: true,
          invisible: points.length > 0,
          style: { text: '当前范围没有同时具备自评和主指标的学生', fill: AXIS_COLOR, fontSize: 13 },
        }],
        series: [{
          id: STUDENT_SERIES,
          type: 'scatter',
          data: points,
          label: {
            color: '#ffffff', backgroundColor: '#173941', borderRadius: 4, padding: [3, 5],
            fontWeight: 600, fontSize: 11, position: 'top', distance: 7, formatter: '{b}',
          },
          labelLayout: { hideOverlap: true },
          emphasis: { scale: 1.35, itemStyle: { opacity: 1 } },
          markLine: {
            silent: true,
            symbol: 'none',
            label: { show: false },
            lineStyle: { color: '#56777d', type: 'dashed', width: 1.35, opacity: 0.83 },
            data: [[{ coord: [0, 0] }, { coord: [11, 11] }]],
          },
        }, {
          id: 'rank-regions',
          animation: false,
          type: 'custom',
          coordinateSystem: 'cartesian2d',
          renderItem: rankRegions,
          data: [0],
          silent: true,
          tooltip: { show: false },
          z: 0,
        }, {
          id: 'rank-comparison',
          animation: false,
          type: 'custom',
          coordinateSystem: 'cartesian2d',
          renderItem: (params, api) => drawRankComparison(params, api, comparison),
          data: comparison ? [comparison.ranks] : [],
          silent: true,
          tooltip: { show: false },
          z: 5,
        }],
      });
    },
    resize() {
      if (chart.getWidth() === container.clientWidth && chart.getHeight() === container.clientHeight) return;
      brush.cancel();
      chart.dispatchAction({ type: 'hideTip' });
      chart.resize();
    },
  };
}
