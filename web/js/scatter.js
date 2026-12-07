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

function deviationRegions(_params, api) {
  const lowerLeft = api.coord([0, 0]);
  const lowerRight = api.coord([11, 0]);
  const upperLeft = api.coord([0, 11]);
  const upperRight = api.coord([11, 11]);
  return {
    type: 'group',
    children: [
      {
        type: 'polygon',
        shape: { points: [lowerLeft, upperLeft, upperRight] },
        style: { fill: 'rgba(71, 148, 180, 0.08)' },
      },
      {
        type: 'polygon',
        shape: { points: [lowerLeft, lowerRight, upperRight] },
        style: { fill: 'rgba(209, 128, 83, 0.09)' },
      },
      {
        type: 'text',
        style: {
          text: '低估',
          x: upperLeft[0] + 8,
          y: upperLeft[1] + 5,
          fill: CATEGORY_COLORS.under,
          font: '600 11px sans-serif',
        },
      },
      {
        type: 'text',
        style: {
          text: '高估',
          x: lowerRight[0] - 8,
          y: lowerRight[1] - 5,
          align: 'right',
          verticalAlign: 'bottom',
          fill: CATEGORY_COLORS.over,
          font: '600 11px sans-serif',
        },
      },
      {
        type: 'text',
        style: {
          text: '自评＝实际',
          x: upperRight[0] - 10,
          y: upperRight[1] + 5,
          align: 'right',
          fill: '#4a6970',
          font: '11px sans-serif',
        },
      },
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

export function createScatterView(container, onSelect) {
  const chart = window.echarts.init(container);
  let points = [];
  let brushedIds = [];

  function clearBrush() {
    brushedIds = [];
    chart.dispatchAction({ type: 'brush', areas: [] }, { silent: true });
    chart.dispatchAction({
      type: 'takeGlobalCursor',
      key: 'brush',
      brushOption: { brushType: false },
    }, { silent: true });
  }

  chart.on('click', { seriesId: STUDENT_SERIES }, ({ data }) => {
    if (!data?.node) return;
    clearBrush();
    onSelect([data.id]);
  });
  chart.on('brushselected', ({ batch }) => {
    const indices = batch[0]?.selected.find(series => series.seriesId === STUDENT_SERIES)?.dataIndex ?? [];
    brushedIds = indices.map(index => points[index]?.id).filter(id => id !== undefined);
  });
  chart.on('brushend', ({ areas }) => {
    if (!areas.length) return;
    const ids = brushedIds;
    clearBrush();
    onSelect(ids);
  });
  chart.on('brush', ({ command }) => {
    if (command === 'clear') {
      clearBrush();
      onSelect([]);
    }
  });

  return {
    render(view) {
      points = buildPoints(view);
      chart.setOption({
        animation: false,
        aria: {
          enabled: true,
          label: { description: `${METRICS[view.metric]}与自评的散点图，共 ${points.length} 位有两项读数的学生。` },
        },
        grid: { left: 44, right: 18, top: 33, bottom: 48 },
        tooltip: {
          trigger: 'item',
          confine: true,
          borderColor: '#d6e3e1',
          padding: [8, 11],
          textStyle: { color: '#18333b', fontSize: 12, lineHeight: 20 },
          formatter: ({ data }) => data?.node ? tooltip(data.node, view.metric, view.comparisonMetric) : '',
        },
        toolbox: {
          top: 0,
          right: 14,
          itemSize: 15,
          itemGap: 12,
          iconStyle: { borderColor: AXIS_COLOR },
          feature: { brush: { type: ['rect', 'clear'], title: { rect: '矩形框选', clear: '清除选中' } } },
        },
        brush: {
          xAxisIndex: 0,
          seriesIndex: 0,
          transformable: false,
          outOfBrush: { opacity: 0.25 },
          brushStyle: { color: 'rgba(40, 99, 119, 0.14)', borderColor: '#286377', borderWidth: 1 },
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
          id: 'deviation-regions',
          type: 'custom',
          coordinateSystem: 'cartesian2d',
          renderItem: deviationRegions,
          data: [0],
          silent: true,
          tooltip: { show: false },
          z: 0,
        }],
      });
    },
    resize() {
      chart.dispatchAction({ type: 'hideTip' });
      chart.resize();
    },
  };
}
