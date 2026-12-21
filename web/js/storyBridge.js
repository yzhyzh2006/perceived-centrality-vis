import { simulateRemoval } from './networkExperiment.js';

// Fix the five communities in place so that a removal never rearranges the graph.
// Positions only describe the layout. Edges and all measurements come from the data.
const positions = {
  369: [428, 86], 372: [450, 159], 378: [365, 68], 440: [532, 153],
  441: [508, 96], 443: [578, 81], 558: [456, 35], 596: [369, 141],
  375: [265, 48], 381: [156, 167], 397: [152, 99], 398: [64, 179],
  410: [96, 120], 412: [210, 88], 413: [243, 206], 414: [175, 47],
  424: [247, 138], 427: [124, 222], 428: [300, 95], 562: [106, 62], 581: [54, 82],
  384: [194, 334], 423: [364, 261], 425: [271, 368], 426: [389, 353],
  439: [430, 403], 526: [143, 288], 559: [133, 390],
  395: [580, 311], 399: [584, 393], 409: [654, 351], 442: [501, 266], 527: [506, 407],
  396: [641, 166], 411: [672, 95], 415: [724, 191], 430: [703, 236], 563: [743, 120],
};

const communities = [
  { color: '#b9adff', label: [540, 32], shape: 'M339 68 Q340 24 438 13 T597 59 Q635 110 549 173 Q479 207 367 169 Q331 153 339 68Z' },
  { color: '#70bfff', label: [45, 38], shape: 'M30 95 Q31 56 115 34 Q240 -4 306 64 T264 222 Q239 244 125 248 Q17 236 30 95Z' },
  { color: '#75ddc8', label: [108, 455], shape: 'M108 284 Q110 255 211 247 L340 229 Q378 219 398 272 L452 388 Q479 455 405 441 L243 425 Q92 442 104 362Z' },
  { color: '#f3b585', label: [613, 437], shape: 'M473 277 Q472 214 566 268 L657 323 Q710 350 641 398 Q582 438 503 431 Q464 427 473 364Z' },
  { color: '#a4c8ea', label: [666, 52], shape: 'M619 169 Q640 40 736 86 Q792 110 731 241 Q718 282 677 246 Q623 206 619 169Z' },
];

// Both real, directed paths have no alternate route after removing the middle student.
const routes = { 423: ['426', '423', '372'], 413: ['381', '413', '526'] };
// Keep the example path, including the pair cut off by removing 423, in frame.
// The camera always transforms the entire graph, never individual communities.
const closeups = { 423: [387, 287, 1.43], 413: [221, 223, 1.85] };
const labels = {
  423: [-49, -12], 413: [-5, -33], 426: [-35, 6], 439: [-36, 6],
  372: [30, 24], 381: [-33, 3], 526: [-36, 4],
};
const smallPair = new Set(['426', '439']);

function edgePath({ source, target }, reciprocal) {
  const [x, y] = positions[source];
  const [u, v] = positions[target];
  const length = Math.hypot(u - x, v - y);
  const bend = reciprocal ? Math.min(14, length * .16) : 0;
  const cx = (x + u) / 2 - (v - y) * bend / length;
  const cy = (y + v) / 2 + (u - x) * bend / length;
  const inset = (target in routes ? 16 : 10) / Math.hypot(u - cx, v - cy);
  return `M${x} ${y} Q${cx} ${cy} ${u - inset * (u - cx)} ${v - inset * (v - cy)}`;
}

function graphMarkup(nodes, edges) {
  const regions = communities.map(({ color, label, shape }, index) => `
    <g fill="${color}" class="bridge-region">
      <path d="${shape}" fill-opacity=".055" stroke="${color}" stroke-opacity=".32" stroke-dasharray="4 5"/>
      <text x="${label[0]}" y="${label[1]}" class="bridge-community">社区 ${index + 1}</text>
    </g>`).join('');
  const directions = new Set(edges.map(e => e.source + '-' + e.target));
  const links = edges.map(edge => {
    const { source, target } = edge;
    const twin = smallPair.has(source) && smallPair.has(target);
    const path = edgePath(edge, directions.has(target + '-' + source));
    return `<path pathLength="1" d="${path}" class="bridge-edge${twin ? ' bridge-pair' : ''}"/>`;
  }).join('');
  const dots = nodes.map(node => {
    const { id } = node;
    const [x, y] = positions[id];
    const group = Number(node.communityId.split(':')[1]);
    const r = id in routes ? 10 : 6;
    const text = labels[id]
      ? `<text class="bridge-id" x="${labels[id][0]}" y="${labels[id][1]}">${id}</text>`
      : '';
    return `<g transform="translate(${x} ${y})">
      <g class="bridge-node${smallPair.has(id) ? ' bridge-pair' : ''}" data-student="${id}" role="button"
        tabindex="${id === '423' ? 0 : -1}" style="--cluster:${communities[group - 1].color}"
        aria-label="学生 ${id}，社区 ${group}，${id in routes ? '切换实验对象' : '查看个人分析'}">
        <circle r="20" fill="transparent"/>
        <circle class="bridge-halo" r="${r * 2.8}"/>
        <circle class="bridge-ring" r="${r + 6}"/>
        <circle class="bridge-core" r="${r}"/>
        <path class="bridge-cross" d="M-5-5 L5 5 M-5 5 L5-5"/>
        ${text}
      </g>
    </g>`;
  }).join('');
  return `<svg class="bridge-map" viewBox="0 0 790 478" role="group" aria-label="班级 71 有向提名关系图。用方向键查看学生，回车选择。">
    <defs>
      <marker id="bridge-arrow" viewBox="0 0 7 6" refX="6" refY="3" markerWidth="6" markerHeight="6" markerUnits="userSpaceOnUse" orient="auto">
        <path d="M0 0 L7 3 L0 6Z" fill="#a8cfe8"/>
      </marker>
      <marker id="bridge-route-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="11" markerHeight="11" markerUnits="userSpaceOnUse" orient="auto">
        <path d="M0 0 L8 4 L0 8Z" fill="#85fce0"/>
      </marker>
    </defs>
    <g class="bridge-camera">
      <g class="bridge-regions">${regions}</g>
      <g>${links}</g>
      <g class="bridge-route" aria-hidden="true">
        <path pathLength="1"/><path pathLength="1"/>
      </g>
      <g class="bridge-impact" aria-hidden="true">
        <path class="bridge-island" d="M327 363 Q345 341 382 352 C424 359 465 401 444 439 Q375 457 327 396 Q313 376 327 363Z"/>
        <path class="bridge-leader"/>
        <text></text>
      </g>
      <g class="bridge-target" aria-hidden="true">
        <circle r="23" pathLength="100" stroke-dasharray="12 13" stroke-dashoffset="18.5"/>
      </g>
      <g>${dots}</g>
    </g>
  </svg>`;
}

// The same 38 students travel from their last canvas positions into the SVG.
function unfoldClass(graph, dots, origin, animate) {
  const matrix = graph.getScreenCTM()?.inverse();
  if (!matrix) return;
  for (const dot of dots) {
    const id = dot.dataset.student;
    const start = origin.get(id)?.matrixTransform(matrix);
    if (!start) continue;
    const [x, y] = positions[id];
    animate(dot, [
      { transform: `translate(${start.x - x}px, ${start.y - y}px) scale(.5)` },
      { transform: 'translate(0,0) scale(1)' },
    ], { duration: 850, easing: 'cubic-bezier(.22,.67,.2,1)' });
  }
  // The atlas may have spread a few points outside the destination viewBox.
  // Let them travel across its edge until the camera settles.
  graph.classList.add('bridge-entering');
  animate(graph.querySelector('.bridge-regions'), [{ opacity: 0 }, { opacity: 0, offset: .5 }, {}],
    { duration: 950 }, () => graph.classList.remove('bridge-entering'));
  for (const label of graph.querySelectorAll('.bridge-id')) {
    animate(label, [{ opacity: 0 }, {}], { delay: 520, duration: 430 });
  }
}

export function mountBridge({ copy, art, dataset, actions, origin }) {
  const nodes = dataset.nodes.filter(node => node.classId === '71');
  const roster = new Map(nodes.map(node => [node.id, node]));
  if (nodes.length !== Object.keys(positions).length || nodes.some(node => !positions[node.id])) {
    copy.innerHTML = '<h2>桥梁实验</h2><p class="story-lede">此案例需要班级 71 的完整关系网。当前数据仍支持指标反转分析。</p><div class="story-actions"><button class="story-primary">查看指标反转</button></div>';
    copy.querySelector('button').onclick = actions.next;
    return;
  }
  const edges = dataset.edges.filter(edge => roster.has(edge.source) && roster.has(edge.target));
  const experiments = new Map(Object.keys(routes).map(id => [id, simulateRemoval(nodes, edges, id)]));
  let selected = '423';
  let removed = false;
  let zoomed = false;

  copy.innerHTML = `
    <p class="story-kicker">桥梁实验 · 班级 71</p>
    <h2>同为第 10 档，<br>谁更难替代？</h2>
    <p class="story-lede">两人的介数都在第 10 档，特征向量中心性都在第 1 档。他们都低估了前者，高估了后者。</p>
    <div class="bridge-picker" role="group" aria-label="选择模拟移除的学生">
      ${['423', '413'].map(id => `<button type="button" data-candidate="${id}">学生 ${id}<span>自评 ${roster.get(id).perceivedDecile} 档</span></button>`).join('')}
    </div>
    <div class="bridge-result" aria-live="polite">
      <p>其余 ${nodes.length - 1} 人之间的有向可达对</p>
      <div class="bridge-count"></div>
      <div class="bridge-retained" aria-hidden="true"><i></i></div>
      <p class="bridge-description"></p>
    </div>
    <div class="story-actions">
      <button class="bridge-remove" type="button"></button>
      <button class="story-primary" type="button">查看个人分析</button>
    </div>`;
  art.innerHTML = `
    <figure class="bridge-figure">
      <div class="bridge-key">
        <span class="bridge-size"></span><span>颜色区分社区 · 箭头指向被提名者</span>
        <button class="bridge-zoom" type="button" aria-pressed="false">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M15 15L21 21M7 10H13"/><path class="bridge-plus" d="M10 7V13"/></svg>
          <span>放大路径</span>
        </button>
      </div>
      ${graphMarkup(nodes, edges)}
      <figcaption class="bridge-caption"></figcaption>
    </figure>`;

  const graph = art.querySelector('.bridge-map');
  const dots = [...graph.querySelectorAll('.bridge-node')];
  const byId = new Map(dots.map(dot => [dot.dataset.student, dot]));
  const links = [...graph.querySelectorAll('.bridge-edge')];
  const camera = graph.querySelector('.bridge-camera');
  const targetRing = graph.querySelector('.bridge-target');
  const zoom = art.querySelector('.bridge-zoom');
  const route = [...graph.querySelectorAll('.bridge-route path')];
  const impact = graph.querySelector('.bridge-impact');
  const retained = copy.querySelector('.bridge-retained i');
  const caption = art.querySelector('.bridge-caption');
  const toggle = copy.querySelector('.bridge-remove');
  const candidates = copy.querySelectorAll('[data-candidate]');
  const openProfile = id => actions.explore({
    classId: '71', metric: 'betweenness', comparisonMetric: 'eigenvector',
    threshold: 1, ids: [id], mode: 'matrix', source: 'search',
  });

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const animations = new Set();
  function animate(element, keyframes, options, finish) {
    const animation = element.animate(keyframes, { fill: 'backwards', ...options });
    animations.add(animation);
    animation.onfinish = () => {
      animations.delete(animation);
      finish?.();
    };
  }
  function stop() {
    for (const animation of animations) animation.cancel();
    animations.clear();
    graph.classList.remove('bridge-entering');
  }
  reduced.addEventListener('change', stop);

  function framePath(active) {
    zoomed = active;
    const [x, y, scale] = closeups[selected];
    camera.style.transform = zoomed ? `translate(${395 - x * scale}px,${239 - y * scale}px) scale(${scale})` : 'none';
    graph.classList.toggle('bridge-close', zoomed);
    zoom.setAttribute('aria-pressed', String(zoomed));
    zoom.querySelector('span').textContent = zoomed ? '查看全班' : '放大路径';
  }

  // Align the reveal to the actual direction of the two nominations. The
  // second segment starts when the first reaches the highlighted student.
  function tracePath(entry, breaking) {
    if (reduced.matches) return;
    const intro = entry && origin;
    const delay = intro ? 1150 : entry ? 540 : 250;
    if (intro) unfoldClass(graph, dots, origin, animate);
    if (entry) {
      for (const link of links) {
        animate(link, [
          { opacity: 0, strokeDasharray: '1 1', strokeDashoffset: 1 },
          { strokeDasharray: '1 1', strokeDashoffset: 0 },
        ], { duration: 630, delay: intro ? 575 : 0, easing: 'ease-out' });
      }
    }
    if (!removed) {
      routes[selected].forEach((id, i) => {
        const halo = byId.get(id).querySelector('.bridge-ring');
        animate(halo, [
          { transform: 'scale(.68)', opacity: .95 },
          { transform: 'scale(1.66)', opacity: .4, offset: .52 },
          { transform: 'scale(1)' },
        ], { duration: 600, delay: delay + i * 420 });
      });
      route.forEach((path, i) => animate(path, [
        { strokeDashoffset: 1, opacity: 0 },
        { strokeDashoffset: .86, opacity: 1, offset: .14 },
        { strokeDashoffset: 0 },
      ], { duration: 440, delay: delay + i * 420 }));
    } else {
      if (breaking) route.forEach((path, i) => animate(path, [
        { strokeDashoffset: 0, opacity: 1, stroke: '#ffad8a' },
        { strokeDashoffset: i ? -1 : 1, opacity: 0, stroke: '#ffad8a' },
      ], { duration: 430, easing: 'ease-in' }));
      animate(impact, [{ opacity: 0 }, { opacity: 1 }], { delay: 440, duration: 380 });
    }
    const circle = targetRing.querySelector('circle');
    animate(circle, [
      { transform: 'scale(2.1) rotate(-38deg)', opacity: 0 },
      { transform: 'scale(1) rotate(0deg)', opacity: 1 },
    ], { duration: 670, delay: entry ? delay - 220 : 0, easing: 'cubic-bezier(.22,.67,.2,1)' });
  }

  function showRoute() {
    const [start, via, end] = routes[selected];
    const separator = removed ? ' × ' : ' → ';
    caption.innerHTML = `<strong>${[start, via, end].join(separator)}</strong>
      <span>${removed ? `${start} 已无法到达 ${end}` : '一条经过该生的提名路径'}</span>`;
  }

  function showDetails(node) {
    const self = node.perceivedDecile ? `自评 ${node.perceivedDecile} 档` : '无自评';
    caption.textContent = `学生 ${node.id} · ${self} · 入度 ${node.indegree} · 介数 ${node.actualDeciles.betweenness} 档 · 特征向量 ${node.actualDeciles.eigenvector} 档`;
  }

  function render(id, simulate, { entry = false, focus = zoomed } = {}) {
    stop();
    const breaking = simulate && id === selected && !removed;
    selected = id;
    removed = simulate;
    const { before, after, edges: remainingEdges, nodes: remainingNodes } = experiments.get(id);
    const [start, , end] = routes[id];
    const cutPair = id === '423' && removed;
    const lost = before.pairs - after.pairs;
    graph.classList.toggle('bridge-cut', cutPair);
    graph.classList.toggle('bridge-removed', removed);
    const [x, y] = positions[id];
    targetRing.style.transform = `translate(${x}px, ${y}px)`;
    framePath(focus);
    for (const button of candidates) {
      button.setAttribute('aria-pressed', String(button.dataset.candidate === id));
    }
    dots.forEach(dot => {
      const student = dot.dataset.student;
      dot.classList.toggle('bridge-current', student === id);
      dot.classList.toggle('bridge-end', student === end);
      dot.classList.toggle('bridge-waypoint', student === start || student === end || (id === '423' && student === '439'));
      dot.tabIndex = student === id ? 0 : -1;
    });
    links.forEach((link, index) => {
      const { source, target } = edges[index];
      if (source === start && target === id) route[0].setAttribute('d', link.getAttribute('d'));
      if (source === id && target === end) route[1].setAttribute('d', link.getAttribute('d'));
      link.classList.toggle('bridge-adjacent', source === id || target === id);
    });
    const note = impact.querySelector('text');
    note.setAttribute('x', cutPair ? 295 : 175);
    note.setAttribute('y', cutPair ? 425 : 266);
    note.setAttribute('text-anchor', cutPair ? 'end' : 'start');
    note.textContent = !removed ? '' : cutPair ? `${smallPair.size} 人仍相连` : `${lost} 人无法到达`;
    impact.querySelector('.bridge-leader').setAttribute('d', cutPair ? 'M304 419h23l16 -14' : 'M173 261h-12l-11 13');
    art.querySelector('.bridge-size').textContent = removed
      ? `全班 ${remainingNodes.length} 人 · ${remainingEdges.length} 条提名`
      : `全班 ${nodes.length} 人 · ${edges.length} 条提名`;
    retained.style.transform = `scaleX(${removed ? after.pairs / before.pairs : 1})`;
    copy.querySelector('.bridge-count').innerHTML = removed
      ? `<span>${before.pairs} →</span> ${after.pairs} <small>减少 ${lost} 对 · ${(lost / before.pairs * 100).toFixed(1)}%</small>`
      : `${before.pairs} <small>对</small>`;
    const explanation = id === '423'
      ? `426 与 439 仍彼此相连，却和另外 ${after.largest} 人分开了。`
      : `失去的 ${lost} 对都以 526 为终点。忽略方向，${after.largest} 人仍连成一片。`;
    copy.querySelector('.bridge-description').textContent = removed
      ? explanation : '沿提名箭头从一人走到另一人，就算一对。途中可以经过其他人。';
    toggle.textContent = removed ? `恢复学生 ${id}` : `模拟移除 ${id}`;
    toggle.setAttribute('aria-pressed', String(removed));
    showRoute();
    tracePath(entry, breaking);
  }

  function chooseStudent(id) {
    if (id in routes) render(id, removed);
    else openProfile(id);
  }

  for (const button of candidates) {
    button.addEventListener('click', () => render(button.dataset.candidate, removed));
  }
  zoom.addEventListener('click', () => framePath(!zoomed));
  toggle.addEventListener('click', () => render(selected, !removed));
  copy.querySelector('.story-primary').addEventListener('click', () => openProfile(selected));
  for (const [index, dot] of dots.entries()) {
    const id = dot.dataset.student;
    const inspect = () => showDetails(roster.get(id));
    dot.addEventListener('pointerenter', inspect);
    dot.addEventListener('pointerleave', showRoute);
    dot.addEventListener('focus', () => {
      if (zoomed && dot.matches(':focus-visible')) {
        const view = graph.getBoundingClientRect();
        const rect = dot.querySelector('.bridge-core').getBoundingClientRect();
        if (rect.left < view.left || rect.right > view.right || rect.top < view.top || rect.bottom > view.bottom) framePath(false);
      }
      inspect();
    });
    dot.addEventListener('blur', showRoute);
    dot.addEventListener('click', () => chooseStudent(id));
    dot.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        chooseStudent(id);
      } else if (['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(event.key)) {
        event.preventDefault();
        event.stopPropagation();
        const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
        const next = dots[(index + step + dots.length) % dots.length];
        dot.tabIndex = -1;
        next.tabIndex = 0;
        next.focus();
      }
    });
  }
  render('423', false, { entry: true });
  actions.cue(5, () => render('423', true, { focus: true }));
  actions.cue(10, () => render('413', false, { focus: false }));
  actions.cue(14, () => render('413', true, { focus: true }));
  function cleanup() {
    stop();
    reduced.removeEventListener('change', stop);
  }
  cleanup.anchors = () => {
    const view = graph.getBoundingClientRect();
    const points = new Map();
    for (const dot of dots) {
      const id = dot.dataset.student;
      if (removed && id === selected) continue;
      const rect = dot.querySelector('.bridge-core').getBoundingClientRect();
      const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
      if (x < view.left || x > view.right || y < view.top || y > view.bottom) continue;
      points.set(id, { x, y, color: getComputedStyle(dot).color });
    }
    return points;
  };
  return cleanup;
}
