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
    group.forEach((node, index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      const rowSize = Math.min(columns, group.length - row * columns);
      const selected = selectedIds.has(node.id);
      const point = {
        id: node.id,
        name: node.id,
        node,
        value: [
          node.perceivedDecile + (column - (rowSize - 1) / 2) * spacing,
          node.actualDeciles[metric] + (row - (rows - 1) / 2) * spacing,
        ],
        symbolSize: selected ? pointSize + 4 : pointSize,
        itemStyle: {
          color: CATEGORY_COLORS[gapCategory(node.gaps[metric])],
          opacity: selectionActive && !selected ? 0.23 : 0.92,
          borderColor: selected ? '#162e36' : '#ffffff',
          borderWidth: selected ? 1.8 : 0.6,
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
    return `${METRICS[key]} ${node.actualDeciles[key] ?? '—'} 档 · ${CATEGORY_LABELS[category]} ${formatGap(gap)}`;
  });
  return [
    `<strong>学生 ${escapeHtml(node.id)}</strong> · 班级 ${escapeHtml(node.classId)}`,
    `自评 ${node.perceivedDecile} 档`,
    ...metricRows,
  ].join('<br>');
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
        grid: { left: 44, right: 18, top: 29, bottom: 52 },
        tooltip: {
          trigger: 'item',
          confine: true,
          borderColor: '#d6e3e1',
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
          label: { color: '#18333b', fontWeight: 600, fontSize: 11, position: 'top', formatter: '{b}' },
          labelLayout: { hideOverlap: true },
          emphasis: { scale: 1.35, itemStyle: { opacity: 1 } },
          markLine: {
            silent: true,
            symbol: 'none',
            label: { show: false },
            lineStyle: { color: '#899c9e', type: 'dashed', width: 1.25, opacity: 0.9 },
            data: [[{ coord: [0, 0] }, { coord: [11, 11] }]],
          },
        }],
      });
    },
    resize() {
      chart.dispatchAction({ type: 'hideTip' });
      chart.resize();
    },
  };
}
