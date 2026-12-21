import { countReversals } from './presentation.js';
import { motionOK } from './motion.js';

const pairs = [
  { label: '介数 × 特征向量', metric: 'betweenness', comparisonMetric: 'eigenvector' },
  { label: '入度 × 介数', metric: 'indegree', comparisonMetric: 'betweenness' },
  { label: '入度 × 特征向量', metric: 'indegree', comparisonMetric: 'eigenvector' },
];

// Three signed gaps cannot be pairwise opposite. The six non-empty membership
// patterns below therefore partition everyone with at least one reversal.
const patterns = [[0, 1], [0, 2], [1, 2], [0], [1], [2]];

export function overlapGroups(nodes, threshold) {
  const complete = nodes.filter(({ gaps }) =>
    [gaps.indegree, gaps.betweenness, gaps.eigenvector].every(Number.isFinite));
  const sets = pairs.map(pair => countReversals(complete, { ...pair, threshold }).ids);
  const ids = [...new Set(sets.flatMap(set => [...set]))];
  const groups = patterns.map(indices => ({
    indices,
    ids: ids.filter(id => sets.every((set, i) => set.has(id) === indices.includes(i))),
  }));
  const totals = sets.map(set => set.size);
  const occurrences = totals.reduce((sum, size) => sum + size, 0);
  return { ids, groups, totals, occurrences, repeated: occurrences - ids.length, eligible: complete.length };
}

function groupName(indices) {
  const names = indices.map(index => pairs[index].label);
  return names.length === 1 ? '仅在「' + names[0] + '」中反转'
    : '在「' + names.join('」和「') + '」中均反转';
}

// The tallest column changes with both the threshold and the cohort. Label
// guides in people at an integer interval, with zero on the matrix baseline.
function countGuides(peak) {
  if (!peak) return '';
  const power = 10 ** Math.floor(Math.log10(peak / 4));
  const step = Math.max(1, [1, 2, 5, 10].find(n => n * power >= peak / 4) * power);
  let markup = '';
  for (let n = 0; n <= peak; n += step) {
    markup += `<span style="bottom:${100 * n / peak}%"><b>${n}</b></span>`;
  }
  return markup;
}

function explanation(stats, threshold) {
  if (!stats.eligible) return '当前选择中没有三项评分都有效的学生。请切换范围或重新选择学生。';
  if (threshold >= 5) return `两边各偏差至少 ${threshold} 档且方向相反，两项实际档位至少相差 ${2 * threshold} 档。1 到 10 档之间最多只差 9 档。`;
  if (!stats.ids.length) return `在三项评分都有效的 ${stats.eligible} 人中，没有学生在任意一组对照中达到当前反转阈值。`;
  return `三项评分齐全的 ${stats.eligible} 人中，${stats.repeated} 人在两组对照中都反转。三个偏差不可能两两反号，所以每人最多计入两组。`;
}

export function mountOverlap({ copy, art, actions, cohort, state }) {
  copy.innerHTML = `
    <p class="story-kicker">三项对照 · 反转重合</p>
    <h2 class="overlap-title"></h2>
    <p class="story-lede overlap-lede"></p>
    <label class="overlap-range">反转阈值
      <input type="range" min="1" max="9" step="1" aria-label="反转重合阈值">
      <output></output>
    </label>
    <p class="overlap-detail" aria-live="polite"></p>
    <div class="story-actions overlap-actions">
      <button type="button" class="story-primary"></button>
      <button type="button" class="overlap-reset" hidden>取消选择</button>
    </div>`;
  art.innerHTML = `
    <div class="overlap-figure">
      <div class="overlap-grid">
        <span class="overlap-axis">反转人数</span>
        <div class="overlap-heading overlap-double"></div>
        <div class="overlap-heading overlap-single"></div>
        <div class="overlap-rows">${pairs.map(pair =>
          `<div><span>${pair.label}</span><strong></strong></div>`).join('')}
        </div>
        <div class="overlap-guides" aria-hidden="true"></div>
      </div>
      <p class="overlap-caption"></p>
    </div>`;
  const slider = copy.querySelector('input');
  slider.value = String(state.threshold ?? 1);
  const headline = copy.querySelector('.overlap-title');
  const detail = copy.querySelector('.overlap-detail');
  const explore = copy.querySelector('.story-primary');
  const reset = copy.querySelector('.overlap-reset');
  const grid = art.querySelector('.overlap-grid');
  const totals = grid.querySelectorAll('.overlap-rows strong');
  const caption = art.querySelector('.overlap-caption');
  let stats, selected, activeIds, tracked, focusIndex, captionText;

  const columns = patterns.map((indices, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'overlap-column ' + (indices.length === 2 ? 'overlap-double' : 'overlap-single');
    button.style.setProperty('--reach', (index + .5) * 100 + '%');
    button.style.setProperty('--delay', index * 44 + 'ms');
    button.innerHTML = `
      <span class="overlap-space"><span class="overlap-bar">
        <strong></strong><span class="overlap-people" aria-hidden="true"></span>
      </span></span>
      <span class="overlap-dots">
        ${indices.map(i => `<span class="overlap-arm" style="--row:${i}"></span>`).join('')}
        ${pairs.map((_, i) => `<i class="${indices.includes(i) ? 'overlap-lit' : ''}"></i>`).join('')}
      </span>`;
    if (indices.length === 2) {
      button.style.setProperty('--start', indices[0]);
      button.style.setProperty('--length', indices[1] - indices[0]);
    }
    button.addEventListener('click', () => {
      state.pin = null;
      state.selection = selected === index ? null : {
        label: `反转重合第 ${index + 1} 列`, ids: stats.groups[index].ids,
      };
      renderSelection();
    });
    button.onpointerenter = button.onfocus = event => {
      if (!button.disabled && event.pointerType !== 'touch') highlight(index, true);
    };
    button.onpointerleave = button.onblur = () => highlight(focusIndex);
    grid.append(button);
    return button;
  });

  const spaces = columns.map(column => column.querySelector('.overlap-space'));
  const bars = columns.map(column => column.querySelector('.overlap-bar'));
  const people = columns.map(column => column.querySelector('.overlap-people'));

  function highlight(index, preview = false) {
    const group = stats.groups[index];
    for (const [i, column] of columns.entries()) {
      column.classList.toggle('overlap-reading', index === i);
    }
    totals.forEach((cell, i) => {
      cell.parentElement.classList.toggle('overlap-relevant', !!group && group.indices.includes(i));
    });
    grid.classList.toggle('overlap-read-single', group?.indices.length === 1);
    caption.textContent = preview && group ? `${group.ids.length} 人${groupName(group.indices)}。` : captionText;
  }

  function renderSelection() {
    // A transferred selection refers to real students, even when moving the
    // threshold sends them to different columns or out of the chart.
    tracked = state.pin ? new Set([state.pin]) : state.selection && new Set(state.selection.ids);
    activeIds = tracked ? stats.ids.filter(id => tracked.has(id)) : stats.ids;
    selected = null;
    for (const [i, button] of columns.entries()) {
      const group = stats.groups[i], n = group.ids.length;
      const count = tracked ? group.ids.filter(id => tracked.has(id)).length : 0;
      const matches = tracked && count === tracked.size && count === n;
      if (matches) selected = i;
      button.setAttribute('aria-pressed', String(!!matches));
      button.setAttribute('aria-label', `${groupName(group.indices)}，${n} 人` + (tracked ? `，选中 ${count} 人` : ''));
      button.classList.toggle('overlap-dim', !!tracked && !count);
      button.classList.toggle('overlap-linked', count > 0);
      button.querySelector('strong').innerHTML = n + (count && count < n ? `<small>${count}</small>` : '');
      for (const dot of people[i].children) {
        dot.classList.toggle('is-tracked', !!tracked?.has(dot.dataset.id));
      }
    }
    focusIndex = state.pin ? stats.groups.findIndex(group => group.ids.includes(state.pin)) : selected;
    reset.hidden = !tracked;
    const group = stats.groups[focusIndex];
    const partial = tracked && columns.some(button => button.querySelector('small'));
    captionText = partial
      ? '柱内每点 1 人，白点代表选中者，小圆标显示选中人数。下方亮点表示反转组合。'
      : '柱内每点 1 人。下方亮点表示反转组合，点击任一列追踪这批学生。';
    highlight(focusIndex);
    if (state.pin) {
      detail.textContent = group ? `学生 ${state.pin} ${groupName(group.indices)}，位于第 ${focusIndex + 1} 列（共 ${group.ids.length} 人）。`
        : `学生 ${state.pin} 在当前阈值下未反转。降低阈值或切回偏差轨迹可继续查看。`;
    } else if (tracked && !group) {
      detail.textContent = `${state.selection.label}的 ${tracked.size} 人中，有 ${activeIds.length} 人达到当前反转阈值。切回偏差轨迹仍可查看原组。`;
    } else if (group) {
      const examples = ['423', '413'].filter(id => tracked.has(id));
      detail.textContent = `这 ${activeIds.length} 人${groupName(group.indices)}。` +
        (examples.length ? `其中有学生 ${examples.join(' 和 ')}。` : '');
    } else {
      const first = stats.totals.findIndex(total => total > 0);
      detail.textContent = activeIds.length
        ? `分析页会保留这 ${activeIds.length} 人，先显示「${pairs[first].label}」中的 ${stats.totals[first]} 名反转者。`
        : '调整阈值只会重新计算反转，不会改变所选的学生范围。';
    }
    explore.disabled = !activeIds.length;
    explore.textContent = !activeIds.length ? (tracked ? '选中者未反转' : '当前范围内无人反转')
      : state.pin ? `查看学生 ${state.pin}` : `在分析页追踪这 ${activeIds.length} 人`;
  }

  function packDots() {
    const width = bars[0].clientWidth;
    const peak = Math.max(1, ...stats.groups.map(group => group.ids.length));
    const chartHeight = spaces[0].clientHeight;
    if (!width || !chartHeight) return;
    const across = Math.max(1, Math.round(Math.sqrt(width * peak / chartHeight)));
    for (const [i, area] of people.entries()) {
      const n = stats.groups[i].ids.length;
      if (!n) continue;
      const rows = Math.ceil(n / across);
      const step = chartHeight * n / (peak * rows);
      area.style.setProperty('--dot', Math.min(7, .67 * width / across, .7 * step) + 'px');
      for (const [j, dot] of [...area.children].entries()) {
        const row = Math.floor(j / across);
        const rowLength = Math.min(across, n - row * across);
        dot.style.left = (50 + (j % across - (rowLength - 1) / 2) * 100 / across) + '%';
        dot.style.bottom = (row + .5) * 100 / rows + '%';
      }
    }
  }

  function anchors() {
    const map = new Map();
    if (!grid.clientWidth) return map;
    for (const [i, area] of people.entries()) {
      const color = getComputedStyle(columns[i]).color;
      for (const dot of area.children) {
        const id = dot.dataset.id;
        if (tracked && !tracked.has(id)) continue;
        const rect = dot.getBoundingClientRect();
        map.set(id, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, color });
      }
    }
    return map;
  }

  function update() {
    const before = stats && motionOK() && anchors();
    const threshold = slider.valueAsNumber;
    slider.style.setProperty('--fill', (threshold - 1) * 12.5 + '%');
    state.threshold = threshold;
    stats = overlapGroups(cohort.nodes, threshold);
    slider.disabled = !stats.eligible;
    const { ids, groups, occurrences, repeated } = stats;
    const units = `${threshold} 档`;
    copy.querySelector('output').textContent = units;
    slider.setAttribute('aria-valuetext', units);
    headline.innerHTML = ids.length
      ? `${occurrences} 人次反转，<br>涉及 <em>${ids.length}</em> 人`
      : stats.eligible ? `阈值 ${units}，<br>为何是 <em>0</em> 人？` : '缺少完整评分';
    copy.querySelector('.overlap-lede').textContent = explanation(stats, threshold);
    grid.querySelector('.overlap-heading.overlap-double').textContent = `两组 · ${repeated} 人`;
    grid.querySelector('.overlap-heading.overlap-single').textContent = `仅一组 · ${ids.length - repeated} 人`;
    totals.forEach((el, i) => { el.textContent = stats.totals[i]; });
    const peak = Math.max(...groups.map(group => group.ids.length));
    grid.querySelector('.overlap-guides').innerHTML = countGuides(peak);
    columns.forEach((column, i) => {
      const group = groups[i];
      const size = group.ids.length;
      column.disabled = !size;
      column.style.setProperty('--share', peak ? size / peak * 100 + '%' : '0%');
      people[i].replaceChildren(...group.ids.map(id => {
        const dot = document.createElement('i');
        dot.dataset.id = id;
        return dot;
      }));
    });
    renderSelection();
    packDots();
    if (before) actions.move(before, anchors());
  }

  explore.addEventListener('click', () => {
    const ids = new Set(activeIds);
    const first = pairs.findIndex((_, i) => stats.groups.some(group =>
      group.indices.includes(i) && group.ids.some(id => ids.has(id))));
    if (first < 0) return;
    const { metric, comparisonMetric } = pairs[first];
    actions.explore({ metric, comparisonMetric, threshold: slider.valueAsNumber, ids: activeIds });
  });
  slider.addEventListener('input', update);
  reset.addEventListener('click', () => {
    state.selection = state.pin = null;
    renderSelection();
  });
  update();
  const observer = new ResizeObserver(packDots);
  observer.observe(spaces[0]);
  return { anchors, clear: () => observer.disconnect() };
}
