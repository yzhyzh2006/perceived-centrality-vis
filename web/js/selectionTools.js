const modes = [
  ['replace', '替换', '用新点选或框选的学生替换原选择'],
  ['add', '追加', '把新点选或框选的学生加入原选择'],
  ['subtract', '减去', '从原选择中移除新点选或框选的学生'],
  ['intersect', '交集', '只保留原选择中再次被点选或框选的学生'],
];

function sameMembers(a, b) {
  return a.size === b.size && [...a].every(id => b.has(id));
}

// Only the two plots combine hits. Search, matrix and quick actions replace.
export function combineSelection(current, hits, mode, toggleSingle = false) {
  const incoming = new Set(hits);
  switch (mode) {
    case 'add': return [...new Set([...current, ...incoming])];
    case 'subtract': return [...current].filter(id => !incoming.has(id));
    case 'intersect': return [...current].filter(id => incoming.has(id));
    default:
      if (toggleSingle && current.size === 1 && sameMembers(current, incoming)) return [];
      return [...incoming];
  }
}

export function createSelectionTools(container, { apply, track }) {
  container.classList.add('selection-tools');
  container.innerHTML = `
    <div class="selection-row" role="group" aria-label="当前范围的学生选择工具">
      <div class="selection-tally" role="status" aria-atomic="true">
        <i aria-hidden="true"></i><span>已选 <strong>0</strong> / <span>0</span> 人</span>
      </div>
      <div class="selection-mode" role="group" aria-label="点选和框选方式">
        <span>点选与框选</span>
        ${modes.map(([value, label, help]) =>
          `<button type="button" data-mode="${value}" title="${help}">${label}</button>`
        ).join('')}
      </div>
      <div class="selection-actions">
        <button type="button" data-act="all" title="选中当前范围内所有学生，包括缺少自评者">全选</button>
        <button type="button" data-act="invert" title="选中当前范围内其余学生">反选</button>
        <button type="button" data-act="reversals">选中反转者</button>
        <button type="button" data-act="undo" title="撤销上一次选择">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4 3 10l6 6M3 10h11a6 6 0 0 1 0 12h-2"/></svg>
          撤销
        </button>
      </div>
      <button type="button" class="selection-track" data-act="track">追踪三项指标
        <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-6-6 6 6-6 6"/></svg>
      </button>
    </div>`;

  const tally = container.querySelector('.selection-tally');
  const buttons = [...container.querySelectorAll('[data-mode]')];
  const actions = Object.fromEntries([...container.querySelectorAll('[data-act]')]
    .map(button => [button.dataset.act, button]));
  let mode, scope, selected, source;
  let visible = new Set(), reversals = new Set();
  const history = [];

  function choose(value) {
    mode = value;
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
    }
  }

  function reset() {
    history.length = 0;
    selected = null;
    scope = null;
    choose('replace');
  }

  function render(view) {
    const key = JSON.stringify([view.classId, view.communityId, view.metric, view.comparisonMetric, view.threshold]);
    const ids = new Set(view.nodes.map(n => n.id));
    if (scope !== key || !sameMembers(visible, ids)) reset();
    scope = key;
    visible = ids;
    reversals = view.reversal.ids;
    if (selected && !sameMembers(selected, view.selectedIds)) {
      history.push({ selected, source });
      if (history.length > 20) history.shift();
    }
    selected = new Set(view.selectedIds);
    source = view.selectionSource;
    tally.querySelector('strong').textContent = selected.size;
    tally.querySelector('span span').textContent = visible.size;
    tally.style.setProperty('--portion', (visible.size ? selected.size / visible.size : 0) * 100 + '%');
    actions.all.disabled = selected.size === visible.size;
    actions.invert.disabled = !visible.size;
    actions.reversals.disabled = !reversals.size || sameMembers(selected, reversals);
    actions.reversals.title = reversals.size ? `选中当前范围内全部 ${reversals.size} 名反转者` : '当前条件下没有反转者';
    actions.undo.disabled = !history.length;
    actions.track.disabled = !selected.size;
    actions.track.title = selected.size ? `查看这 ${selected.size} 人在三项指标下的偏差` : '请先选择学生';
  }

  for (const button of buttons) button.onclick = () => choose(button.dataset.mode);
  actions.all.onclick = () => apply([...visible]);
  actions.invert.onclick = () => apply([...visible].filter(id => !selected.has(id)));
  actions.reversals.onclick = () => apply([...reversals]);
  actions.undo.onclick = () => {
    // Move the cursor before the parent renders, so undo cannot record itself.
    ({ selected, source } = history.pop());
    apply([...selected], source);
  };
  actions.track.onclick = () => track();

  function combine(ids, toggleSingle = false) {
    return combineSelection(selected, ids.filter(id => visible.has(id)), mode, toggleSingle);
  }
  return { render, combine, reset, isCombining: () => mode !== 'replace' };
}
