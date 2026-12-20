import { countReversals } from './presentation.js';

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

function explanation(stats, threshold) {
  if (!stats.eligible) return '当前选择中没有三项评分都有效的学生。请切换范围或重新选择学生。';
  if (threshold >= 5) return `两边各偏差至少 ${threshold} 档且方向相反，两项实际档位至少相差 ${2 * threshold} 档。1 到 10 档之间最多只差 9 档。`;
  if (!stats.ids.length) return `在三项评分都有效的 ${stats.eligible} 人中，没有学生在任意一组对照中达到当前反转阈值。`;
  return `三项评分齐全的 ${stats.eligible} 人中，${stats.repeated} 人在两组对照中都反转。三个偏差不可能两两反号，所以每人最多计入两组。`;
}

export function mountOverlap({ copy, art, actions, cohort }) {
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
      <p class="overlap-caption">每人只归入一列，亮点表示该组学生在对应的两项指标间反转。点击一列追踪这组学生。</p>
    </div>`;
  const slider = copy.querySelector('input');
  slider.value = String(cohort.threshold ?? 1);
  const headline = copy.querySelector('.overlap-title');
  const detail = copy.querySelector('.overlap-detail');
  const explore = copy.querySelector('.story-primary');
  const reset = copy.querySelector('.overlap-reset');
  const grid = art.querySelector('.overlap-grid');
  const totals = grid.querySelectorAll('.overlap-rows strong');
  let stats, selected;

  const columns = patterns.map((indices, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'overlap-column ' + (indices.length === 2 ? 'overlap-double' : 'overlap-single');
    button.innerHTML = `
      <span class="overlap-space"><span class="overlap-bar"><strong></strong></span></span>
      <span class="overlap-dots">
        ${pairs.map((_, i) => `<i class="${indices.includes(i) ? 'overlap-lit' : ''}"></i>`).join('')}
      </span>`;
    if (indices.length === 2) {
      button.style.setProperty('--start', indices[0]);
      button.style.setProperty('--length', indices[1] - indices[0]);
    }
    button.addEventListener('click', () => select(selected === index ? null : index));
    grid.append(button);
    return button;
  });

  function select(index) {
    selected = index;
    const group = stats.groups[index];
    const ids = group ? group.ids : stats.ids;
    for (const [i, button] of columns.entries()) {
      button.setAttribute('aria-pressed', String(index === i));
      button.classList.toggle('overlap-dim', !!group && index !== i);
    }
    reset.hidden = !group;
    if (group) {
      const examples = ['423', '413'].filter(id => ids.includes(id));
      detail.textContent = `这 ${ids.length} 人${groupName(group.indices)}。` +
        (examples.length ? `其中有学生 ${examples.join(' 和 ')}。` : '');
    } else {
      const first = stats.totals.findIndex(total => total > 0);
      detail.textContent = ids.length
        ? `分析页会保留这 ${ids.length} 人，先显示「${pairs[first].label}」中的 ${stats.totals[first]} 名反转者。`
        : '调整阈值只会重新计算反转，不会改变所选的学生范围。';
    }
    explore.disabled = !ids.length;
    explore.textContent = ids.length ? `在分析页追踪这 ${ids.length} 人` : '当前范围内无人反转';
  }

  function update() {
    const threshold = slider.valueAsNumber;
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
    const peak = Math.max(1, ...groups.map(group => group.ids.length));
    columns.forEach((column, i) => {
      const group = groups[i];
      const size = group.ids.length;
      column.disabled = !size;
      column.setAttribute('aria-label', `${groupName(group.indices)}，${size} 人`);
      column.querySelector('strong').textContent = size;
      column.style.setProperty('--share', size / peak * 100 + '%');
    });
    select(null);
  }

  explore.addEventListener('click', () => {
    const group = stats.groups[selected];
    const first = group ? group.indices[0] : stats.totals.findIndex(total => total > 0);
    if (first < 0) return;
    const { metric, comparisonMetric } = pairs[first];
    actions.explore({ metric, comparisonMetric, threshold: slider.valueAsNumber, ids: group ? group.ids : stats.ids });
  });
  slider.addEventListener('input', update);
  reset.addEventListener('click', () => select(null));
  update();
}
