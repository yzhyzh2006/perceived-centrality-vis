import { CATEGORY_LABELS, METRICS, escapeHtml, formatGap, gapCategory } from './presentation.js';
import { defaultTrace, groupByGap, traceCohort } from './traceData.js';
import { mountOverlap } from './overlap.js';
import { flyStudents, motionOK } from './motion.js';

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
  const start = compact ? 35 : 58, end = w - (compact ? 67 : 92);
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
      ${Array.from({ length: 19 }, (_, n) => {
        const size = n % 3 === 0 ? 4 : 2;
        return `<line class="trace-tick" x1="${-size}" x2="${size}" y1="${y(9 - n)}" y2="${y(9 - n)}"/>`;
      }).join('')}
    </g>`).join('');
  const anchors = new Map();
  const paths = valid.map((node, i) => {
    const v = axes.map(axis => node.gaps[axis]);
    const bend = (end - start) * (.14 + .12 * ((i * 17) % 31) / 30);
    // Sample the first cubic just beyond the axis so tied students have
    // distinct landing points without jittering the actual gap values.
    const t = .07 + .16 * ((i * 11) % 29) / 28;
    const s = t * t * (3 - 2 * t);
    anchors.set(node.id, {
      x: x[0] + (x[1] - x[0]) * s + 3 * t * (1 - t) * (1 - 2 * t) * bend,
      y: y(v[0]) + (y(v[1]) - y(v[0])) * s,
    });
    let d = `M${x[0]} ${y(v[0])}`;
    for (let j = 1; j <= 2; j++) {
      d += ` C${x[j - 1] + bend} ${y(v[j - 1])} ${x[j] - bend} ${y(v[j])} ${x[j]} ${y(v[j])}`;
    }
    return `<path data-index="${i}" d="${d}"/>`;
  });
  const width = compact ? 58 : 76;
  svg.innerHTML = `
    <defs>
      <linearGradient id="trace-zones" x1="0" y1="0" x2="0" y2="1">
        <stop stop-color="${colors.over}" stop-opacity=".105"/>
        <stop offset=".5" stop-color="${colors.equal}" stop-opacity=".015"/>
        <stop offset="1" stop-color="${colors.under}" stop-opacity=".105"/>
      </linearGradient>
    </defs>
    <rect x="${start}" y="${y(9)}" width="${end - start}" height="${y(-9) - y(9)}" fill="url(#trace-zones)"/>
    <g class="trace-grid">${grid}${guides}
      <text data-tick="9" x="${end + 13}" y="${y(9) + 4}" fill="${colors.over}">高估</text>
      <text data-tick="0" x="${end + 13}" y="${y(0) + 4}" fill="${colors.equal}">一致</text>
      <text data-tick="-9" x="${end + 13}" y="${y(-9) + 4}" fill="${colors.under}">低估</text>
    </g>
    <g class="trace-paths">${paths.join('')}</g>
    <g class="trace-focus" pointer-events="none"></g>`;
  const lines = [...svg.querySelectorAll('[data-index]')];
  const foreground = svg.querySelector('.trace-focus');
  let background;

  function paint(metric, active, focus, featured, replay) {
    // Moving from one line to the next only changes the foreground.
    if (!background || background.metric !== metric || background.active !== active || background.focus !== !!focus) {
      background = { metric, active, focus: !!focus };
      const chosen = active ? new Set(active) : null;
      const alpha = Math.min(.62, 2.35 / Math.sqrt(chosen?.size || valid.length || 1));
      const faded = Math.min(.035, .26 / Math.sqrt(valid.length || 1));
      for (const [i, line] of lines.entries()) {
        const node = valid[i], muted = chosen && !chosen.has(node);
        line.setAttribute('stroke', colors[gapCategory(node.gaps[metric])]);
        line.style.opacity = muted ? faded : focus ? alpha * .34 : alpha;
        line.style.pointerEvents = muted ? 'none' : 'stroke';
      }
    }
    const highlighted = focus ? [focus] : featured;
    for (const tick of svg.querySelectorAll('[data-tick]')) {
      const crowded = highlighted.some(n => Math.abs(y(n.gaps[axes[2]]) - y(Number(tick.dataset.tick))) < 22);
      tick.style.opacity = crowded ? 0 : 1;
    }
    foreground.classList.toggle('trace-replay', replay);
    foreground.innerHTML = highlighted.map(node => {
      const values = axes.map(axis => node.gaps[axis]);
      const color = colors[gapCategory(node.gaps[metric])];
      const index = valid.indexOf(node);
      const curve = lines[index].getAttribute('d');
      const dots = values.map((value, i) => {
        // Put the reading on the other side of the departing curve. At the
        // ends of the scale, pull it back inside the plotting area.
        const below = value >= 8 || (value > -8 && values[i + 1] > value);
        const dy = below ? 23 : -23;
        return `<g transform="translate(${x[i]},${y(value)})" style="--arrival:${i * 245}ms">
          <circle class="trace-halo" r="9" fill="${color}" opacity=".22"/>
          <circle r="4.3" fill="${color}" stroke="#f5fbff" stroke-width="1.4"/>
          ${focus && i < 2 ? `<g transform="translate(${i ? 0 : 21},${dy})">
            <g class="trace-value">
              <rect x="-15" y="-10" width="30" height="20" rx="5" fill="#0b1b2e" stroke="${color}" stroke-opacity=".65"/>
              <text y="4" text-anchor="middle" fill="#edf7ff">${formatGap(value)}</text>
            </g>
          </g>` : ''}
        </g>`;
      }).join('');
      return `<path class="trace-underlay" d="${curve}" pathLength="1"/>
        <path class="trace-lit" d="${curve}" stroke="${color}" pathLength="1"/>
        ${replay ? `<path class="trace-spark" d="${curve}" pathLength="1"/>` : ''}
        ${dots}
        <g class="trace-end" data-index="${index}" transform="translate(${end + 7},${y(values[2])})">
          <rect x="0" y="-13" height="26" width="${width}" fill="#0c2032" stroke="${color}" rx="6"/>
          <text x="${width / 2}" y="4.5" text-anchor="middle" fill="#edf7ff">${escapeHtml(node.id)}<tspan dx="6" fill="${color}">${formatGap(values[2])}</tspan></text>
        </g>`;
    }).join('');
  }
  return { paint, anchors };
}

function mountPaths(copy, art, cohort, explore, state) {
  const { valid, nodes, axes } = cohort;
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
      <div class="trace-summary">
        <p class="trace-missing">${missing ? `${missing} 人缺少评分，未绘入轨迹。 ` : ''}<span></span></p>
        <button type="button" class="trace-reset" hidden>清除选择</button>
      </div>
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
  byMetric.value = state.metric;
  const summary = copy.querySelector('.trace-missing span'), reset = copy.querySelector('.trace-reset');
  let chosen, pinned, hover, plot, groups, filtered, preview;
  const describe = node => `学生 ${node.id} · 自评 ${node.perceivedDecile} 档 · ${axes.map(m => names[m] + ' ' + formatGap(node.gaps[m])).join('　')}`;

  function show(replay = false) {
    if (!plot) return;
    const focus = hover || pinned;
    // Keep both labels apart if the user brings in another pair of axes.
    const lit = preview ? groups[preview] : filtered;
    const featured = axes[2] === 'indegree' ? sample.filter(n => lit.includes(n)) : [];
    plot.paint(byMetric.value, lit === valid ? null : lit, focus, featured, replay);
    for (const button of bins.children) {
      button.classList.toggle('trace-current', !!focus && gapCategory(focus.gaps[byMetric.value]) === button.value);
    }
    note.textContent = focus ? describe(focus) : !valid.length ? '这组没有三项评分均有效的学生。'
      : preview ? `${METRICS[byMetric.value]} · ${CATEGORY_LABELS[preview]} ${lit.length} 人，点击分组可保留这些轨迹。`
      : `每条线代表 1 人，纵轴为自评减实际档位。颜色按${METRICS[byMetric.value]}偏差分组。`;
  }

  function pin(node) {
    pinned = node;
    state.pin = node?.id;
    hover = null;
    preview = null;
    lookup.value = node?.id || '';
    for (const button of quick.children) button.setAttribute('aria-pressed', String(node?.id === button.value));
    go.textContent = node ? `查看学生 ${node.id}` : `在分析页追踪这 ${filtered.length || nodes.length} 人`;
    reset.hidden = !node && filtered === valid;
    summary.textContent = node ? `已定位学生 ${node.id}` : filtered !== valid
      ? `${state.selection.label} · ${filtered.length} 人` : '点选一行筛选，再点还原。';
    show(true);
  }

  function select(selection, preferred) {
    state.selection = selection;
    const ids = selection ? new Set(selection.ids) : null;
    filtered = ids ? valid.filter(node => ids.has(node.id)) : valid;
    chosen = ids && Object.keys(groups).find(key =>
      groups[key].length === ids.size && groups[key].every(node => ids.has(node.id)));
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
    state.metric = byMetric.value;
    groups = groupByGap(valid, byMetric.value);
    if (!bins.children.length) bins.innerHTML = Object.keys(groups).map(key =>
      `<button value="${key}" type="button" style="--line:${colors[key]}">
        <span>${CATEGORY_LABELS[key]}</span><i><b></b></i><strong></strong><span></span>
      </button>`).join('');
    for (const button of bins.children) {
      const members = groups[button.value];
      const fraction = valid.length ? members.length / valid.length : 0;
      button.disabled = !members.length;
      button.querySelector('b').style.width = fraction * 100 + '%';
      button.querySelector('strong').textContent = members.length + ' 人';
      button.lastElementChild.textContent = valid.length ? formatPercent.format(fraction) : '—';
    }
    select(state.selection, pinned);
  }

  bins.onclick = event => {
    const button = event.target.closest('button');
    if (!button) return;
    const key = button.value;
    select(chosen === key ? null : {
      label: names[byMetric.value] + CATEGORY_LABELS[key], ids: groups[key].map(n => n.id),
    });
  };
  function previewBin(event) {
    const button = event.target.closest('button');
    if (event.pointerType === 'touch' || !button || button.disabled || pinned || filtered !== valid) return;
    if (preview !== button.value) { preview = button.value; show(); }
  }
  function clearPreview() {
    if (preview) { preview = null; show(); }
  }
  bins.addEventListener('pointerover', previewBin);
  bins.addEventListener('focusin', previewBin);
  bins.addEventListener('pointerleave', clearPreview);
  bins.addEventListener('focusout', clearPreview);
  reset.onclick = () => select(null);
  byMetric.onchange = regroup;
  lookup.onchange = () => pin(filtered.find(n => n.id === lookup.value));
  go.onclick = () => {
    const members = pinned ? [pinned] : filtered.length ? filtered : nodes;
    explore({ ids: members.map(n => n.id), metric: axes[0], comparisonMetric: axes[1], threshold: state.threshold });
  };
  const hit = event => valid[event.target.closest('[data-index]')?.dataset.index];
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
  let width, height;
  function resize() {
    if (!svg.clientWidth || !svg.clientHeight || (width === svg.clientWidth && height === svg.clientHeight)) return;
    width = svg.clientWidth;
    height = svg.clientHeight;
    const first = !plot;
    plot = drawAxes(svg, cohort);
    if (first) svg.querySelector('.trace-paths').classList.add('trace-enter');
    show(first);
  }
  pinned = valid.find(node => node.id === state.pin);
  regroup();
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(svg);
  function anchors() {
    const map = new Map();
    const rect = svg.getBoundingClientRect();
    if (!plot || !rect.width || !rect.height) return map;
    for (const node of pinned ? [pinned] : filtered) {
      const { x, y } = plot.anchors.get(node.id);
      map.set(node.id, { x: rect.left + x, y: rect.top + y, color: colors[gapCategory(node.gaps[byMetric.value])] });
    }
    return map;
  }
  return {
    clear: () => observer.disconnect(), anchors,
    pin: id => pin(valid.find(n => n.id === id)),
  };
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
  let mode = 'paths', panel, cancelFlight;
  const state = { metric: original.axes[2], threshold: original.threshold, selection: null, pin: null };
  function move(before, after) {
    cancelFlight?.();
    cancelFlight = flyStudents(before, after, { duration: 680 });
  }
  function change(next) {
    const switching = !!panel;
    const before = motionOK() && panel?.anchors();
    panel?.clear();
    if (next === mode) {
      // Switching scope explicitly replaces the tracked group.
      state.selection = state.pin = null;
    }
    mode = next;
    const cohort = scope.value === 'all' ? all : original;
    const explore = selection => actions.explore({
      ...selection, classId: cohort.classId, communityId: cohort.communityId, mode: 'matrix',
      source: selection.ids.length === 1 ? 'search' : 'tools',
    });
    for (const button of buttons) button.setAttribute('aria-pressed', String(mode === button.value));
    copy.replaceChildren();
    stage.replaceChildren();
    panel = mode === 'paths'
      ? mountPaths(copy, stage, cohort, explore, state)
      : mountOverlap({ copy, art: stage, actions: { explore, move }, cohort, state });
    if (switching) actions.revealChart();
    if (before) {
      move(before, panel.anchors());
      stage.getAnimations().forEach(animation => animation.cancel());
      stage.animate([{ opacity: .25 }, { opacity: 1 }], { duration: 350, easing: 'ease-out' });
    }
  }
  for (const button of buttons) button.onclick = () => { if (mode !== button.value) change(button.value); };
  scope.onchange = () => change(mode);
  change(mode);
  actions.cue(4, () => panel.pin?.('423'));
  actions.cue(8, () => panel.pin?.('413'));
  actions.cue(12, () => panel.pin?.(null));
  actions.cue(14, () => {
    if (scope.options.length > 1) scope.value = 'all';
    change('overlap');
  });
  function dispose() {
    cancelFlight?.();
    panel?.clear();
  }
  dispose.anchors = () => panel.anchors();
  return dispose;
}
