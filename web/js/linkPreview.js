import { motionOK } from './motion.js';
import { CATEGORY_COLORS, CATEGORY_LABELS, gapCategory } from './presentation.js';
import { linkedPairs } from './linkedPairs.js';
import { createLinkedPlayback, revealPair } from './linkedPlayback.js';

const shortMetric = { betweenness: '介数', eigenvector: '特征向量', indegree: '入度' };

function showReadings(ranks, network, student, { metric, comparisonMetric }) {
  const self = student.perceivedDecile;
  ranks.replaceChildren(self == null ? '无自评' : `自评 ${self} 档`);
  for (const key of new Set([metric, comparisonMetric])) {
    const gap = student.gaps[key];
    const category = gapCategory(gap);
    const reading = document.createElement('strong');
    reading.style.color = CATEGORY_COLORS[category];
    reading.textContent = Number.isFinite(gap) ? CATEGORY_LABELS[category] + (gap ? ' ' + Math.abs(gap) : '') : '';
    ranks.append(` · ${shortMetric[key]} ${student.actualDeciles[key] ?? '—'} `, reading);
  }
  const share = student.crossCommunityNeighborRatio;
  const ratio = share == null ? '—' : Math.round(share * 100) + '%';
  network.textContent = `社区 ${student.communityId.split(':').at(-1)} · 入度 ${student.indegree} · 跨社区邻居 ${ratio}`;
}

function svg(tag, attrs) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
}

// Draw one trajectory per matching ID. On dense groups the threads sweep
// across once, leaving the endpoints visible without a web of crossing lines.
function drawThreads(layer, rect, left, right, { origin, single, animate, stacked, transient }) {
  const pairs = linkedPairs(left, right, origin, rect, stacked);
  const dense = pairs.length > 6;
  layer.classList.toggle('link-many', !single);
  layer.classList.toggle('link-dense', dense);
  layer.classList.toggle('link-moving', animate);
  const marks = document.createDocumentFragment();
  if (animate || !dense) pairs.forEach(({ path, color }, i) => {
    const group = svg('g', {});
    group.style.setProperty('--stagger', (i / pairs.length * (dense ? 470 : 235)) + 'ms');
    group.style.setProperty('--thread', single ? '#ffd298' : color);
    if (single) group.append(svg('path', { class: 'link-back', d: path, pathLength: 1 }));
    group.append(svg('path', { class: 'link-thread', d: path, pathLength: 1 }));
    if (animate) {
      const spark = svg('circle', { class: 'link-spark', r: single ? 3.6 : 2.5 });
      spark.style.offsetPath = 'path("' + path + '")';
      group.append(spark);
    }
    marks.append(group);
  });
  const subset = !single && left.size > pairs.length && pairs.length > 0;
  for (const points of [left, right]) {
    for (const [id, { x, y, r, color }] of points) {
      // A second halo on the scatter identifies just the students in the
      // current network. Leave the other selected dots in their base gold.
      const matched = subset && left.has(id) && right.has(id);
      if (subset && !matched && points === left && !transient) continue;
      const radius = r + (single ? 6 : matched ? 4 : points.size > 70 ? 1.5 : 3);
      const ring = svg('circle', { class: 'link-ring', cx: x - rect.left, cy: y - rect.top, r: radius });
      ring.style.stroke = single ? '#ffd298' : matched ? '#94ffe5' : color;
      if (matched) ring.classList.add('link-local');
      if (subset && !matched && points === left) ring.classList.add('link-away');
      if (single && points === left) marks.append(svg('circle', { cx: x - rect.left, cy: y - rect.top, r, fill: color, opacity: .9 }));
      marks.append(ring);
    }
  }
  layer.replaceChildren(marks);
}

// Hover and playback are temporary layers above the actual selection.
// They must never call setSelection or write to the page's history.
export function createLinkPreview(grid, scatter, network, comparison, students, state) {
  const ranks = grid.querySelector('#rank-readout');
  const relations = grid.querySelector('#network-readout');
  const label = grid.querySelector('#link-label');
  const summary = grid.querySelector('#link-summary');
  const layer = svg('svg', { class: 'link-layer', 'aria-hidden': true });
  grid.append(layer);
  const panels = grid.querySelectorAll('.chart-panel');
  let frame, delayed, hover, playingId, lastMetric, committed, view, manualClass;
  let linkedComparison = false;
  let animate = false;

  const player = createLinkedPlayback(grid, id => {
    playingId = id;
    hover = null;
    request(id !== null || committed?.ids.length > 1);
  });

  function request(moving = false) {
    animate ||= moving;
    frame ??= requestAnimationFrame(draw);
  }

  function clear() {
    cancelAnimationFrame(frame);
    clearTimeout(delayed);
    frame = delayed = null;
    playingId = hover = committed = null;
    player.reset();
    animate = false;
    if (linkedComparison) comparison()?.preview([]);
    linkedComparison = false;
    network.peekClass(null);
    network.preview([]);
    scatter.preview([]);
    layer.replaceChildren();
    grid.classList.remove('link-active', 'link-single');
  }

  function draw() {
    frame = null;
    if (!committed || !grid.clientWidth) return;
    const current = hover || (playingId ? { origin: 'playback', ids: [playingId] } : committed);
    const { ids, origin } = current;
    const transient = current !== committed;
    const single = ids.length === 1;
    const student = single && students.get(ids[0]);
    const follow = student && (origin === 'scatter' || origin === 'playback');
    const keepPlayingClass = origin === 'network' && playingId;
    if (!keepPlayingClass) network.peekClass(follow ? student.classId : null);
    const previewIds = transient ? ids : [];
    network.preview(previewIds);
    scatter.preview(previewIds, origin === 'playback');
    const syncComparison = transient && origin !== 'comparison';
    if (syncComparison || linkedComparison) comparison()?.preview(syncComparison ? ids : []);
    linkedComparison = syncComparison;
    grid.classList.toggle('link-active', !!ids.length);
    grid.classList.toggle('link-single', !!student);
    const moving = animate && motionOK();
    animate = false;
    if (!ids.length) {
      label.textContent = '双图联动';
      summary.textContent = current.brushing ? '框内暂无学生' : view.selectionSource ? '当前选区没有学生' : '悬停预览，点选锁定同一名学生';
      layer.replaceChildren();
      return;
    }

    const filter = new Set(ids);
    const left = scatter.anchors(filter);
    const right = network.anchors(filter);
    const matching = [...right.keys()].filter(id => left.has(id)).length;
    const rect = grid.getBoundingClientRect();
    const stacked = panels[1].offsetTop > panels[0].offsetTop + 10;
    if (student) {
      label.textContent = `学生 ${student.id}`;
      const removed = grid.querySelector('#network-remove').classList.contains('simulating') && view.selectedIds.has(student.id);
      const context = removed ? '已模拟移除' : !left.size ? '缺少自评，无对应散点'
        : !right.size ? '当前网络视野外'
        : current.brushing ? '框选预览' : origin === 'playback' ? '逐人预览' : transient ? '悬停预览' : '已选中';
      summary.textContent = `班级 ${student.classId} · ${context}`;
      showReadings(ranks, relations, student, state);
    } else {
      label.textContent = (current.brushing ? '框选' : transient ? '预览' : '已选') + ` ${ids.length} 人`;
      const classId = network.visibleClass();
      summary.textContent = `散点 ${left.size} 人 · ${classId ? '班级 ' + classId : '网络'} 可见 ${right.size} 人`;
      if (matching && matching < left.size) {
        const shared = document.createElement('span');
        shared.textContent = `两图对应 ${matching} 人`;
        summary.append(shared);
      }
    }
    drawThreads(layer, rect, left, right, { origin, single, animate: moving, stacked, transient });
  }

  function preview(origin, ids, brushing = false) {
    if (!ids.length && !brushing && hover?.origin !== origin) return;
    if (hover?.origin === origin && hover.brushing === brushing &&
        hover.ids.length === ids.length && ids.every((id, i) => id === hover.ids[i])) return;
    hover = ids.length || brushing ? { origin, ids, brushing } : null;
    request(!!hover && !brushing);
  }

  function render(next) {
    view = next;
    manualClass = network.manualClass();
    committed = { origin: state.selectionSource, ids: [...view.selectedIds] };
    player.update(view, network.visibleClass());
    // The scatter repositions its marks over 480 ms after a metric change.
    // Wait for the real target positions instead of pointing at empty pixels.
    if (lastMetric && lastMetric !== state.metric && motionOK() && committed.ids.length) {
      delayed = setTimeout(() => { delayed = null; request(true); }, 480);
    } else request(true);
    lastMetric = state.metric;
  }
  function refresh() {
    if (!delayed && committed) request();
  }
  function stopPlayback() {
    if (!playingId) return;
    player.reset();
    playingId = null;
    request();
  }
  grid.addEventListener('click', event => {
    if (!event.target.closest('.link-console')) stopPlayback();
  });
  network.onViewportChange(() => {
    stopPlayback();
    const changedClass = manualClass !== network.manualClass();
    manualClass = network.manualClass();
    if (changedClass && view) player.update(view, network.visibleClass());
    if (!delayed) request(changedClass);
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden && hover) { hover = null; refresh(); } });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') { hover = null; refresh(); }
  });
  function revisit() {
    stopPlayback();
    hover = null;
    revealPair(grid);
    request(true);
  }
  return { clear, preview, render, refresh, revisit };
}
