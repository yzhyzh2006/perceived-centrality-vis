import { motionOK } from './motion.js';
import { CATEGORY_COLORS, CATEGORY_LABELS, gapCategory, METRICS } from './presentation.js';

// Leave the marks and their connecting line unobstructed. Both readings
// describe the same student even when the network is showing another class.
function showReadings(ranks, network, student, { metric, comparisonMetric }) {
  const self = student.perceivedDecile;
  ranks.replaceChildren(self == null ? '自评缺失' : `自评 ${self} 档`);
  for (const key of new Set([metric, comparisonMetric])) {
    const gap = student.gaps[key];
    const category = gapCategory(gap);
    const reading = document.createElement('strong');
    reading.style.color = CATEGORY_COLORS[category];
    reading.textContent = CATEGORY_LABELS[category] + (gap ? ' ' + Math.abs(gap) : '');
    ranks.append(` · ${METRICS[key]} ${student.actualDeciles[key] ?? '—'} 档 `, reading);
  }
  const share = student.crossCommunityNeighborRatio;
  const ratio = share == null ? '—' : Math.round(share * 100) + '%';
  network.textContent = `社区 ${student.communityId} · 入度 ${student.indegree} · 跨社区邻居占比 ${ratio}`;
}

// Transient feedback is drawn in one overlay. No filtering, graph layout,
// undo history or ECharts data is changed by pointer movement.
export function createLinkPreview(grid, scatter, network, comparison, students, state) {
  const ranks = grid.querySelector('#rank-readout');
  const relations = grid.querySelector('#network-readout');
  const layer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  layer.classList.add('link-layer');
  layer.setAttribute('aria-hidden', 'true');
  const caption = document.createElement('span');
  caption.className = 'link-caption';
  caption.hidden = true;
  grid.append(layer);
  grid.querySelector('#scatter-brush').before(caption);
  let pending, frame, expiry, source;
  const local = (point, rect) => ({ ...point, x: point.x - rect.left, y: point.y - rect.top });

  function clear() {
    if (frame) cancelAnimationFrame(frame);
    frame = null;
    pending = null;
    clearTimeout(expiry);
    if (!source) return;
    if (source !== 'comparison') comparison()?.preview([]);
    source = null;
    layer.replaceChildren();
    caption.hidden = true;
    grid.classList.remove('link-active', 'link-single');
  }

  function draw() {
    frame = null;
    if (!pending?.ids.length) return clear();
    const { ids, origin, duration } = pending;
    if (source && source !== 'comparison' && origin === 'comparison') comparison()?.preview([]);
    source = origin;
    if (source !== 'comparison' && !duration) comparison()?.preview(ids);
    const rect = grid.getBoundingClientRect();
    if (!rect.width) return clear();
    const filter = new Set(ids);
    const left = scatter.anchors(filter);
    const right = network.anchors(filter);
    if (!left.size && !right.size) {
      layer.replaceChildren();
      caption.hidden = true;
      grid.classList.remove('link-active', 'link-single');
      return;
    }
    let markup = '';
    const single = ids.length === 1;
    const id = ids[0];
    if (single && left.has(id) && right.has(id)) {
      const a = local(left.get(id), rect), b = local(right.get(id), rect);
      const start = source === 'network' ? b : a, end = start === a ? b : a;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const controls = rect.width > 720
        ? `${mx} ${start.y} ${mx} ${end.y}`
        : `${start.x} ${my} ${end.x} ${my}`;
      const path = `M${start.x} ${start.y} C${controls} ${end.x} ${end.y}`;
      markup = `<path class="link-back" d="${path}"/><path class="link-thread" d="${path}" pathLength="1"/>`;
    }
    const ringSize = single ? 6 : ids.length > 70 ? 1.6 : 3;
    for (const points of [left, right]) {
      for (const point of points.values()) {
        const { x, y, r } = local(point, rect);
        const radius = r + ringSize;
        markup += `<circle cx="${x}" cy="${y}" r="${radius}"/>`;
      }
    }
    layer.classList.toggle('link-many', !single);
    layer.innerHTML = markup;
    const student = students.get(id);
    grid.classList.toggle('link-single', single && !!student);
    if (single && student) showReadings(ranks, relations, student, state);
    const label = single && student ? `学生 ${id} · 班级 ${student.classId}` : `预览 ${ids.length} 人`;
    caption.textContent = label + (single
      ? !left.size ? ' · 无自评' : !right.size ? ' · 当前网络未显示' : ''
      : ` · 散点 ${left.size} · 网内 ${right.size}`);
    caption.hidden = false;
    grid.classList.add('link-active');
    if (duration) expiry = setTimeout(clear, duration);
  }
  function preview(origin, ids, duration = 0) {
    if (!ids.length && (pending?.origin || source) !== origin) return;
    if (pending?.origin === origin && pending.ids === ids && !duration) return;
    clearTimeout(expiry);
    pending = { origin, ids, duration };
    frame ??= requestAnimationFrame(draw);
  }
  function pulse(ids, origin) {
    if (motionOK() && ids.length && ids.length <= 70) preview(origin, ids, 1000);
  }
  window.addEventListener('scroll', clear, { passive: true });
  function refresh() {
    if (pending?.ids.length && !pending.duration) frame ??= requestAnimationFrame(draw);
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) clear(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') clear(); });
  return { clear, preview, pulse, refresh };
}
