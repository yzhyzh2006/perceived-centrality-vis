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

// Every ribbon spans a cubic Bézier with horizontal tangents at both ends.
// The count labels, arrowheads and departing students use that same curve.
function pointOnBand({ x0, x1, from, to }, t) {
  return {
    x: x0 + (x1 - x0) * (1.5 * t * (1 - t) + t ** 3),
    y: from + (to - from) * t * t * (3 - 2 * t),
  };
}

function placeRibbon(band) {
  const { x0, x1, from, to, size, element } = band;
  const [strip, hit, current, arrow, caps, label] = element.children;
  const mid = (x0 + x1) / 2;
  const line = `M${x0} ${from} C${mid} ${from} ${mid} ${to} ${x1} ${to}`;
  // Keep the vertical width proportional even on the steepest curves.
  const top = from - size / 2, bottom = from + size / 2;
  const topEnd = to - size / 2, bottomEnd = to + size / 2;
  strip.setAttribute('d', `M${x0} ${top} C${mid} ${top} ${mid} ${topEnd} ${x1} ${topEnd}
    L${x1} ${bottomEnd} C${mid} ${bottomEnd} ${mid} ${bottom} ${x0} ${bottom} Z`);
  hit.setAttribute('d', line);
  current.setAttribute('d', line);
  caps.setAttribute('d', `M${x0} ${top}V${bottom} M${x1} ${topEnd}V${bottomEnd}`);
  const tip = pointOnBand(band, .81);
  const ahead = pointOnBand(band, .811);
  const angle = Math.atan2(ahead.y - tip.y, ahead.x - tip.x) * 180 / Math.PI;
  arrow.setAttribute('transform', `translate(${tip.x} ${tip.y}) rotate(${angle})`);
  if (label) {
    const center = pointOnBand(band, .2);
    label.setAttribute('transform', `translate(${center.x} ${center.y})`);
  }
}

function createFlowChart(svg) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const sides = [0, 1].map(side => [0, 1, 2].map(category => ({ side, category })));
  // Keep all nine cells, including empty ones. Their fixed stacking order
  // gives a shrinking or newly appearing ribbon a meaningful zero-width edge.
  const bands = topDown.flatMap(a => topDown.map(b => ({
    start: sides[0][a], end: sides[1][b], cellKey: `${a}-${b}`, index: a * 3 + b,
    flips: Math.abs(a - b) === 2,
  })));
  const options = [];
  function group(item, content) {
    const i = options.push(item) - 1;
    return `<g data-flow="${i}">${content}</g>`;
  }
  const ribbons = [...bands].sort((a, b) => a.flips - b.flips).map(band => {
    const { start, flips } = band;
    const color = colors[start.category];
    const fill = flips ? `url(#ribbon-${start.category})` : color;
    const label = flips ? `<g class="flow-badge">
      <rect x="-25" y="-13" width="50" height="26" rx="7" fill="#0b192d" stroke="${color}"/>
      <text class="flow-count" fill="${color}" y="4.5" text-anchor="middle"></text>
    </g>` : '';
    return group(band, `<path class="flow-band${flips ? ' is-reversal' : ''}" fill="${fill}"/>
      <path fill="none" stroke="transparent" stroke-width="10"/>
      <path class="flow-current" pathLength="100" fill="none"/>
      <path class="flow-arrow" d="M-5 -4L0 0L-5 4"/>
      <path class="flow-caps"/>${label}`);
  });
  const nodes = sides.flat().map(node => {
    const { side, category } = node;
    return group(node, `<rect class="flow-rail" x="-3" width="6" rx="3" fill="${colors[category]}"/>
      <g>
        <rect y="-21" height="42" fill="transparent"/>
        <text y="-4" text-anchor="${side ? 'start' : 'end'}" fill="${colors[category]}"><tspan></tspan><tspan dy="20" class="flow-total"></tspan></text>
      </g>
      <path class="flow-splits"/>`);
  });
  svg.innerHTML = `<defs>${[0, 2].map(from => `
    <linearGradient id="ribbon-${from}" x1="0" x2="1" y1="0" y2="0">
      <stop offset=".45" stop-color="${colors[from]}"/><stop offset=".87" stop-color="${colors[2 - from]}"/>
    </linearGradient>`).join('')}</defs>
    <text y="23" class="flow-heading"></text>
    <text y="23" text-anchor="end" class="flow-heading"></text>
    <g class="flow-direction" aria-hidden="true"><path/><text y="22" text-anchor="middle"/></g>
    <g class="flow-streams">${ribbons.join('')}</g>${nodes.join('')}`;
  const headings = svg.querySelectorAll('.flow-heading');
  const direction = svg.querySelector('.flow-direction');
  const total = direction.querySelector('text');
  svg.querySelectorAll('[data-flow]').forEach(element => {
    options[Number(element.dataset.flow)].element = element;
  });

  let weights, frame;
  function layout() {
    const { clientWidth: width, clientHeight: height } = svg;
    if (!width || !height || !weights) return;
    const margin = width < 460 ? 70 : 84;
    const gap = Math.min(40, height * .084);
    const space = Math.max(0, height - 74 - gap * 2);
    const inset = width < 460 ? 9 : 14;
    const headingInset = width < 425 ? 0 : margin - 2;
    headings[0].setAttribute('x', headingInset);
    headings[1].setAttribute('x', width - headingInset);
    // Direction and denominator are shared by all nine strips. Leave enough
    // space for the two longest metric names, even when the captions swap.
    const left = headingInset + headings[0].textContent.length * 16 + 12;
    const right = width - headingInset - headings[1].textContent.length * 16 - 12;
    const center = (left + right) / 2;
    const showCount = right - left >= 146;
    total.setAttribute('x', center);
    total.style.display = showCount ? '' : 'none';
    direction.querySelector('path').setAttribute('d', right - left < 22 ? '' :
      `M${left} 17${showCount ? ` H${center - 36} M${center + 36} 17` : ''} H${right} m-5 -4 5 4 -5 4`);
    for (const side of [0, 1]) {
      let y = 52;
      for (const category of topDown) {
        const node = sides[side][category];
        const size = space * topDown.reduce((sum, other) =>
          sum + weights[side ? other * 3 + category : category * 3 + other], 0);
        node.offset = y;
        const x = side ? width - margin : margin;
        const [rail, label, splits] = node.element.children;
        node.element.setAttribute('transform', `translate(${x} ${y})`);
        rail.setAttribute('height', size);
        // Only mark real, interior boundaries. The cumulative heights use
        // the same interpolated counts as the strips during a threshold drag.
        let cursor = 0, marks = '';
        for (const other of topDown) {
          const part = weights[side ? other * 3 + category : category * 3 + other] * space;
          if (part > 1 && cursor > 1) marks += `M-3 ${cursor}h6`;
          cursor += part;
        }
        splits.setAttribute('d', marks);
        label.setAttribute('transform', `translate(0 ${size / 2})`);
        const [hit, text] = label.children;
        hit.setAttribute('x', side ? -5 : -margin);
        hit.setAttribute('width', margin + 5);
        text.setAttribute('x', side ? inset : -inset);
        text.lastElementChild.setAttribute('x', side ? inset : -inset);
        y += size + gap;
      }
    }
    for (const band of bands) {
      const size = weights[band.index] * space;
      Object.assign(band, {
        x0: margin, x1: width - margin, size,
        from: band.start.offset + size / 2, to: band.end.offset + size / 2,
      });
      band.start.offset += size;
      band.end.offset += size;
      band.element.style.display = size > 0 ? '' : 'none';
      if (size > 0) placeRibbon(band);
    }
  }

  function update(cells, eligibleCount, labels, metrics) {
    total.textContent = eligibleCount + ' 人';
    for (const [i, heading] of headings.entries()) heading.textContent = metrics[i];
    for (const band of bands) {
      band.ids = cells[band.index].studentIds;
      band.title = `${labels[band.start.category]} → ${labels[band.end.category]}`;
      if (band.flips) band.element.querySelector('.flow-count').textContent = band.ids.length + ' 人';
    }
    for (const node of sides.flat()) {
      const { side, category } = node;
      node.ids = cells.filter(cell => cell.value[1 - side] === category).flatMap(cell => cell.studentIds);
      node.title = metrics[side] + ' · ' + labels[category];
      const [name, total] = node.element.querySelectorAll('tspan');
      name.textContent = labels[category];
      total.textContent = node.ids.length + ' 人';
    }
    for (const { ids, title, element, flips } of options) {
      // Give the two intersecting ribbons a distinct, unambiguous focus target.
      const target = flips ? element.querySelector('.flow-badge') : element;
      target.setAttribute('aria-label', `${title}，${ids.length} 人`);
      element.setAttribute('aria-disabled', String(!ids.length));
      if (ids.length) {
        target.setAttribute('role', 'button');
        target.setAttribute('tabindex', '0');
      } else {
        target.removeAttribute('role');
        target.removeAttribute('tabindex');
      }
    }

    // Only the width fractions move. Labels, hover targets and drill-down
    // memberships always reflect the exact selected threshold, even mid-drag.
    cancelAnimationFrame(frame);
    const target = cells.map(cell => cell.studentIds.length / Math.max(1, eligibleCount));
    const source = weights;
    if (!source || motion.matches) {
      weights = target;
      layout();
      return;
    }
    const start = performance.now();
    function tick(time) {
      const t = motion.matches ? 1 : Math.min(1, Math.max(0, (time - start) / 420));
      weights = t === 1 ? target : target.map((end, i) => end + (source[i] - end) * (1 - t) ** 3);
      layout();
      if (t < 1) frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  }

  function anchors(selected) {
    const result = new Map();
    const { left, top, width, height } = svg.getBoundingClientRect();
    if (!width || !height) return result;
    for (const band of bands) {
      if (selected ? ![band, band.start, band.end].includes(selected) : !band.flips) continue;
      // Evenly distributed across the strip's width, with a deterministic
      // low-discrepancy horizontal offset to avoid all IDs lining up.
      band.ids.forEach((id, i) => {
        const t = .08 + .84 * ((.5 + i * .61803398875) % 1);
        const point = pointOnBand(band, t);
        const dy = ((i + .5) / band.ids.length - .5) * band.size * .9;
        result.set(id, {
          x: left + point.x, y: top + point.y + dy,
          color: colors[band.flips && t >= .5 ? band.end.category : band.start.category],
        });
      });
    }
    return result;
  }

  const observer = new ResizeObserver(layout);
  observer.observe(svg);
  function destroy() {
    observer.disconnect();
    cancelAnimationFrame(frame);
  }
  return { options, update, anchors, destroy };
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
    <p class="flow-guide">带宽表示人数，亮色交叉带表示反转。点选流带或两侧分组，追踪同一批学生。</p>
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
  const chart = createFlowChart(svg);
  const { options } = chart;

  function highlight(item) {
    const ids = item && new Set(item.ids);
    for (const option of options) {
      const { element } = option;
      const linked = !!item && option.ids.some(id => ids.has(id));
      element.classList.toggle('flow-muted', !!item && !linked);
      element.classList.toggle('flow-linked', linked);
      element.classList.toggle('flow-active', item === option);
      const target = option.flips ? element.querySelector('.flow-badge') : element;
      target.setAttribute('aria-pressed', String(option === selected));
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

  function update(event) {
    const [metric, comparisonMetric] = pairs[pair.selectedIndex];
    const threshold = slider.valueAsNumber;
    slider.style.setProperty('--fill', (threshold - 1) * 12.5 + '%');
    settings = { metric, comparisonMetric, threshold };
    reversal = countReversals(dataset.nodes, settings);
    cells = transitionCells(dataset.nodes, metric, comparisonMetric, threshold);
    labels = ['高估', threshold === 1 ? '一致' : '未达阈值', '低估'];
    copy.querySelector('output').textContent = `${threshold} 档`;
    slider.setAttribute('aria-valuetext', `两项偏差均至少 ${threshold} 档`);
    copy.querySelector('.flow-stat strong').textContent = reversal.eligibleCount
      ? percent.format(reversal.count / reversal.eligibleCount) : '—';
    copy.querySelector('.flow-stat span').textContent = `${reversal.eligibleCount} 人中有 ${reversal.count} 人反转`;
    chart.update(cells, reversal.eligibleCount, labels, [METRICS[metric], METRICS[comparisonMetric]]);
    select(event && selected?.ids.length ? selected : null);
  }

  function findOption(event) {
    const element = event.target.closest('[data-flow]');
    const item = element && options[Number(element.dataset.flow)];
    return item?.ids.length ? item : null;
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
  function follow() {
    actions.rememberFlow({
      index: pair.selectedIndex, threshold: slider.value, key: selected?.cellKey,
      side: selected?.side, category: selected?.category,
    });
    actions.track(cohort());
  }
  track.addEventListener('click', follow);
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
  const unmount = chart.destroy;
  unmount.anchors = () => chart.anchors(selected);
  unmount.follow = () => {
    if (!selected) return false;
    follow();
    return true;
  };
  return unmount;
}
