import { CATEGORY_LABELS, METRICS, escapeHtml, formatGap, gapCategory } from './presentation.js';
import { defaultTrace, groupByGap, traceCohort } from './traceData.js';
import { mountOverlap } from './overlap.js';

const names = { betweenness: '介数', eigenvector: '特征向量', indegree: '入度' };
const colors = { under: '#65bfff', equal: '#79e5ce', over: '#ffa07c' };
const cases = ['423', '413'];
const formatPercent = new Intl.NumberFormat('zh-CN', { style: 'percent', maximumFractionDigits: 1 });

// Keep the vertical scale fixed across all cohorts. Vary the curve's bend
// slightly when several students have exactly the same endpoint values.
function drawAxes(svg, cohort) {
  const { axes, valid } = cohort;
  const w = svg.clientWidth, h = svg.clientHeight;
  if (!w || !h) return;
  const compact = w < 470;
  const start = compact ? 35 : 58, end = w - (compact ? 55 : 92);
  const x = [start, (start + end) / 2, end];
  const y = value => 41 + (9 - value) * (h - 63) / 18;
  const tick = value => value > 0 ? '+' + value : String(value);
  const grid = [9, 6, 3, 0, -3, -6, -9].map(value => `
    <g class="${value === 0 ? 'trace-zero' : ''}">
      <line x1="${start - 6}" x2="${end + 6}" y1="${y(value)}" y2="${y(value)}" />
      <text x="${start - 13}" y="${y(value) + 4}" text-anchor="end">${tick(value)}</text>
    </g>`).join('');
  const guides = axes.map((metric, i) => `
    <g transform="translate(${x[i]},0)">
      <text class="trace-heading" text-anchor="middle" y="19">${compact ? names[metric] : METRICS[metric]}</text>
      <line class="trace-axis" y1="${y(9)}" y2="${y(-9)}"/>
      ${Array.from({ length: 19 }, (_, n) => `<circle cy="${y(9 - n)}" r="1.75" />`).join('')}
    </g>`).join('');
  const paths = valid.map((node, i) => {
    const v = axes.map(axis => node.gaps[axis]);
    const bend = (end - start) * (.14 + .12 * ((i * 17) % 31) / 30);
    let d = `M${x[0]} ${y(v[0])}`;
    for (let j = 1; j <= 2; j++) {
      d += ` C${x[j - 1] + bend} ${y(v[j - 1])} ${x[j] - bend} ${y(v[j])} ${x[j]} ${y(v[j])}`;
    }
    return `<path data-index="${i}" d="${d}"/>`;
  });
  const width = compact ? 46 : 72;
  svg.innerHTML = `
    <rect x="${start}" y="${y(9)}" width="${end - start}" height="${y(0) - y(9)}" fill="#ff956707"/>
    <rect x="${start}" y="${y(0)}" width="${end - start}" height="${y(0) - y(9)}" fill="#57beff08"/>
    <g class="trace-grid">${grid}${guides}
      <text x="${end + 13}" y="${y(9) + 4}" fill="${colors.over}">高估</text>
      <text x="${end + 13}" y="${y(0) + 4}" fill="${colors.equal}">一致</text>
      <text x="${end + 13}" y="${y(-9) + 4}" fill="${colors.under}">低估</text>
    </g>
    <g class="trace-paths">${paths.join('')}</g>
    <g class="trace-focus" pointer-events="none"></g>`;
  const lines = [...svg.querySelectorAll('[data-index]')];
  const foreground = svg.querySelector('.trace-focus');

  return function paint(metric, active, focus, featured) {
    const chosen = active ? new Set(active) : null;
    const alpha = Math.min(.62, 2.35 / Math.sqrt(chosen?.size || valid.length || 1));
    for (const [i, line] of lines.entries()) {
      const node = valid[i], muted = chosen && !chosen.has(node);
      line.setAttribute('stroke', colors[gapCategory(node.gaps[metric])]);
      line.style.opacity = muted ? .035 : focus ? alpha * .34 : alpha;
      line.style.pointerEvents = muted ? 'none' : 'stroke';
    }
    foreground.innerHTML = (focus ? [focus] : featured).map(node => {
      const values = axes.map(axis => node.gaps[axis]);
      const color = colors[gapCategory(node.gaps[metric])];
      const line = lines[valid.indexOf(node)];
      const dots = values.map((value, i) => `
        <circle cx="${x[i]}" cy="${y(value)}" r="8" fill="${color}" opacity=".17"/>
        <circle cx="${x[i]}" cy="${y(value)}" r="4" fill="${color}" stroke="#f5fbff" stroke-width="1.3"/>`).join('');
      const label = compact ? node.id : node.id + '  ' + formatGap(values[2]);
      return `<path class="trace-lit" d="${line.getAttribute('d')}" stroke="${color}" pathLength="1"/>
        ${dots}
        <g transform="translate(${end + 7},${y(values[2])})">
          <rect x="0" y="-12" height="24" width="${width}" fill="#0c2032" stroke="${color}" rx="6"/>
          <text x="${width / 2}" y="4.5" text-anchor="middle" fill="${color}">${escapeHtml(label)}</text>
        </g>`;
    }).join('');
  };
}

function mountPaths(copy, art, cohort, explore) {
  const { valid, nodes, axes } = cohort;
  const initial = axes[2];
  const sample = cases.map(id => valid.find(node => node.id === id)).filter(Boolean);
  const example = valid.length && axes[0] === 'betweenness' && axes[1] === 'eigenvector' &&
    valid.every(n => n.gaps.betweenness < 0 && n.gaps.eigenvector > 0);
  const pair = example && sample.length === 2;
  const missing = nodes.length - valid.length;
  copy.innerHTML = `
    <p class="story-kicker">三项对照 · ${nodes.length} 名学生</p>
    <h2>${pair ? '同样反转，<br>入度也一样吗？' : '换一个指标，<br>谁的判断变了？'}</h2>
    <p class="story-lede">${pair
      ? '这组学生都低估了自己的介数，高估了特征向量中心性。再看收到的提名数，423 低估了 5 档，413 却高估了 2 档。'
      : '沿着一条线看同一个人。自评减去实际档位，正值表示高估，负值表示低估。选择一组学生，查看他们在其他指标上的偏差。'}</p>
    <div class="trace-breakdown">
      <div class="trace-compute">
        <select aria-label="偏差分组指标">${axes.map(m => `<option value="${m}">${METRICS[m]}</option>`).join('')}</select>
        <span>三项均有效 ${valid.length} 人</span>
      </div>
      <div class="trace-bins" role="group" aria-label="按偏差筛选学生"></div>
      <p class="trace-missing">${missing ? `${missing} 人缺少评分，未绘入轨迹。 ` : ''}点选一行筛选，再点还原。</p>
    </div>
    <div class="story-actions"><button type="button" class="story-primary"></button></div>`;
  art.innerHTML = `<div class="trace-figure">
    <svg class="trace-svg" role="img" aria-label="同一学生在三项指标下的自评偏差，单位为档"></svg>
    <div class="trace-tools">
      <div class="trace-quick"></div>
      <select aria-label="查看学生偏差"></select>
    </div>
    <p class="trace-note" aria-live="polite"></p>
  </div>`;
  const byMetric = copy.querySelector('select'), bins = copy.querySelector('.trace-bins');
  const go = copy.querySelector('.story-primary'), lookup = art.querySelector('select');
  const quick = art.querySelector('.trace-quick'), note = art.querySelector('.trace-note');
  const svg = art.querySelector('svg');
  byMetric.value = initial;
  let chosen, pinned, hover, paint, groups, filtered;
  const describe = node => `学生 ${node.id} · 自评 ${node.perceivedDecile} 档 · ${axes.map(m => names[m] + ' ' + formatGap(node.gaps[m])).join('　')}`;

  function show() {
    if (!paint) return;
    const focus = hover || pinned;
    // Keep both labels apart if the user brings in another pair of axes.
    const featured = axes[2] === 'indegree' ? sample.filter(n => filtered.includes(n)) : [];
    paint(byMetric.value, chosen && filtered, focus, featured);
    note.textContent = focus ? describe(focus) : !valid.length ? '这组没有三项评分均有效的学生。'
      : `每条线代表 1 人，纵轴为自评减实际档位。颜色按${METRICS[byMetric.value]}偏差分组。`;
  }

  function pin(node) {
    pinned = node;
    hover = null;
    lookup.value = node?.id || '';
    for (const button of quick.children) button.setAttribute('aria-pressed', String(node?.id === button.value));
    go.textContent = node ? `查看学生 ${node.id}` : `在分析页追踪这 ${filtered.length || nodes.length} 人`;
    show();
  }

  function select(category, preferred) {
    chosen = category;
    filtered = chosen ? groups[chosen] : valid;
    for (const button of bins.children) button.setAttribute('aria-pressed', String(chosen === button.value));
    lookup.replaceChildren(new Option('所有轨迹', ''), ...filtered.map(n => new Option('学生 ' + n.id, n.id)));
    lookup.disabled = !filtered.length;
    quick.replaceChildren();
    for (const node of sample.filter(n => filtered.includes(n))) {
      const button = document.createElement('button');
      button.type = 'button';
      button.value = node.id;
      button.textContent = '学生 ' + node.id;
      button.style.setProperty('--line', colors[gapCategory(node.gaps[byMetric.value])]);
      button.onclick = () => pin(pinned === node ? null : node);
      quick.append(button);
    }
    pin(preferred && filtered.includes(preferred) ? preferred : null);
  }

  function regroup() {
    groups = groupByGap(valid, byMetric.value);
    bins.innerHTML = Object.entries(groups).map(([key, members]) => {
      const fraction = valid.length ? members.length / valid.length : 0;
      return `<button value="${key}" type="button" style="--line:${colors[key]}" ${members.length ? '' : 'disabled'}>
        <span>${CATEGORY_LABELS[key]}</span><i><b style="width:${fraction * 100}%"></b></i>
        <strong>${members.length} 人</strong><span>${valid.length ? formatPercent.format(fraction) : '—'}</span>
      </button>`;
    }).join('');
    select(null, pinned);
  }

  bins.onclick = event => {
    const button = event.target.closest('button');
    if (button) select(chosen === button.value ? null : button.value);
  };
  byMetric.onchange = regroup;
  lookup.onchange = () => pin(filtered.find(n => n.id === lookup.value));
  go.onclick = () => {
    const members = pinned ? [pinned] : filtered.length ? filtered : nodes;
    explore({ ids: members.map(n => n.id), metric: axes[0], comparisonMetric: axes[1], threshold: cohort.threshold });
  };
  const hit = event => valid[event.target.dataset.index];
  svg.onpointermove = event => {
    if (event.pointerType === 'touch' || pinned) return;
    const node = hit(event);
    if (node !== hover) { hover = node; show(); }
  };
  svg.onpointerleave = () => { if (hover) { hover = null; show(); } };
  svg.onclick = event => {
    const node = hit(event);
    pin(node === pinned ? null : node);
  };
  function resize() {
    if (!svg.clientWidth || !svg.clientHeight) return;
    paint = drawAxes(svg, cohort);
    show();
  }
  regroup();
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(svg);
  return { clear: () => observer.disconnect(), pin: id => pin(valid.find(n => n.id === id)) };
}

export function mountTrace({ copy, art, actions, dataset, traceEntry }) {
  let preset = traceEntry || defaultTrace(dataset.nodes);
  if (!preset.ids.length) preset = { ...preset, ids: dataset.nodes.map(n => n.id) };
  const original = traceCohort(dataset.nodes, preset);
  const all = traceCohort(dataset.nodes, preset, true);
  art.innerHTML = `
    <div class="trace-nav">
      <div role="group" aria-label="三项对照方式">
        <button type="button" value="paths">偏差轨迹</button>
        <button type="button" value="overlap">反转重合</button>
      </div>
      <select aria-label="追踪范围">
        <option value="original">选中组 · ${original.nodes.length} 人</option>
        ${original.nodes.length !== all.nodes.length ? `<option value="all">全体 · ${all.nodes.length} 人</option>` : ''}
      </select>
    </div>
    <div class="trace-stage"></div>`;
  const scope = art.querySelector('select');
  const buttons = art.querySelectorAll('.trace-nav button');
  const stage = art.querySelector('.trace-stage');
  let mode = 'paths', paths;
  function change(next) {
    mode = next;
    paths?.clear();
    paths = null;
    const cohort = scope.value === 'all' ? all : original;
    const explore = selection => actions.explore({
      ...selection, classId: cohort.classId, communityId: cohort.communityId, mode: 'matrix',
      source: selection.ids.length === 1 ? 'search' : 'tools',
    });
    for (const button of buttons) button.setAttribute('aria-pressed', String(mode === button.value));
    copy.replaceChildren();
    stage.replaceChildren();
    if (mode === 'paths') paths = mountPaths(copy, stage, cohort, explore);
    else mountOverlap({ copy, art: stage, dataset, actions: { explore }, cohort });
  }
  for (const button of buttons) button.onclick = () => { if (mode !== button.value) change(button.value); };
  scope.onchange = () => change(mode);
  change(mode);
  actions.cue(4, () => paths?.pin('423'));
  actions.cue(8, () => paths?.pin('413'));
  actions.cue(12, () => paths?.pin(null));
  actions.cue(14, () => {
    if (scope.options.length > 1) scope.value = 'all';
    change('overlap');
  });
  return () => paths?.clear();
}
