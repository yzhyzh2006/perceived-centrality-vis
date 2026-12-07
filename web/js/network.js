import { CATEGORY_COLORS, CATEGORY_LABELS, METRICS, escapeHtml, formatGap, gapCategory } from './presentation.js';

function nodePositions(nodes) {
  const communities = new Map();
  for (const node of nodes) {
    if (!communities.has(node.communityId)) communities.set(node.communityId, []);
    communities.get(node.communityId).push(node);
  }

  const groups = [...communities.entries()].sort(([first], [second]) =>
    first.localeCompare(second, 'zh-CN', { numeric: true })
  );
  const columns = Math.ceil(Math.sqrt(groups.length * 1.25));
  const rows = Math.ceil(groups.length / columns);
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const positions = new Map();

  groups.forEach(([, members], groupIndex) => {
    const row = Math.floor(groupIndex / columns);
    const rowSize = Math.min(columns, groups.length - row * columns);
    const centerX = (groupIndex % columns - (rowSize - 1) / 2) * 2.25;
    const centerY = (row - (rows - 1) / 2) * 2.05;

    // Keep each community together and place higher-indegree members closer to its center.
    members.sort((first, second) => second.indegree - first.indegree || first.id.localeCompare(second.id));
    members.forEach((node, memberIndex) => {
      const radius = 0.235 * Math.sqrt(memberIndex);
      const angle = goldenAngle * memberIndex;
      positions.set(node.id, {
        x: centerX + radius * Math.cos(angle),
        y: centerY + radius * Math.sin(angle),
      });
    });
  });

  return positions;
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
  color: '#172e33',
  backgroundColor: '#fbfdfc',
  borderRadius: 3,
  padding: [2, 4],
};

export function createNetworkView(container, onSelect) {
  const chart = window.echarts.init(container);
  let currentScope = null;
  let selectedIds = new Set();

  chart.on('click', { seriesType: 'graph', dataType: 'node' }, ({ data }) => {
    onSelect(selectedIds.size === 1 && selectedIds.has(data.id) ? [] : [data.id]);
  });
  chart.getZr().on('click', (event) => {
    if (!event.target) onSelect([]);
  });

  function render(view) {
    selectedIds = view.selectedIds;
    const explicitClass = view.classId;
    const selectedClasses = new Set(view.nodes.filter((node) => selectedIds.has(node.id)).map((node) => node.classId));
    const visibleClass = explicitClass ?? (selectedClasses.size === 1 ? selectedClasses.values().next().value : null);
    const nodes = view.nodes.filter((node) => node.classId === visibleClass);

    if (!nodes.length) {
      currentScope = null;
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
      return;
    }

    const scope = `${visibleClass}/${view.communityId ?? ''}/${explicitClass ?? 'auto'}`;
    const isNewScope = scope !== currentScope;
    currentScope = scope;
    const positions = nodePositions(nodes);
    const hasSelection = selectedIds.size > 0 || view.selectionSource === 'comparison';
    const edges = view.edges.filter(({ source, target }) => positions.has(source) && positions.has(target));
    const directions = new Set(edges.map(({ source, target }) => `${source}/${target}`));

    chart.setOption({
      animation: false,
      title: {
        show: explicitClass == null,
        text: `班级 ${visibleClass}`,
        left: 'center',
        top: 8,
        textStyle: { color: '#344f55', fontSize: 13, fontWeight: 600 },
      },
      tooltip: { trigger: 'item', confine: true, formatter: tooltipFor(view.metric, view.comparisonMetric) },
      aria: { enabled: true, label: { description: `班级 ${visibleClass}关系图，${nodes.length} 位学生，${edges.length} 条有向关系` } },
      series: [{
        id: 'class-network',
        type: 'graph',
        layout: 'none',
        left: nodes.length < 8 ? '22%' : 34,
        right: nodes.length < 8 ? '22%' : 34,
        top: explicitClass == null ? 62 : 35,
        bottom: 32,
        roam: true,
        scaleLimit: { min: 0.7, max: 4 },
        data: nodes.map((node) => {
          const isSelected = selectedIds.has(node.id);
          const gap = node.gaps[view.metric];
          return {
            id: node.id,
            name: node.id,
            student: node,
            ...positions.get(node.id),
            symbolSize: 11 + Math.min(10, Math.sqrt(node.indegree) * 2.15) + (isSelected ? 4 : 0),
            itemStyle: {
              color: CATEGORY_COLORS[gapCategory(gap)],
              opacity: hasSelection && !isSelected ? 0.28 : 1,
              borderColor: isSelected ? '#17343c' : '#fff',
              borderWidth: isSelected ? 2.5 : 1,
            },
            label: { ...labelStyle, show: isSelected && selectedIds.size <= 4 },
          };
        }),
        links: edges.map(({ source, target }) => {
          const isIncident = selectedIds.has(source) || selectedIds.has(target);
          return {
            source,
            target,
            lineStyle: {
              color: isIncident ? '#42626b' : '#809499',
              opacity: hasSelection ? (isIncident ? 0.66 : 0.12) : 0.44,
              width: isIncident ? 1.55 : 0.85,
              curveness: directions.has(`${target}/${source}`) ? 0.16 : 0,
            },
          };
        }),
        edgeSymbol: ['none', 'arrow'],
        edgeSymbolSize: [0, 6],
        emphasis: { label: { ...labelStyle, show: true }, itemStyle: { opacity: 1 } },
      }],
    }, { notMerge: isNewScope });
  }

  return {
    render,
    resize() {
      chart.dispatchAction({ type: 'hideTip' });
      chart.resize();
    },
  };
}
