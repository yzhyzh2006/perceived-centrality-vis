import { CATEGORY_LABELS, METRICS, formatGap, gapCategory } from './presentation.js';
import { communityProfiles, gapSelection, summarizeGaps } from './gapData.js';
import { createGapPlot } from './gapPlot.js';

const labels = { indegree: '入度', betweenness: '介数', eigenvector: '特征向量' };
const fixed = n => Number.isFinite(n) ? n.toFixed(2) : '—';
const signed = n => n > 0 ? '+' + fixed(n) : fixed(n);
const position = n => (n - 1) * 100 / 9 + '%';
const stats = pairs => pairs.map(([label, value, sign]) =>
  `<div><dt>${label}</dt><dd data-sign="${sign || ''}">${value}</dd></div>`).join('');
const pressed = (button, active) => button.setAttribute('aria-pressed', String(active));

export function mountGaps({ copy, art, dataset, actions, gapEntry }) {
  copy.innerHTML = `
    <div aria-live="polite" class="gap-reading">
      <p class="story-kicker"></p>
      <h2></h2>
      <p class="story-lede"></p>
      <dl class="gap-stats"></dl>
      <p class="gap-context"></p>
    </div>
    <div class="story-actions flow-actions">
      <button class="story-primary"></button>
      <button class="story-secondary">追踪三项</button>
    </div>`;
  art.innerHTML = `
    <div class="gap-nav">
      <div role="group" aria-label="偏差拆解方式">
        <button value="gap">偏差分布</button><button value="rank">实际档位</button><button value="pair">社区对照</button>
      </div>
      <div class="gap-settings">
        <select aria-label="偏差拆解班级"></select>
        <select aria-label="偏差拆解指标"></select>
      </div>
    </div>
    <section class="gap-individual" aria-label="档位点阵">
      <div class="gap-legend" role="group" aria-label="按偏差方向选人">
        <button data-sign="under"></button><button data-sign="equal"></button><button data-sign="over"></button>
        <small>每点 1 人</small>
      </div>
      <div class="gap-chart">
        <div class="gap-mean" hidden><span></span></div>
        <div class="gap-columns" role="group" aria-label="选择一列学生"></div>
        <div class="gap-dots" aria-hidden="true"></div>
      </div>
      <p class="gap-axis"></p>
      <div class="gap-picker">
        <div role="group" aria-label="快捷选人">
          <button value="3">相差 ≥ 3 档</button><button value="5">相差 ≥ 5 档</button>
          <button value="middle">实际 2–9 档</button>
        </div>
        <span class="gap-status"></span><button class="gap-clear">清除</button>
      </div>
    </section>
    <section class="gap-pair" aria-label="两个社区的三项中心性" hidden>
      <div class="gap-selectors">
        <label>A<select aria-label="社区 A"></select></label>
        <label>B<select aria-label="社区 B"></select></label>
      </div>
      <div class="gap-key"><span>自评均值</span><span>实际均值</span><small>人数为有效 / 总计</small></div>
      <div class="gap-grid gap-head" aria-hidden="true">
        <span>指标</span><span></span>
        <div>${Array.from({length:10}, (_, i) => `<i>${i + 1}</i>`).join('')}</div>
        <span>自评</span><span>实际</span><span>偏差</span>
      </div>
      <div class="gap-pairs"></div>
      <p class="gap-caption"></p>
    </section>`;
  const get = selector => art.querySelector(selector);
  const [scope, axis] = art.querySelectorAll('.gap-settings select');
  const tabs = art.querySelectorAll('.gap-nav button');
  const picks = art.querySelectorAll('.gap-picker [role="group"] button');
  const directions = art.querySelectorAll('.gap-legend button');
  const pairMenus = [...art.querySelectorAll('.gap-selectors select')];
  const go = copy.querySelector('.story-primary'), track = copy.querySelector('.story-secondary');
  const classIds = dataset.classes.map(c => c.classId);
  let individualClass = classIds.includes('71') ? '71' : classIds[0];
  let pairClass = classIds.includes('6') ? '6' : classIds[0];
  let mode = 'gap', metric = 'eigenvector', active = 0;
  let individualMetric = metric, pairMetric = metric;
  let chosen, profiles, current;
  const plot = createGapPlot(get('.gap-individual'), select);
  scope.add(new Option('全部班级', ''));
  for (const id of classIds) scope.add(new Option(`班级 ${id}`, id));
  for (const [value, label] of Object.entries(labels)) axis.add(new Option(label, value));

  function explain(kicker, heading, text, figures, note) {
    copy.querySelector('.story-kicker').textContent = kicker;
    copy.querySelector('h2').innerHTML = heading;
    copy.querySelector('.story-lede').textContent = text;
    copy.querySelector('.gap-stats').innerHTML = stats(figures);
    copy.querySelector('.gap-context').textContent = note;
  }
  function link(members, label) {
    const ids = members.map(n => n.id);
    const classId = mode === 'pair' ? pairClass : individualClass || null;
    current = {
      ids, classId, metric, comparisonMetric: metric === 'eigenvector' ? 'betweenness' : 'eigenvector',
      threshold: 1, source: 'tools', mode: mode === 'pair' ? 'community' : 'matrix',
    };
    go.textContent = ids.length ? `${label} ${ids.length} 人` : '暂无有效样本';
    go.disabled = track.disabled = !ids.length;
    // Keep only the selection rule and display controls on this history entry.
    // Recompute membership from the original metric after navigating back.
    if (mode === 'pair') pairMetric = metric;
    else individualMetric = metric;
    actions.rememberGaps({
      mode, individualClass, pairClass, individualMetric, pairMetric, active,
      pair: profiles && pairMenus.map(menu => menu.value),
      filter: chosen && { type: chosen.type, value: chosen.value, metric: chosen.metric },
    });
  }
  go.onclick = () => actions.explore(current);
  track.onclick = () => actions.track(current);
  const individuals = () => individualClass ? dataset.nodes.filter(n => n.classId === individualClass) : dataset.nodes;

  function selection(type, value, key) {
    const { valid } = summarizeGaps(individuals(), key);
    const ids = gapSelection(valid, key, type, value);
    const basis = type === 'absolute' ? `相差 ≥ ${value} 档` : type === 'sign' ? CATEGORY_LABELS[value] :
      type === 'middle' ? '实际 2–9 档' : type === 'rank' ? `实际第 ${value} 档` : `偏差 ${formatGap(value)} 档`;
    return ids.size ? { ids, metric: key, type, value, basis: labels[key] + ' · ' + basis } : null;
  }
  function isSelected(type, value) {
    return chosen?.type === type && chosen.metric === metric && chosen.value === value;
  }
  function select(type, value) {
    chosen = !type || isSelected(type, value) ? null : selection(type, value, metric);
    drawIndividuals();
  }

  function drawIndividuals() {
    const nodes = individuals();
    const all = summarizeGaps(nodes, metric);
    const s = chosen ? summarizeGaps(all.valid.filter(n => chosen.ids.has(n.id)), metric) : all;
    const n = s.valid.length;
    const byRank = mode === 'rank';
    const scopeName = individualClass ? '班级 ' + individualClass : '全部班级';
    const middle = isSelected('middle');
    const title = middle ? '去掉两端，<br>结论还成立吗？'
      : chosen ? (chosen.metric !== metric ? '同一批人，<br>换个指标再看。' : '选中的人，<br>偏差有多大？')
      : byRank ? '实际位置不同，<br>判断有何差异？'
      : s.signed === 0 ? '平均偏差为零，<br>大家都看准了吗？' : '平均偏差能代表<br>每个人吗？';
    const summary = n ? `按${labels[metric]}看，${chosen ? '选中的 ' : ''}${n} 人中有 ${s.under} 人低估，${s.over} 人高估，${s.equal} 人的自评与实际档位一致。` : '当前范围没有可计算的偏差。';
    const note = middle
      ? `去掉实际第 1 和第 10 档的 ${all.valid.length - n} 人，平均偏差从 ${signed(all.signed)} 档变为 ${signed(s.signed)} 档。`
      : chosen && chosen.metric !== metric
      ? `选人条件为${chosen.basis}。点亮的圆点仍代表原来的 ${chosen.ids.size} 人。`
      : byRank ? '第 1 档无法再低估，第 10 档无法再高估。两端的偏差方向受量表上下限约束。'
      : '正负偏差会相互抵消。先取绝对值再平均，就能看出每人平均相差几档。';
    explain(`${scopeName} · ${all.valid.length} / ${nodes.length} 人有效`, title, summary, [
      ['平均偏差 / 档', signed(s.signed)], ['平均绝对偏差 / 档', fixed(s.absolute)],
    ], note);
    for (const button of directions) {
      const key = button.dataset.sign;
      button.textContent = `${CATEGORY_LABELS[key]} ${all[key]}`;
      button.disabled = !all[key];
      pressed(button, isSelected('sign', key));
    }
    get('.gap-legend small').textContent = chosen ? `共 ${all.valid.length} 人` : '每点 1 人';
    // Bar centres, not their outer edges, represent integer scores.
    const guide = get('.gap-mean');
    guide.hidden = !n;
    if (n) {
      const fraction = byRank ? (s.actual - .5) / 10 : (s.signed + 9.5) / 19;
      const value = byRank ? '实际均值 ' + fixed(s.actual) : '平均偏差 ' + signed(s.signed);
      guide.style.setProperty('--mean', fraction * 100 + '%');
      guide.firstElementChild.textContent = (chosen ? '选中组 · ' : '') + value + ' 档';
    }
    plot.draw(all.valid, metric, byRank, chosen?.ids);
    for (const pick of picks) {
      const args = pick.value === 'middle' ? ['middle'] : ['absolute', Number(pick.value)];
      pick.disabled = !gapSelection(all.valid, metric, ...args).size;
      pressed(pick, isSelected(...args));
      pick.onclick = () => select(...args);
    }
    get('.gap-clear').hidden = !chosen;
    get('.gap-status').textContent = chosen
      ? `${chosen.basis} · ${n} 人 (${(100 * n / all.valid.length).toFixed(1)}%)` : '点选一列，再换指标追踪';
    link(s.valid, '联动查看');
  }

  function setupPair() {
    profiles = communityProfiles(dataset.nodes, pairClass);
    for (const [index, menu] of pairMenus.entries()) {
      menu.replaceChildren();
      for (const group of profiles) {
        const n = group.valid.length;
        const flag = !n ? ' · 无自评' : n < 5 ? ' · 小样本' : '';
        menu.add(new Option(`社区 ${group.number}  ·  ${n}/${group.total} 人${flag}`, group.id));
      }
      menu.selectedIndex = index;
    }
    active = 0;
  }

  function drawPair() {
    if (!profiles) setupPair();
    const pair = pairMenus.map(menu => profiles[menu.selectedIndex]);
    for (const [index, menu] of pairMenus.entries()) {
      for (const [i, option] of [...menu.options].entries()) {
        option.disabled = !profiles[i].valid.length || profiles[i] === pair[1 - index];
      }
    }
    const [a, b] = pair;
    const left = a.scores[metric], right = b.scores[metric];
    const selected = pair[active];
    const diff = Math.abs(left.signed - right.signed);
    const similar = Math.abs(left.self - right.self) <= .1;
    const opposite = left.signed * right.signed < 0;
    const small = pair.some(g => g.valid.length < 5);
    const text = `社区 ${a.number} 和 ${b.number} 的自评均值分别为 ${fixed(left.self)} 和 ${fixed(right.self)} 档。` +
      `按${labels[metric]}看，两组实际均值分别为 ${fixed(left.actual)} 和 ${fixed(right.actual)} 档。`;
    const caution = small ? '至少一组不足 5 人，少数学生就能左右均值。' : '差异不一定来自自我判断，也可能来自实际网络位置。';
    explain(`班级 ${pairClass} · ${METRICS[metric]}`,
      similar && opposite ? '自评几乎相同，<br>偏差却相反？' : '换个指标，<br>社区差异还在吗？',
      text, pair.map(g => [`社区 ${g.number} 平均偏差`, signed(g.scores[metric].signed), gapCategory(g.scores[metric].signed)]),
      `两组平均偏差相差 ${fixed(diff)} 档。${caution}`);
    const rows = get('.gap-pairs');
    if (!rows.children.length) {
      rows.innerHTML = Object.entries(labels).map(([key, label]) => `
        <div class="gap-metric"><strong>${label}</strong>${['A', 'B'].map((name, side) => `
          <button class="gap-grid" data-metric="${key}" data-side="${side}">
            <span>${name}</span><span class="gap-track"><span></span><i></i></span>
            <span></span><span></span><b></b>
          </button>`).join('')}
        </div>`).join('');
    }
    for (const row of rows.querySelectorAll('button')) {
      const key = row.dataset.metric, side = Number(row.dataset.side);
      const group = pair[side];
      const { self, actual, signed: gap } = group.scores[key];
      row.dataset.sign = gapCategory(gap);
      row.style.setProperty('--self', position(self));
      row.style.setProperty('--actual', position(actual));
      row.children[2].textContent = fixed(self);
      row.children[3].textContent = fixed(actual);
      row.children[4].textContent = signed(gap);
      row.setAttribute('aria-label', `${labels[key]}，社区 ${group.number}，自评 ${fixed(self)}，实际 ${fixed(actual)}，偏差 ${signed(gap)}`);
      pressed(row, metric === key && side === active);
      row.onclick = () => { metric = key; active = side; axis.value = key; drawPair(); };
    }
    const focus = selected.scores[metric];
    get('.gap-caption').textContent = `点击任意行查看该组 · 社区 ${selected.number} · ${labels[metric]}下 ${focus.under} 人低估、${focus.equal} 人一致、${focus.over} 人高估`;
    link(selected.valid, `查看社区 ${selected.number} 的`);
  }

  function show(next) {
    mode = next;
    const pair = mode === 'pair';
    for (const tab of tabs) pressed(tab, tab.value === mode);
    get('.gap-pair').hidden = !pair;
    get('.gap-individual').hidden = pair;
    scope.options[0].disabled = pair;
    scope.value = pair ? pairClass : individualClass;
    axis.value = metric;
    if (pair) drawPair();
    else drawIndividuals();
  }
  for (const button of tabs) button.onclick = () => {
    metric = button.value === 'pair' ? pairMetric : individualMetric;
    show(button.value);
  };
  for (const button of directions) button.onclick = () => select('sign', button.dataset.sign);
  get('.gap-clear').onclick = () => select(null);
  pairMenus.forEach((menu, index) => {
    menu.onchange = () => { active = index; drawPair(); };
  });
  scope.onchange = () => {
    if (mode === 'pair') {
      pairClass = scope.value;
      setupPair();
    } else {
      individualClass = scope.value;
      chosen = null;
    }
    show(mode);
  };
  axis.onchange = () => { metric = axis.value; show(mode); };
  if (gapEntry) {
    ({ individualClass, pairClass, individualMetric, pairMetric } = gapEntry);
    metric = gapEntry.mode === 'pair' ? pairMetric : individualMetric;
    if (gapEntry.pair) {
      setupPair();
      pairMenus.forEach((menu, index) => { menu.value = gapEntry.pair[index]; });
      active = gapEntry.active;
    }
    const filter = gapEntry.filter;
    if (filter) chosen = selection(filter.type, filter.value, filter.metric);
  }
  show(gapEntry?.mode || 'gap');
  actions.cue(5, () => show('rank'));
  actions.cue(8, () => select('rank', 1));
  actions.cue(11, () => { metric = 'betweenness'; show('rank'); });
  actions.cue(16, () => { metric = 'eigenvector'; show('pair'); });
  actions.cue(21, () => { metric = 'betweenness'; show('pair'); });
  const cleanup = plot.disconnect;
  // The paired means are aggregate marks, not individual observations.
  cleanup.anchors = () => mode === 'pair' ? new Map() : plot.anchors();
  return cleanup;
}
