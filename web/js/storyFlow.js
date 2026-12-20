import { countReversals, METRICS, transitionCells } from './presentation.js';

const pairs = [
  ['betweenness', 'eigenvector'],
  ['indegree', 'betweenness'],
  ['indegree', 'eigenvector'],
];
const colors = ['#ff9775', '#9db2c4', '#69beff'];
const percent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 1 });

// The matrix counts from the bottom up. Draw the same groups from the top down.
const topDown = [2, 1, 0];

function layoutFlows(cells, totals, width, height) {
  const margin = width < 460 ? 70 : 84;
  const gap = Math.min(40, height * 0.084);
  const scale = (height - 74 - gap * 2) / Math.max(1, totals);
  const sides = [0, 1].map(side => {
    let y = 52;
    return topDown.map(category => {
      const related = cells.filter(cell => cell.value[1 - side] === category);
      const ids = related.flatMap(cell => cell.studentIds);
      const group = { side, category, ids, y, size: ids.length * scale, offset: y };
      y += group.size + gap;
      return group;
    });
  });

  const bands = [];
  for (const start of sides[0]) {
    for (const end of sides[1]) {
      const cellKey = `${start.category}-${end.category}`;
      const ids = cells[start.category * 3 + end.category].studentIds;
      if (!ids.length) continue;
      const size = ids.length * scale;
      const from = start.offset + size / 2;
      const to = end.offset + size / 2;
      const mid = width / 2;
      const path = `M ${margin} ${from} C ${mid} ${from} ${mid} ${to} ${width - margin} ${to}`;
      const flips = Math.abs(start.category - end.category) === 2;
      bands.push({ start, end, ids, cellKey, path, size, flips, from, to });
      start.offset += size;
      end.offset += size;
    }
  }
  return { bands, sides, margin };
}

function drawChart(svg, cells, eligibleCount, labels, metrics) {
  const { clientWidth: width, clientHeight: height } = svg;
  if (!width || !height) return [];
  const { bands, sides, margin } = layoutFlows(cells, eligibleCount, width, height);
  const options = [];
  function button(item, content) {
    const index = options.push(item) - 1;
    const description = `${item.title}，${item.ids.length} 人`;
    return `<g role="button" tabindex="0" aria-label="${description}" aria-pressed="false" data-flow="${index}">${content}</g>`;
  }

  // Keep each vertical cross-section proportional to the number of students,
  // even where the curves bend sharply.
  function strip({ from, to, size }) {
    const x0 = margin, x1 = width - margin, mid = width / 2;
    const top = from - size / 2, bottom = from + size / 2;
    const topEnd = to - size / 2, bottomEnd = to + size / 2;
    return `M${x0} ${top} C${mid} ${top} ${mid} ${topEnd} ${x1} ${topEnd}
            L${x1} ${bottomEnd} C${mid} ${bottomEnd} ${mid} ${bottom} ${x0} ${bottom} Z`;
  }
  const ribbons = bands.sort((a, b) => Number(a.flips) - Number(b.flips)).map(band => {
    const { start, end, ids, flips, path, from, to } = band;
    const color = colors[start.category];
    const item = { ...band, title: `${labels[start.category]} → ${labels[end.category]}` };
    const fill = flips ? `url(#ribbon-${start.category})` : color;
    let content = `<path class="flow-band${flips ? ' is-reversal' : ''}" d="${strip(band)}" fill="${fill}"/>`;
    if (band.size < 10) content += `<path d="${path}" fill="none" stroke="transparent" stroke-width="10"/>`;
    if (flips) {
      // Place the counts on the source side of the crossing, on the curve.
      const labelX = margin + (width - 2 * margin) * 0.248;
      const labelY = from + (to - from) * 0.104;
      content += `<path class="flow-current" d="${path}" pathLength="100" fill="none"/>
        <g transform="translate(${labelX} ${labelY})">
          <rect x="-23" y="-12" width="46" height="24" rx="6" fill="#0c1d31" stroke="${color}"/>
          <text class="flow-count" fill="${color}" y="4" text-anchor="middle">${ids.length} 人</text>
        </g>`;
    }
    return button(item, content);
  });
  const nodes = sides.flat().map(group => {
    const { side, category, ids, y, size } = group;
    const x = side ? width - margin : margin;
    const inset = width < 460 ? 9 : 14;
    const label = side ? x + inset : x - inset;
    const middle = y + size / 2;
    const categoryName = labels[category];
    const text = `<rect x="${x - 3}" y="${y}" width="6" height="${size}" rx="3" fill="${colors[category]}"/>
      <rect x="${side ? x - 5 : 0}" y="${middle - 21}" width="${margin + 5}" height="42" fill="transparent"/>
      <text x="${label}" text-anchor="${side ? 'start' : 'end'}" y="${middle - 4}" fill="${colors[category]}">${categoryName}
        <tspan x="${label}" dy="20" class="flow-total">${ids.length} 人</tspan>
      </text>`;
    if (!ids.length) return text;
    return button({ ...group, title: `${metrics[side]} · ${categoryName}` }, text);
  });

  svg.innerHTML = `<defs>${[0, 2].map(from => `
    <linearGradient id="ribbon-${from}" x1="0" x2="1" y1="0" y2="0">
      <stop stop-color="${colors[from]}"/><stop offset="1" stop-color="${colors[2 - from]}"/>
    </linearGradient>`).join('')}</defs>
    <text x="${width < 360 ? 0 : margin - 2}" y="23" class="flow-heading">${metrics[0]}</text>
    <text x="${width < 360 ? width : width - margin + 2}" y="23" text-anchor="end" class="flow-heading">${metrics[1]}</text>
    ${ribbons.join('')}${nodes.join('')}`;
  return options;
}

export function mountFlow({ copy, art, dataset, actions, flowSettings }) {
  copy.innerHTML = `
    <p class="story-kicker">指标反转 · 全部班级</p>
    <h2>换个指标，<br>结论会变吗？</h2>
    <p class="story-lede">自评保持不变，换个标准衡量网络位置，低估就可能变成高估。只有两边的偏差方向相反且都达到阈值，才计为反转。</p>
    <div class="flow-stat" aria-live="polite"><strong></strong><span></span></div>
    <div class="flow-controls">
      <label>指标对照
        <select>${pairs.map(([a, b], index) => `<option value="${index}">${METRICS[a]} → ${METRICS[b]}</option>`).join('')}</select>
      </label>
      <label>反转阈值
        <input type="range" min="1" max="9" step="1" value="1">
        <output>1 档</output>
      </label>
    </div>
    <div class="story-actions flow-actions">
      <button type="button" class="story-primary"></button>
      <button type="button" class="story-secondary">三项对照</button>
    </div>`;
  art.innerHTML = `<div class="flow-figure">
    <svg class="flow-chart" role="group" aria-label="偏差判断流向，可点选流带或两侧分组"></svg>
    <div class="flow-summary"><span aria-live="polite"></span><button type="button" hidden>取消选择</button></div>
    <p class="flow-guide">带宽表示人数，亮色交叉带表示反转。点击流带或两侧分组可选中对应学生。</p>
  </div>`;
  const pair = copy.querySelector('select');
  const slider = copy.querySelector('input');
  const explore = copy.querySelector('.story-primary');
  const track = copy.querySelector('.story-secondary');
  const svg = art.querySelector('.flow-chart');
  const summary = art.querySelector('.flow-summary span');
  const clear = art.querySelector('.flow-summary button');
  let settings, reversal, cells, labels;
  let selected = null;
  let options = [];

  function highlight(item) {
    for (const element of svg.querySelectorAll('[data-flow]')) {
      const option = options[Number(element.dataset.flow)];
      const linked = !item || option.ids.some(id => item.ids.includes(id));
      element.classList.toggle('flow-muted', !linked);
      element.classList.toggle('flow-active', item === option);
      element.setAttribute('aria-pressed', String(option === selected));
    }
    if (item) {
      const examples = item.cellKey && ['423', '413'].every(id => item.ids.includes(id));
      const note = examples ? '，包括学生 423 和 413' : '';
      summary.textContent = `${item.title} · ${item.ids.length} 人，占有效样本的 ${percent.format(item.ids.length / reversal.eligibleCount)}${note}`;
    } else {
      summary.textContent = settings.threshold >= 5
        ? '两侧偏差都至少 5 档需要相差 10 档，1–10 档之间最多只差 9 档。'
        : `${cells[6].studentIds.length} 人从低估变为高估，${cells[2].studentIds.length} 人从高估变为低估。`;
    }
  }

  function select(item) {
    selected = item;
    clear.hidden = !item;
    const count = item ? item.ids.length : reversal.count;
    explore.disabled = track.disabled = !count;
    explore.textContent = count ? `在分析页追踪这 ${count} 人` : '当前阈值下无人反转';
    highlight(item);
  }

  function draw() {
    // Hiding the tour during a drill-down gives the SVG a zero-sized viewport.
    if (!svg.clientWidth || !svg.clientHeight) return;
    const names = [METRICS[settings.metric], METRICS[settings.comparisonMetric]];
    options = drawChart(svg, cells, reversal.eligibleCount, labels, names);
    const match = selected && options.find(item => selected.cellKey ? item.cellKey === selected.cellKey
      : item.side === selected.side && item.category === selected.category);
    select(match || null);
  }

  function update() {
    const [metric, comparisonMetric] = pairs[pair.selectedIndex];
    const threshold = slider.valueAsNumber;
    settings = { metric, comparisonMetric, threshold };
    reversal = countReversals(dataset.nodes, settings);
    cells = transitionCells(dataset.nodes, metric, comparisonMetric, threshold);
    labels = ['高估', threshold === 1 ? '一致' : '未达阈值', '低估'];
    copy.querySelector('output').textContent = `${threshold} 档`;
    slider.setAttribute('aria-valuetext', `两项偏差均至少 ${threshold} 档`);
    copy.querySelector('.flow-stat strong').textContent = reversal.eligibleCount
      ? percent.format(reversal.count / reversal.eligibleCount) : '—';
    copy.querySelector('.flow-stat span').textContent = `${reversal.eligibleCount} 人中有 ${reversal.count} 人反转`;
    selected = null;
    draw();
  }

  function findOption(event) {
    const element = event.target.closest('[data-flow]');
    return element ? options[Number(element.dataset.flow)] : null;
  }
  function choose(event) {
    const item = findOption(event);
    select(selected === item ? null : item);
  }

  pair.addEventListener('change', update);
  slider.addEventListener('input', update);
  svg.addEventListener('click', choose);
  svg.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      choose(event);
    }
  });
  svg.addEventListener('pointerover', event => {
    if (event.pointerType !== 'touch') highlight(findOption(event) || selected);
  });
  svg.addEventListener('pointerleave', () => highlight(selected));
  svg.addEventListener('focusin', event => highlight(findOption(event)));
  svg.addEventListener('focusout', () => highlight(selected));
  clear.addEventListener('click', () => select(null));
  const cohort = () => ({
    ...settings, classId: null, mode: 'matrix', cellKey: selected?.cellKey,
    ids: selected ? selected.ids : [...reversal.ids],
  });
  explore.addEventListener('click', () => actions.explore(cohort()));
  track.addEventListener('click', () => {
    actions.rememberFlow({
      index: pair.selectedIndex, threshold: slider.value, key: selected?.cellKey,
      side: selected?.side, category: selected?.category,
    });
    actions.track(cohort());
  });
  if (flowSettings) {
    pair.selectedIndex = flowSettings.index;
    slider.value = flowSettings.threshold;
  }
  update();
  if (flowSettings) {
    const { key, side, category } = flowSettings;
    select(options.find(item => key ? item.cellKey === key : side != null && item.side === side && item.category === category) || null);
    actions.rememberFlow(null);
  }
  const observer = new ResizeObserver(draw);
  observer.observe(svg);
  actions.cue(4, () => select(options.find(item => item.cellKey === '2-0') || null));
  actions.cue(9, () => {
    slider.value = '2';
    update();
  });
  actions.cue(14, () => {
    slider.value = '1';
    pair.selectedIndex = 2;
    update();
  });
  actions.cue(17.5, () => {
    pair.selectedIndex = 0;
    update();
    select(options.find(item => item.cellKey === '2-0') || null);
  });
  return () => observer.disconnect();
}
