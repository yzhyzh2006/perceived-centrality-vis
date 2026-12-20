import { networkLayout } from './network.js';
import { gapCategory, CATEGORY_LABELS, METRICS } from './presentation.js';

const colors = { under: '#69c7ff', equal: '#78efd2', over: '#ff9975', missing: '#8294ad' };
const goldenAngle = Math.PI * (3 - Math.sqrt(5));
const tau = Math.PI * 2;

// Each class occupies a patch on the sphere. Positions encode neither rank nor
// geographic distance. Edges always come from the original nomination data.
function buildAtlas(dataset) {
  const points = [];
  const classes = dataset.classes.map(({ classId }, index) => {
    const students = dataset.nodes.filter(node => node.classId === classId);
    const ids = new Set(students.map(node => node.id));
    const edges = dataset.edges.filter(edge => ids.has(edge.source));
    const { positions } = networkLayout(students, edges);
    const longitude = index * goldenAngle;
    const latitude = Math.asin(1 - 2 * (index + .5) / dataset.classes.length);
    const group = { classId, index, students };
    const scale = Math.max(1, ...[...positions.values()].map(p => Math.hypot(p.x, p.y)));
    students.forEach((node, order) => {
      const angle = goldenAngle * order;
      const spread = .079 * Math.sqrt(order + .5);
      const x = Math.sin(spread) * Math.cos(angle);
      const y = Math.sin(spread) * Math.sin(angle);
      const z = Math.cos(spread);
      const depth = z * Math.cos(latitude) - y * Math.sin(latitude);
      const radius = .98 + .07 * Math.sin((order + 1) * 3.7 + index);
      const position = positions.get(node.id);
      points.push({
        node, group,
        x: radius * (x * Math.cos(longitude) + depth * Math.sin(longitude)),
        y: radius * (y * Math.cos(latitude) + z * Math.sin(latitude)),
        z: radius * (depth * Math.cos(longitude) - x * Math.sin(longitude)),
        mapX: position.x / scale, mapY: position.y / scale,
      });
    });
    return group;
  });
  const lookup = new Map(points.map(point => [point.node.id, point]));
  const links = dataset.edges.map(edge => [lookup.get(edge.source), lookup.get(edge.target)]);
  return { classes, points, links };
}

// Pre-render the soft edge of a luminous point once per colour.
function glowSprite(color) {
  const image = document.createElement('canvas');
  image.width = image.height = 56;
  const ctx = image.getContext('2d');
  const blur = ctx.createRadialGradient(28, 28, 0, 28, 28, 28);
  blur.addColorStop(0, color + 'ce');
  blur.addColorStop(.19, color + '76');
  blur.addColorStop(.52, color + '20');
  blur.addColorStop(1, color + '00');
  ctx.fillStyle = blur;
  ctx.fillRect(0, 0, 56, 56);
  return image;
}

export function mountAtlas({ copy, art, dataset, actions }) {
  const atlas = buildAtlas(dataset);
  const example = atlas.points.find(p => p.node.id === '423' && p.group.classId === '71');
  const sprites = Object.fromEntries(Object.entries(colors).map(([key, color]) => [key, glowSprite(color)]));
  const compactMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const count = value => value.toLocaleString('zh-CN');
  copy.innerHTML = `
    <p class="story-kicker">社交网络中的自我感知中心性</p>
    <h2 class="atlas-title">谁在中心<em>？</em></h2>
    <p class="story-lede atlas-intro">同一个学生，为什么既低估了自己，又高估了自己？从一张班级关系网出发，看看衡量方式如何改变判断。</p>
    <dl class="atlas-stats">
      <div><dt>名学生</dt><dd>${count(dataset.nodes.length)}</dd></div>
      <div><dt>条提名关系</dt><dd>${count(dataset.edges.length)}</dd></div>
      <div><dt>个班级</dt><dd>${count(dataset.classes.length)}</dd></div>
    </dl>
    <div class="story-actions"><button class="story-primary">${example ? '追踪学生 423' : '查看指标反转'}</button>
      <button class="story-secondary">自由探索</button></div>`;
  copy.querySelector('.story-primary').onclick = example ? actions.next : () => { location.hash = 'flow'; };
  copy.querySelector('.story-secondary').onclick = () => actions.explore();
  art.innerHTML = `
    <figure class="atlas-figure">
      <div class="view-tools">
        <span><select aria-label="全景中心性指标">
          <option value="betweenness">介数中心性</option><option value="eigenvector">特征向量中心性</option><option value="indegree">入度</option>
        </select></span>
        <button class="atlas-unfold" aria-pressed="false">按班展开</button>
        <button class="atlas-motion"><svg viewBox="0 0 20 20" aria-hidden="true"><path/></svg></button>
      </div>
      <canvas class="atlas-sky" tabindex="0" role="group" aria-label="学生关系球。方向键选择学生，回车查看详情。" aria-describedby="atlas-help"></canvas>
      <div class="atlas-tooltip" hidden></div>
      <figcaption>${Object.entries(colors).map(([key,color]) =>
        `<span><i style="--dot:${color}"></i>${CATEGORY_LABELS[key]}</span>`).join('')}</figcaption>
      <p class="atlas-hint" id="atlas-help"></p>
    </figure>`;

  const canvas = art.querySelector('canvas');
  const tooltip = art.querySelector('.atlas-tooltip');
  const unfold = art.querySelector('.atlas-unfold');
  const motion = art.querySelector('.atlas-motion');
  const metric = art.querySelector('select');
  const hint = art.querySelector('.atlas-hint');
  const ctx = canvas.getContext('2d');
  let width, height, radius, cx, cy;
  let yaw = .52, pitch = -.14;
  let rotating = !compactMotion.matches;
  let expanded = false;
  let mix = 0;
  let hover;
  let drag;
  let request;
  let last = 0;
  let onScreen = true;
  const ordered = [...atlas.points];
  function schedule() {
    if (!request && onScreen && width && height) request = requestAnimationFrame(paint);
  }
  function updateLegend() {
    const text = rotating ? '暂停自转' : '开启自转';
    motion.setAttribute('aria-label', text);
    motion.title = text;
    motion.querySelector('path').setAttribute('d', rotating ? 'M5 3h3v14H5zM12 3h3v14h-3z' : 'M5 3l12 7-12 7z');
    motion.hidden = expanded;
    unfold.textContent = expanded ? '返回球面' : '按班展开';
    unfold.setAttribute('aria-pressed', String(expanded));
    hint.textContent = (expanded ? '点击班级名称或学生' : '拖动旋转，点击学生') + '查看详情 · 节点越大，所选指标档位越高';
  }
  function resize() {
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    if (!width || !height) return;
    const dpi = Math.min(window.devicePixelRatio, 2);
    canvas.width = Math.round(width * dpi);
    canvas.height = Math.round(height * dpi);
    ctx.setTransform(dpi, 0, 0, dpi, 0, 0);
    cx = width / 2;
    cy = height * .51;
    radius = Math.min(width * .375, height * .405);
    const count = atlas.classes.length;
    const columns = Math.min(width < 490 ? 3 : 4, Math.ceil(Math.sqrt(count)));
    const rows = Array(Math.ceil(count / columns)).fill(columns);
    rows[Math.floor(rows.length / 2)] -= rows.length * columns - count;
    const top = width < 490 ? 0 : 34;
    const rowHeight = (height - top - 8) / rows.length;
    let offset = 0;
    rows.forEach((columns, row) => {
      const cellWidth = width / Math.max(...rows);
      for (let col = 0; col < columns; col++) {
        const group = atlas.classes[offset++];
        if (!group) break;
        group.cx = cx + (col - (columns - 1) / 2) * cellWidth;
        group.cy = top + (row + .5) * rowHeight - 9;
        group.size = Math.min(cellWidth * .42, rowHeight * .41 - 5);
        group.labelY = top + (row + 1) * rowHeight - 8;
      }
    });
    schedule();
  }

  function project() {
    const sy = Math.sin(yaw), cyaw = Math.cos(yaw);
    const sp = Math.sin(pitch), cp = Math.cos(pitch);
    for (const point of atlas.points) {
      const { x, y, z, node, group } = point;
      const depth = z * cyaw - x * sy;
      const side = x * cyaw + z * sy;
      const up = y * cp - depth * sp;
      point.zView = (depth * cp + y * sp) * (1 - mix);
      const scale = radius / (1.02 - .19 * point.zView);
      point.px = (cx + side * scale) * (1 - mix) + (group.cx + point.mapX * group.size) * mix;
      point.py = (cy + up * scale) * (1 - mix) + (group.cy + point.mapY * group.size) * mix;
      const rank = node.actualDeciles[metric.value] ?? 1;
      const globeSize = (1.1 + .34 * rank) * (.91 + .45 * point.zView) * Math.min(1.36, radius / 195);
      point.size = globeSize * (1 - mix) + (1 + rank * .25) * Math.min(1.4, group.size / 58) * mix;
      point.category = gapCategory(node.gaps[metric.value]);
    }
    ordered.sort((a,b) => a.zView - b.zView);
  }

  function drawGlobe() {
    const r = radius;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalAlpha = 1 - mix;
    const glow = ctx.createRadialGradient(0, 0, r * .5, 0, 0, r * 1.26);
    glow.addColorStop(0, '#1378b209');
    glow.addColorStop(.55, '#168abe24');
    glow.addColorStop(.68, '#298fbd11');
    glow.addColorStop(1, '#12688800');
    ctx.fillStyle = glow;
    ctx.fillRect(-r * 1.3, -r * 1.3, r * 2.6, r * 2.6);
    ctx.rotate(-.34);
    ctx.lineWidth = .72;
    for (const [a,b] of [[1.28,.8],[1.34,.92],[1.11,1.1]]) {
      ctx.strokeStyle = a > 1.3 ? '#79bbd52e' : '#93cbde22';
      ctx.beginPath();
      ctx.ellipse(0, 0, r * a, r * b, 0, 0, tau);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawLinks() {
    const focus = hover?.node;
    const neighbors = new Set();
    for (const [source, target] of atlas.links) {
      const connected = focus && (focus === source.node || focus === target.node);
      if (connected) {
        neighbors.add(source);
        neighbors.add(target);
      }
      const depth = (source.zView + target.zView + 2) / 4;
      const alpha = .09 + .35 * depth * depth + .15 * mix;
      const dim = focus || (hover && hover.group !== source.group);
      ctx.globalAlpha = connected ? .92 : dim ? .13 * alpha : alpha;
      ctx.strokeStyle = connected ? '#c1fff8' : colors[source.category];
      ctx.lineWidth = connected ? 1.65 : .48 + .4 * depth;
      const sx = source.px, sy = source.py, dx = target.px - sx, dy = target.py - sy;
      const bend = .055 + .09 * (1 - mix);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(sx + dx / 2 - dy * bend, sy + dy / 2 + dx * bend, target.px, target.py);
      ctx.stroke();
    }
    return neighbors;
  }

  function drawNodes(neighbors) {
    for (const point of ordered) {
      const { px, py, size, category, zView } = point;
      const highlighted = hover === point || neighbors.has(point);
      const dim = hover && (hover.node || hover.group !== point.group);
      const alpha = highlighted ? 1 : dim ? .24 : .71 + .29 * zView + .19 * mix;
      const r = highlighted ? Math.max(size + 1, 3) : size;
      ctx.globalAlpha = alpha;
      const halo = r * (4.7 - 2 * mix);
      ctx.drawImage(sprites[category], px - halo, py - halo, halo * 2, halo * 2);
      ctx.fillStyle = colors[category];
      ctx.beginPath();
      ctx.arc(px, py, r, 0, tau);
      ctx.fill();
      if (r > 2.7) {
        ctx.fillStyle = '#f4ffff';
        ctx.globalAlpha = alpha * .82;
        ctx.beginPath();
        ctx.arc(px - .14 * r, py - .15 * r, r * .52, 0, tau);
        ctx.fill();
      }
      if (highlighted) {
        ctx.strokeStyle = '#c7f5ff';
        ctx.beginPath();
        ctx.arc(px, py, r + (hover === point ? 5 : 2), 0, tau);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    if (mix > .85) {
      ctx.textAlign = 'center';
      ctx.font = '12px "Microsoft YaHei", sans-serif';
      for (const group of atlas.classes) {
        ctx.fillStyle = hover?.group === group ? '#73ebd8' : '#cedfed';
        ctx.fillText('班级 ' + group.classId, group.cx, group.labelY);
      }
    }
  }

  function paint(now) {
    request = null;
    if (!onScreen || !width || !height) return;
    const dt = Math.min(50, now - last);
    last = now;
    if (rotating && !drag && !expanded && !hover) yaw += dt * .000085;
    const target = Number(expanded);
    mix = compactMotion.matches ? target : mix + (target - mix) * (1 - Math.exp(-dt / 160));
    if (Math.abs(mix - target) < .003) mix = target;
    ctx.clearRect(0, 0, width, height);
    project();
    if (mix < 1) drawGlobe();
    drawNodes(drawLinks());
    if ((rotating && !expanded && !hover && !drag) || mix !== target) schedule();
  }
  function open(classId, student) {
    actions.explore({
      classId, ids: student ? [student.id] : [], source: student ? 'search' : null,
      metric: metric.value, comparisonMetric: metric.value === 'eigenvector' ? 'betweenness' : 'eigenvector',
      threshold: 1, mode: student ? 'matrix' : 'community',
    });
  }
  function locate(event) {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    let hit, closest = event.pointerType === 'touch' ? 16 : 9;
    for (const point of ordered) {
      const distance = Math.hypot(x - point.px, y - point.py);
      if (distance < closest) {
        hit = point;
        closest = distance;
      }
    }
    if (mix === 1 && !hit) {
      const label = atlas.classes.find(c => Math.abs(c.cx - x) < 35 && Math.abs(c.labelY - y - 4) < 12);
      if (label) return { group: label };
    }
    return hit;
  }
  function inspect(point) {
    hover = point;
    tooltip.hidden = !point?.node;
    canvas.style.cursor = point ? 'pointer' : expanded ? 'default' : 'grab';
    if (point?.node) {
      const { node } = point;
      const ordinal = value => Number.isFinite(value) ? value + ' 档' : '缺失';
      tooltip.textContent = `学生 ${node.id} · 班级 ${node.classId}\n自评 ${ordinal(node.perceivedDecile)} · ${CATEGORY_LABELS[point.category]}\n${METRICS[metric.value]} ${ordinal(node.actualDeciles[metric.value])}`;
      tooltip.style.left = Math.max(0, Math.min(point.px + 16, width - tooltip.offsetWidth)) + 'px';
      tooltip.style.top = canvas.offsetTop + Math.max(0, point.py - tooltip.offsetHeight - 9) + 'px';
    }
    schedule();
  }
  function setExpanded(value) {
    expanded = value;
    inspect(null);
    updateLegend();
  }
  unfold.onclick = () => setExpanded(!expanded);
  motion.onclick = () => {
    rotating = !rotating;
    updateLegend();
    schedule();
  };
  metric.onchange = () => inspect(null);
  canvas.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    drag = { x: event.clientX, y: event.clientY, yaw, pitch, moved: false };
    canvas.setPointerCapture(event.pointerId);
  };
  canvas.onpointermove = event => {
    if (!drag) return inspect(locate(event));
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (Math.hypot(dx, dy) < 5 && !drag.moved) return;
    drag.moved = true;
    if (expanded) return;
    yaw = drag.yaw + dx / radius;
    pitch = Math.max(-1.45, Math.min(1.45, drag.pitch + dy / radius));
    inspect(null);
  };
  canvas.onpointerup = event => {
    if (!drag || !event.isPrimary) return;
    const hit = !drag.moved && locate(event);
    drag = null;
    inspect(null);
    if (hit) open(hit.group.classId, hit.node);
  };
  canvas.onpointercancel = () => { drag = null; inspect(null); };
  canvas.onpointerleave = () => inspect(null);
  canvas.onblur = () => inspect(null);
  canvas.onkeydown = event => {
    if (event.key === 'Enter' && hover) return open(hover.group.classId, hover.node);
    if (event.key === 'Escape') return inspect(null);
    if (!['ArrowRight', 'ArrowLeft'].includes(event.key)) return;
    event.preventDefault();
    const index = atlas.points.indexOf(hover);
    const step = event.key === 'ArrowRight' ? 1 : -1;
    inspect(atlas.points[(index + step + atlas.points.length) % atlas.points.length]);
  };
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas);
  const visibility = new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    schedule();
  });
  visibility.observe(canvas);
  updateLegend();
  resize();
  actions.cue(5, () => setExpanded(true));
  if (example) {
    actions.cue(7.5, () => inspect({ group: example.group }));
    actions.cue(9, () => inspect(example));
  }
  function cleanup(next) {
    cancelAnimationFrame(request);
    visibility.disconnect();
    resizeObserver.disconnect();
    // Pass the actual projected locations on screen to the next scene.
    if (next !== 'bridge' || !example || !onScreen || compactMotion.matches) return;
    const rect = canvas.getBoundingClientRect();
    return new Map(atlas.points.filter(p => p.group === example.group)
      .map(p => [p.node.id, new DOMPoint(rect.left + p.px, rect.top + p.py)]));
  }
  cleanup.anchors = () => {
    const rect = canvas.getBoundingClientRect();
    return new Map(atlas.points.map(p => [p.node.id,
      { x: rect.left + p.px, y: rect.top + p.py, color: colors[p.category] }]));
  };
  return cleanup;
}
