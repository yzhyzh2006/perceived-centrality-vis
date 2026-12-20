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
const AXIS_COLOR = '#b5cbe0';
const GOLD = '#ffd298';
const GRID = { left: 35, right: 16, top: 39, bottom: 53 };
const SHIFT_MS = 480;

// Keep the four captions outside the observation cells, even at the
// shortest chart height in the three-panel layout.
function rankRegions(_params, api, count) {
  const [left, bottom] = api.coord([0, 0]);
  const [right, top] = api.coord([11, 11]);
  const [middleX, middleY] = api.coord([5.5, 5.5]);
  const [x1, y1] = api.coord([.5, .5]);
  const [x2, y2] = api.coord([10.5, 10.5]);
  const regions = [
    ['低估自己', CATEGORY_COLORS.under, false, false],
    ['自评与实际均高', '#9bc6ce', true, false],
    ['自评与实际均低', '#9cb3cd', false, true],
    ['高估自己', CATEGORY_COLORS.over, true, true],
  ];
  const boundary = { stroke: '#85a6c474', lineWidth: 1, lineDash: [4, 4] };
  const children = [];
  for (const [label, color, rightSide, lower] of regions) {
    const shade = rightSide === lower ? .22 : .085;
    children.push({
      type: 'rect',
      shape: {
        x: rightSide ? middleX : left, y: lower ? middleY : top - 10,
        width: middleX - left, height: middleY - top + 10,
      },
      style: {
        fill: {
          type: 'linear', x: Number(rightSide), y: Number(lower), x2: Number(!rightSide), y2: Number(!lower),
          colorStops: [{ offset: 0, color }, { offset: 1, color: 'rgba(11,25,48,0)' }],
        },
        opacity: shade,
      },
    }, {
      type: 'text',
      style: {
        text: label, x: rightSide ? right - 6 : left + 6, y: lower ? bottom + 2 : top - 2,
        align: rightSide ? 'right' : 'left', verticalAlign: 'middle',
        fill: color, font: '500 11px sans-serif',
      },
    });
  }
  children.push(
    { type: 'line', shape: { x1: middleX, x2: middleX, y1: top - 10, y2: bottom + 10 }, style: boundary },
    { type: 'line', shape: { x1: left, x2: right, y1: middleY, y2: middleY }, style: boundary },
    { type: 'line', shape: { x1, x2, y1, y2 },
      style: { stroke: CATEGORY_COLORS.equal, lineDash: [5, 5], lineWidth: 1.2, opacity: .65 } },
    { type: 'text', style: {
      text: right - left < 240 ? `${count} 人` : `有效评分  ${count} 人`, x: right, y: top - 22,
      align: 'right', verticalAlign: 'bottom', font: '11px sans-serif', fill: '#9eb2ce',
    } },
  );
  return { type: 'group', children };
}

function rankAxis(name, vertical) {
  return {
    type: 'value',
    min: 0, max: 11, interval: 1, name,
    nameLocation: vertical ? 'end' : 'middle',
    nameGap: vertical ? 22 : 34,
    nameTextStyle: { color: AXIS_COLOR, fontSize: 12, align: vertical ? 'left' : 'center' },
    axisLabel: {
      color: '#9db6d2', fontSize: 11, margin: vertical ? 10 : 14,
      formatter: value => value > 0 && value < 11 ? value : '',
    },
    axisLine: { show: false },
    axisTick: { show: false },
    splitLine: { lineStyle: { color: '#829fc32e', type: [1, 3] } },
  };
}

// Pack ties in screen space: the cells can be far wider than they are tall.
// A point never moves more than 0.4 of a decile on either axis.
export function tieOffsets(count, cellW, cellH, diagonal, spacing) {
  if (count === 1) return [[0, 0]];
  if (diagonal) {
    const step = Math.min(.8 / (count - 1), spacing / Math.hypot(cellW, cellH));
    if (step * Math.hypot(cellW, cellH) >= spacing * .75) {
      return Array.from({ length: count }, (_, i) => {
        const d = (i - (count - 1) / 2) * step;
        return [d, d];
      });
    }
  }
  let best;
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const step = Math.min(spacing, .78 * cellW / (cols - 1), .78 * cellH / (rows - 1));
    // For equally spacious layouts choose the more compact one.
    const score = step - .04 * (cols + rows);
    if (!best || score >= best.score) best = { cols, rows, step, score };
  }
  const { cols, rows, step } = best;
  return Array.from({ length: count }, (_, index) => {
    const row = Math.floor(index / cols);
    const rowSize = Math.min(cols, count - row * cols);
    return [
      ((index % cols) - (rowSize - 1) / 2) * step / cellW,
      (row - (rows - 1) / 2) * step / cellH,
    ];
  });
}

export function buildPoints({ nodes, metric, selectedIds, selectionSource }, width, height) {
  const rankPairs = new Map();
  for (const node of nodes) {
    const perceived = node.perceivedDecile;
    const actual = node.actualDeciles[metric];
    if (!Number.isFinite(perceived) || !Number.isFinite(actual)) continue;

    const pair = `${perceived}:${actual}`;
    if (!rankPairs.has(pair)) rankPairs.set(pair, []);
    rankPairs.get(pair).push(node);
  }

  const points = [], selectedPoints = [];
  const selectionActive = selectionSource != null || selectedIds.size > 0;
  const dense = nodes.length > 200;
  const cellW = Math.max(1, (width - GRID.left - GRID.right) / 11);
  const cellH = Math.max(1, (height - GRID.top - GRID.bottom) / 11);
  const baseSize = Math.min(dense ? 6.5 : 9.5, Math.max(6, cellH * .58));
  for (const group of rankPairs.values()) {
    const offsets = tieOffsets(group.length, cellW, cellH, group[0].gaps[metric] === 0, baseSize + 2);
    // Put a single pinned student on the exact intersection. If a classmate
    // occupied that spot, exchange their positions to keep both pickable.
    if (selectedIds.size === 1) {
      const focus = group.findIndex(node => selectedIds.has(node.id));
      if (focus !== -1) {
        const middle = offsets.findIndex(([x, y]) => x === 0 && y === 0);
        if (middle !== -1) offsets[middle] = offsets[focus];
        offsets[focus] = [0, 0];
        if (group.length === 2) {
          const peer = 1 - focus;
          offsets[peer] = offsets[peer].map(axis => Math.max(-.4, Math.min(.4, axis * 2)));
        }
      }
    }
    group.forEach((node, index) => {
      const selected = selectedIds.has(node.id);
      const single = selected && selectedIds.size === 1;
      const [dx, dy] = offsets[index];
      const color = CATEGORY_COLORS[gapCategory(node.gaps[metric])];
      const point = {
        id: node.id,
        name: node.id,
        node,
        value: [node.perceivedDecile + dx, node.actualDeciles[metric] + dy],
        symbolSize: baseSize + (single ? 3 : selected ? dense ? 1 : 1.8 : 0),
        itemStyle: {
          color,
          opacity: selectionActive && !selected ? .22 : dense && !selected ? .84 : .96,
          borderColor: selected ? GOLD : '#0a1d35',
          borderWidth: single ? 1.7 : selected ? 1.1 : .65,
          shadowBlur: selected ? 8 : dense ? 0 : 5,
          shadowColor: color + (selected ? 'a6' : '66'),
        },
      };
      (selected ? selectedPoints : points).push(point);
    });
  }
  return points.concat(selectedPoints);
}

// Mark the exact rank intersection, not the small offset used to separate ties.
// This overlay never participates in ECharts hit-testing or changes the filters.
function createRankGuide(container, chart) {
  const layer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  layer.setAttribute('aria-hidden', 'true');
  layer.classList.add('scatter-guide');
  Object.assign(layer.style, {
    position: 'absolute', inset: '0', width: '100%', height: '100%', zIndex: '4', pointerEvents: 'none',
  });
  container.after(layer);
  let lastKey = '';
  const pixel = value => chart.convertToPixel({ seriesId: STUDENT_SERIES }, value);

  function draw(point, { metric, comparisonMetric }, mode, delay = 0, animate = true) {
    const key = point ? [point.id, ...point.value, metric, comparisonMetric, mode, chart.getWidth(), chart.getHeight()].join('/') : '';
    if (lastKey === key) return;
    lastKey = key;
    layer.replaceChildren();
    if (!point) return;
    const { perceivedDecile: self, actualDeciles, gaps } = point.node;
    const primary = actualDeciles[metric];
    const second = actualDeciles[comparisonMetric];
    const [rankX, rankY] = pixel([self, primary]);
    const [x, y] = pixel(point.value);
    const [left, bottom] = pixel([0, 0]);
    const [right, top] = pixel([11, 11]);
    const ink = '#08182d';
    const accent = mode === 'hover' ? '#d7f3fa' : GOLD;
    const badge = (cx, cy, rank) => `<rect x="${cx - 10}" y="${cy - 7}" width="20" height="14" rx="4" fill="${accent}"/>
      <text x="${cx}" y="${cy}" fill="${ink}">${rank}</text>`;
    let markup = `<path d="M${left - 4} ${rankY}H${rankX}V${bottom + 8}" fill="none" stroke="${accent}" stroke-dasharray="3 4" opacity=".78"/>
      ${badge(left - 16, rankY, primary)}${badge(rankX, bottom + 19, self)}`;
    if (Math.hypot(x - rankX, y - rankY) > 4) {
      markup += `<path d="M${x} ${y}L${rankX} ${rankY}" stroke="${accent}"/><circle cx="${rankX}" cy="${rankY}" r="2" fill="${accent}"/>`;
    }
    if (mode !== 'hover') {
      const compare = metric !== comparisonMetric && Number.isFinite(second);
      // Playback cannot move the underlying dots. Carry the same visual
      // offset to both ends so the length still equals the rank difference.
      const otherY = compare && primary !== second ? pixel([self, second])[1] + (y - rankY) : y;
      const color = key => CATEGORY_COLORS[gapCategory(gaps[key])];
      const compact = right - left < 320;
      // Prefer the left side, clear of the thread going to the network.
      const dir = x - left >= (compact ? 113 : 146) ? -1 : 1;
      const tag = (key, cy) => {
        const name = compact ? METRICS[key].replace('中心性', '') : METRICS[key];
        const width = 11 * name.length + 51;
        const cx = x + dir * (15 + width / 2);
        return `<rect x="${cx - width / 2}" y="${cy - 9}" width="${width}" height="18" rx="4" fill="${ink}" stroke="${color(key)}" stroke-opacity=".4"/>
          <text x="${cx}" y="${cy}" fill="${color(key)}">${name} · ${actualDeciles[key]} 档</text>`;
      };
      const travel = Math.abs(otherY - y);
      const sign = otherY === y ? (y < (top + bottom) / 2 ? 1 : -1) : Math.sign(otherY - y);
      const pad = compare ? Math.max(0, 11 - travel / 2) : 0;
      const shift = Math.max(0, top + 14 - Math.min(y, otherY) + pad)
        - Math.max(0, Math.max(y, otherY) + pad - (bottom - 14));
      markup += tag(metric, y - sign * pad + shift);
      if (compare) {
        // At adjacent ranks there isn't room between the two markers for
        // an arrowhead. Route that short step around their outer edges.
        if (travel > 0) {
          const nearby = travel < 26;
          const ax = nearby ? x - dir * Math.min(14, (right - left) / 16) : x;
          const start = nearby ? y : y + sign * 7;
          const end = nearby ? otherY : otherY - sign * 8;
          const tip = nearby ? x - dir * 7 : ax;
          const path = nearby ? `M${x - dir * 7} ${start}H${ax}V${end}H${tip}` : `M${x} ${start}V${end}`;
          const angle = nearby ? (dir > 0 ? -90 : 90) : sign > 0 ? 0 : 180;
          markup += `<path d="${path}" fill="none" stroke="${ink}" stroke-width="4" stroke-linejoin="round"/>
            <path class="rank-path" d="${path}" pathLength="1" fill="none" stroke="${GOLD}" stroke-width="1.7" stroke-linejoin="round"/>
            <path class="rank-end" transform="translate(${tip} ${end}) rotate(${angle})" d="M0 0L-3 -5H3Z" fill="${GOLD}"/>`;
        }
        markup += `<g class="rank-end"><circle cx="${x}" cy="${otherY}" r="${travel ? 5.5 : 8.5}" fill="${travel ? ink : 'none'}" stroke="${color(comparisonMetric)}" stroke-width="2"/>
          ${tag(comparisonMetric, otherY + sign * pad + shift)}</g>`;
      }
    }
    layer.innerHTML = `<g text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="600">${markup}</g>`;
    if (!animate || !motionOK()) return;
    const timing = { duration: 180, delay, fill: 'backwards', easing: 'ease-out' };
    layer.firstChild.animate([{ opacity: 0 }, { opacity: 1 }], timing);
    layer.querySelector('.rank-path')?.animate([
      { strokeDasharray: '0 1' }, { strokeDasharray: '1 1' },
    ], { ...timing, delay: delay + 75, duration: 315 });
    for (const end of layer.querySelectorAll('.rank-end')) {
      end.animate([{ opacity: 0 }, { opacity: 1 }], { ...timing, delay: delay + 335 });
    }
  }
  return draw;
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
    <div style="display:flex;justify-content:space-between;gap:16px;padding-bottom:5px;margin-bottom:4px;border-bottom:1px solid #45627c">
      <strong>学生 ${escapeHtml(node.id)}</strong>
      <span style="color:#aac3dc">班级 ${escapeHtml(node.classId)}</span>
    </div>
    <div>自评 <strong>${node.perceivedDecile} 档</strong></div>
    ${metricRows.join('')}
  </div>`;
}

export function createScatterView(container, onSelect, onPreview) {
  const chart = window.echarts.init(container);
  const drawGuide = createRankGuide(container, chart);
  let points = [];
  let lastView, pinned;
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
    preview(ids, playback = false) {
      if (!lastView) return;
      const hover = ids.length === 1 && points.find(p => p.id === ids[0]);
      const point = ids.length ? hover : pinned;
      const mode = playback ? 'playback' : pinned === point ? 'selected' : 'hover';
      drawGuide(point, lastView, mode, 0, !!hover);
    },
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
      const move = lastView && lastView.classId === view.classId && lastView.communityId === view.communityId &&
        lastView.metric !== view.metric && motionOK();
      lastView = view;
      points = buildPoints(view, chart.getWidth(), chart.getHeight());
      brush.refresh(points.length ? '' : '当前范围没有可框选的散点');
      const lastPoint = points.at(-1);
      pinned = view.selectedIds.size === 1 && view.selectedIds.has(lastPoint?.id) ? lastPoint : null;
      let description = `${METRICS[view.metric]}与自评的散点图，共 ${points.length} 位有两项读数的学生。重合的点在同一档内错开。`;
      if (pinned) {
        description += `学生 ${pinned.id}，自评 ${pinned.node.perceivedDecile} 档。`;
        for (const key of new Set([view.metric, view.comparisonMetric])) {
          description += `${METRICS[key]} ${pinned.node.actualDeciles[key] ?? '无'} 档。`;
        }
      }
      chart.setOption({
        animation: !!move,
        animationDuration: 0,
        animationDurationUpdate: SHIFT_MS,
        animationEasingUpdate: 'cubicInOut',
        aria: { enabled: true, label: { description } },
        grid: GRID,
        tooltip: {
          trigger: 'item',
          confine: true,
          className: 'chart-tooltip',
          hideDelay: 0,
          backgroundColor: 'rgba(9,25,46,.95)',
          borderColor: '#41657f',
          padding: [8, 11],
          textStyle: { color: '#eaf5ff', fontSize: 12, lineHeight: 20 },
          formatter: ({ data }) => data?.node ? tooltip(data.node, view.metric, view.comparisonMetric) : '',
        },
        xAxis: rankAxis('自评（班内十分位）', false),
        yAxis: rankAxis(`实际 · ${METRICS[view.metric]}（档）`, true),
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
          emphasis: {
            scale: 1.28,
            itemStyle: { opacity: 1, borderColor: '#f1f9ff', borderWidth: 1.3, shadowColor: '#b5e9ff99', shadowBlur: 9 },
          },
        }, {
          id: 'rank-regions',
          animation: false,
          type: 'custom',
          coordinateSystem: 'cartesian2d',
          renderItem: (params, api) => rankRegions(params, api, points.length),
          data: [0],
          silent: true,
          tooltip: { show: false },
          z: 0,
        }],
      });
      drawGuide(pinned, view, 'selected', move ? SHIFT_MS : 0);
    },
    resize() {
      if (chart.getWidth() === container.clientWidth && chart.getHeight() === container.clientHeight) return;
      brush.cancel();
      chart.dispatchAction({ type: 'hideTip' });
      chart.resize();
      if (lastView) this.render(lastView);
    },
  };
}
