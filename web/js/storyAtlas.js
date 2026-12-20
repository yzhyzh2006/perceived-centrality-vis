import { networkLayout } from './network.js';
import { gapCategory, CATEGORY_LABELS, METRICS } from './presentation.js';
import { ratingGroups } from './ratingLegend.js';
import { detailCorner, drawFirmament, drawLabels, drawOrbit, drawLocator, labelPositions, smooth } from './atlasLens.js';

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
    const group = { classId, index, students, nominations: edges.length };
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
  for (const group of classes) {
    group.points = group.students.map(node => lookup.get(node.id));
    const xs = group.points.map(p => p.mapX), ys = group.points.map(p => p.mapY);
    group.midX = (Math.max(...xs) + Math.min(...xs)) / 2;
    group.midY = (Math.max(...ys) + Math.min(...ys)) / 2;
    group.spanX = Math.max(.5, Math.max(...xs) - Math.min(...xs));
    group.spanY = Math.max(.5, Math.max(...ys) - Math.min(...ys));
  }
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
    <p class="story-lede atlas-intro">同一名学生，为什么既低估了自己，又高估了自己？<br>沿着同学间的提名，看看谁连接着不同的朋友圈。</p>
    <dl class="atlas-stats">
      <div><dt>名学生</dt><dd>${count(dataset.nodes.length)}</dd></div>
      <div><dt>条提名关系</dt><dd>${count(dataset.edges.length)}</dd></div>
      <div><dt>个班级</dt><dd>${count(dataset.classes.length)}</dd></div>
    </dl>
    <div class="story-actions"><button class="story-primary">${example ? '追踪学生 423' : '查看指标反转'}</button>
      <button class="story-secondary">自由探索</button></div>`;
  copy.querySelector('.story-primary').onclick = example ? actions.next : () => { location.hash = 'flow'; };
  const analyze = copy.querySelector('.story-secondary');
  analyze.onclick = () => pinned || focus ? open(focus?.classId ?? null) : actions.explore();
  art.innerHTML = `
    <figure class="atlas-figure">
      <div class="view-tools">
        <span><select aria-label="全景中心性指标">
          <option value="betweenness">介数中心性</option><option value="eigenvector">特征向量中心性</option><option value="indegree">入度</option>
        </select></span>
        <span class="atlas-class-picker" hidden><select aria-label="聚焦班级">
          <option value="">全部班级</option>
          ${atlas.classes.map(group => `<option value="${group.classId}">班级 ${group.classId}</option>`).join('')}
        </select></span>
        <button class="atlas-unfold" aria-pressed="false">按班展开</button>
        <button class="atlas-motion"><svg viewBox="0 0 20 20" aria-hidden="true"><path/></svg></button>
      </div>
      <canvas class="atlas-sky" tabindex="0" role="group" aria-label="学生关系球。方向键选择学生，回车查看详情。" aria-describedby="atlas-help"></canvas>
      <div class="atlas-tooltip" hidden></div>
      <div class="atlas-class-action"><button class="atlas-inspect" hidden type="button"></button></div>
      <figcaption>${Object.entries(colors).map(([key,color]) =>
        `<button type="button" data-rating="${key}" style="--dot:${color}" aria-pressed="false">
          <i></i>${CATEGORY_LABELS[key]} <b></b>
        </button>`).join('')}</figcaption>
      <p class="atlas-hint" id="atlas-help"></p>
    </figure>`;

  const canvas = art.querySelector('canvas');
  const tooltip = art.querySelector('.atlas-tooltip');
  const unfold = art.querySelector('.atlas-unfold');
  const motion = art.querySelector('.atlas-motion');
  const metric = art.querySelector('select');
  const classPicker = art.querySelector('.atlas-class-picker');
  const classInput = classPicker.querySelector('select');
  const inspectClass = art.querySelector('.atlas-inspect');
  const legend = [...art.querySelectorAll('[data-rating]')];
  const hint = art.querySelector('.atlas-hint');
  const ctx = canvas.getContext('2d');
  let width, height, radius, cx, cy;
  let yaw = -.58, pitch = -.68;
  let rotating = !compactMotion.matches;
  let expanded = false;
  let mix = 0;
  let focus, focusAmount = 0;
  let intro = compactMotion.matches ? 1 : 0;
  let start;
  let didDrag = false;
  let currentRadius;
  let clock = 0;
  let pinned, preview;
  let hover;
  let labels;
  let drag;
  let request;
  let last = 0;
  let onScreen = true;
  const ordered = [...atlas.points];
  function schedule() {
    if (!request && onScreen && width && height) request = requestAnimationFrame(paint);
  }
  function updateLegend() {
    const groups = ratingGroups(focus?.students || dataset.nodes, metric.value);
    if (!groups[pinned]?.length) pinned = null;
    analyze.textContent = pinned ? `分析这 ${groups[pinned].length} 人` : '自由探索';
    for (const option of legend) {
      const key = option.dataset.rating;
      const n = groups[key].length;
      option.disabled = !n;
      option.title = n ? `突出${CATEGORY_LABELS[key]}的 ${n} 人，再点还原` : '当前没有此类学生';
      option.setAttribute('aria-pressed', String(pinned === key));
      option.querySelector('b').textContent = n;
    }
    const text = rotating ? '暂停自转' : '开启自转';
    motion.setAttribute('aria-label', text);
    motion.title = text;
    motion.querySelector('path').setAttribute('d', rotating ? 'M5 3h3v14H5zM12 3h3v14h-3z' : 'M5 3l12 7-12 7z');
    motion.hidden = expanded;
    classPicker.hidden = !expanded;
    classInput.value = focus?.classId || '';
    inspectClass.hidden = !focus;
    if (focus) inspectClass.textContent = pinned
      ? `班级 ${focus.classId}  ·  查看${CATEGORY_LABELS[pinned]}的 ${groups[pinned].length} 人  ↗`
      : `班级 ${focus.classId}  ·  ${focus.students.length} 人  ·  ${focus.nominations} 条提名  ↗`;
    unfold.textContent = expanded ? '返回球面' : '按班展开';
    unfold.setAttribute('aria-pressed', String(expanded));
    hint.textContent = (focus ? '悬停看提名方向，点击学生查看详情' :
      expanded ? '选择班级放大，点击班名进入分析' : '拖动旋转，点击学生查看详情') + ' · 点越大，指标档位越高';
  }
  for (const option of legend) {
    const key = option.dataset.rating;
    option.onpointerenter = event => {
      if (!option.disabled && event.pointerType !== 'touch') { preview = key; schedule(); }
    };
    option.onpointerleave = () => { preview = null; schedule(); };
    option.onclick = () => {
      pinned = key === pinned ? null : key;
      preview = null;
      inspect(null);
      updateLegend();
    };
  }
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const dpi = Math.min(window.devicePixelRatio, 2);
    if (width === w && height === h && canvas.width === Math.round(w * dpi) &&
        canvas.height === Math.round(h * dpi)) return;
    width = w;
    height = h;
    labels = null;
    canvas.width = Math.round(width * dpi);
    canvas.height = Math.round(height * dpi);
    ctx.setTransform(dpi, 0, 0, dpi, 0, 0);
    cx = width / 2;
    cy = height * (width < 490 ? .5 : .52);
    radius = Math.min(width * .34, height * .398);
    const count = atlas.classes.length;
    const columns = Math.min(width < 490 ? 3 : 4, Math.ceil(Math.sqrt(count)));
    const rows = Array(Math.ceil(count / columns)).fill(columns);
    rows[Math.floor(rows.length / 2)] -= rows.length * columns - count;
    const top = canvas.offsetTop ? 0 : 39;
    const rowHeight = (height - top - 8) / rows.length;
    let offset = 0;
    rows.forEach((columns, row) => {
      const cellWidth = width / Math.max(...rows);
      for (let col = 0; col < columns; col++) {
        const group = atlas.classes[offset++];
        if (!group) break;
        group.cx = cx + (col - (columns - 1) / 2) * cellWidth;
        group.cy = top + (row + .5) * rowHeight - 9;
        group.size = Math.max(10, Math.min(cellWidth * .42, rowHeight * .41 - 5));
        group.labelY = top + (row + 1) * rowHeight - 8;
      }
    });
    // Setting canvas.width erases even a paused scene. Repaint in the same
    // layout pass so a browser resize never presents an empty frame.
    cancelAnimationFrame(request);
    paint(performance.now());
  }

  // A single projection drives rendering, picking and the handoff to the
  // bridge experiment. Each step interpolates the original students, not a
  // bitmap of the previous view.
  let lens;
  function project() {
    const angle = yaw - .68 * (1 - intro);
    const sy = Math.sin(angle), cyaw = Math.cos(angle);
    const sp = Math.sin(pitch), cp = Math.cos(pitch);
    const inset = canvas.offsetTop ? 0 : 40;
    const closeSize = lens ? Math.min((width - 72) / lens.spanX, (height - inset - 90) / lens.spanY) : 0;
    const centerY = (height + inset - 40) / 2;
    currentRadius = radius * (.76 + .24 * intro);
    for (const point of atlas.points) {
      const { x, y, z, node, group } = point;
      const depth = z * cyaw - x * sy;
      const side = x * cyaw + z * sy;
      const up = y * cp - depth * sp;
      point.zView = (depth * cp + y * sp) * (1 - mix);
      const scale = currentRadius / (1.02 - .19 * point.zView);
      const expand = smooth((mix - group.index * .008) / .92);
      const mx = group.cx + point.mapX * group.size;
      const my = group.cy + point.mapY * group.size;
      const gx = (cx + side * scale) * (1 - expand) + mx * expand;
      const gy = (cy + up * scale) * (1 - expand) + my * expand;
      const close = group === lens ? focusAmount : 0;
      point.px = gx * (1 - close) + (cx + (point.mapX - group.midX) * closeSize) * close;
      point.py = gy * (1 - close) + (centerY + (point.mapY - group.midY) * closeSize) * close;
      point.visibility = group === lens ? 1 : 1 - focusAmount;
      const rank = node.actualDeciles[metric.value] ?? 1;
      const globeSize = (.94 + .33 * rank) * (.95 + .42 * point.zView) * Math.min(1.32, radius / 188);
      const flatSize = (1 + rank * .25) * Math.min(1.4, group.size / 58);
      point.size = Math.max(.69, (globeSize * (1 - expand) + flatSize * expand) * (1 - close)
        + (2.35 + .61 * rank) * close * Math.min(1, width / 450));
      point.category = gapCategory(node.gaps[metric.value]);
    }
    ordered.sort((a,b) => a.zView - b.zView);
  }

  function drawClassGuides() {
    if (mix < .63 || focusAmount === 1) return;
    ctx.save();
    ctx.globalAlpha = smooth((mix - .63) / .36) * (1 - focusAmount);
    ctx.lineWidth = .9;
    ctx.setLineDash([1.2, 4]);
    for (const group of atlas.classes) {
      ctx.strokeStyle = hover?.group === group ? '#91eddb' : '#79aeca70';
      ctx.beginPath();
      ctx.arc(group.cx, group.cy, group.size + 3, 0, tau);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawLinks() {
    const student = hover?.node;
    const neighbors = new Set();
    for (const [i, [source, target]] of atlas.links.entries()) {
      if (!source.visibility) continue;
      const connected = student && (student === source.node || student === target.node);
      if (connected) {
        neighbors.add(source);
        neighbors.add(target);
      }
      const depth = (source.zView + target.zView + 2) / 4;
      const opacity = .045 + .37 * depth * depth + .21 * mix;
      const filter = preview || pinned;
      const dim = student || (hover && hover.group !== source.group) ||
        (filter && (source.category !== filter || target.category !== filter));
      const reveal = intro < 1 ? smooth((intro - (i % 7) / 21) * 1.6) : 1;
      ctx.globalAlpha = (connected ? .95 : dim ? .18 * opacity : opacity) * source.visibility * reveal;
      ctx.strokeStyle = connected ? '#aaffef' : colors[source.category];
      ctx.lineWidth = connected ? 1.5 : .46 + .34 * depth + .3 * focusAmount;
      const sx = source.px, sy = source.py, dx = target.px - sx, dy = target.py - sy;
      const bend = .066 + .14 * (1 - mix);
      const bx = sx + dx / 2 - dy * bend, by = sy + dy / 2 + dx * bend;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(bx, by, target.px, target.py);
      ctx.stroke();
      if (!compactMotion.matches && (connected || (!dim && depth > .61 && i % 37 === 0))) {
        // A pulse travels only from a nominator to the named classmate.
        const t = (clock / (connected ? 1700 : 3200) + (i * .618)) % 1;
        const q = 1 - t, f = 2 * q * t;
        ctx.globalAlpha = .93 * Math.sin(Math.PI * t) * source.visibility * reveal;
        ctx.fillStyle = connected ? '#f4fffe' : '#c7f1ff';
        ctx.beginPath();
        ctx.arc(q*q*sx + f*bx + t*t*target.px, q*q*sy + f*by + t*t*target.py, connected ? 2.3 : 1.4, 0, tau);
        ctx.fill();
      }
      if (connected && focusAmount > .8) {
        const a = Math.atan2(target.py - by, target.px - bx);
        const x = target.px - Math.cos(a) * (target.size + 3);
        const y = target.py - Math.sin(a) * (target.size + 3);
        ctx.globalAlpha = .95;
        ctx.beginPath();
        ctx.moveTo(x - Math.cos(a - .5) * 6, y - Math.sin(a - .5) * 6);
        ctx.lineTo(x, y);
        ctx.lineTo(x - Math.cos(a + .5) * 6, y - Math.sin(a + .5) * 6);
        ctx.stroke();
      }
    }
    return neighbors;
  }

  function drawNodes(neighbors) {
    for (const point of ordered) {
      if (!point.visibility) continue;
      const { px, py, size, category, zView } = point;
      const highlighted = hover === point || neighbors.has(point);
      const filter = preview || pinned;
      const dim = hover && (hover.node || hover.group !== point.group);
      const alpha = (highlighted ? 1 : dim ? .23 : filter ? (filter === category ? 1 : .09) :
        Math.min(1, .67 + .4 * zView + .28 * mix)) * point.visibility;
      const r = highlighted ? Math.max(size + 1, 3) : size;
      ctx.globalAlpha = alpha;
      const halo = r * (highlighted ? 4.8 : 3.1 - .6 * mix);
      ctx.globalAlpha = alpha * (highlighted ? .94 : .56);
      ctx.drawImage(sprites[category], px - halo, py - halo, halo * 2, halo * 2);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = colors[category];
      ctx.beginPath();
      ctx.arc(px, py, r, 0, tau);
      ctx.fill();
      if (r > 2.7) {
        ctx.fillStyle = '#f4ffff';
        ctx.globalAlpha = alpha * .82;
        ctx.beginPath();
        ctx.arc(px - .15 * r, py - .16 * r, r * .35, 0, tau);
        ctx.fill();
      }
      if (highlighted) {
        ctx.lineWidth = 1;
        ctx.strokeStyle = hover === point ? '#ffd298' : '#c7f5ff';
        ctx.beginPath();
        ctx.arc(px, py, r + (hover === point ? 5 : 2), 0, tau);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    if (mix > .85 && focusAmount < 1) {
      ctx.globalAlpha = smooth((mix - .85) / .15) * (1 - focusAmount);
      ctx.textAlign = 'center';
      ctx.font = '12px "Microsoft YaHei", sans-serif';
      for (const group of atlas.classes) {
        ctx.fillStyle = hover?.group === group ? '#73ebd8' : '#cedfed';
        const count = width > 530 ? ' · ' + group.students.length + ' 人' : '';
        ctx.fillText('班级 ' + group.classId + count, group.cx, group.labelY);
      }
    }
    ctx.globalAlpha = 1;
  }

  function paint(now) {
    request = null;
    if (!onScreen || !width || !height) return;
    const dt = Math.min(64, Math.max(0, now - last));
    last = now;
    if (!drag && (rotating || hover || expanded)) clock += dt;
    start ??= now;
    intro = compactMotion.matches || didDrag || expanded ? 1 : smooth((now - start) / 1450);
    if (rotating && !drag && !expanded && !hover) yaw += dt * .000073;
    const target = Number(expanded);
    if (compactMotion.matches) {
      mix = target;
      lens = focus;
      focusAmount = Number(!!focus);
    } else {
      if (focusAmount === 0) lens = focus;
      const step = dt / 850;
      mix = expanded ? Math.min(1, mix + step) : Math.max(0, mix - step);
      const zoom = !!lens && lens === focus;
      const gap = Number(zoom) - focusAmount;
      if (Math.abs(gap) < .004) focusAmount = Number(zoom);
      else focusAmount += gap * (1 - Math.exp(-dt / 148));
    }
    ctx.clearRect(0, 0, width, height);
    project();
    const shell = 1 - smooth(mix);
    drawFirmament(ctx, cx, cy, currentRadius, shell, yaw);
    drawOrbit(ctx, cx, cy, currentRadius, shell, false);
    drawClassGuides();
    const neighbors = drawLinks();
    drawNodes(neighbors);
    drawOrbit(ctx, cx, cy, currentRadius, shell, true);
    if (example && !hover && !didDrag && !expanded && !pinned && !preview) {
      drawLocator(ctx, example, width, height, shell * smooth((intro - .55) / .45));
    }
    if (hover?.node) {
      if (focus && focusAmount === 1) {
        labels ??= labelPositions(hover, neighbors, width, height, canvas.offsetTop ? 0 : 40, placeTooltip(hover, neighbors));
        drawLabels(ctx, labels, hover);
      } else placeTooltip(hover, neighbors);
    }
    if (intro < 1 || mix !== target || focusAmount !== Number(!!focus) || lens !== focus ||
        (!drag && ((rotating && !expanded && !hover) || (!compactMotion.matches && hover?.node)))) schedule();
  }
  function open(classId, student) {
    const scope = classId ? atlas.classes.find(c => c.classId === classId).students : dataset.nodes;
    const ids = student ? [student.id] : pinned ? ratingGroups(scope, metric.value)[pinned] : [];
    actions.explore({
      classId, ids, source: student ? 'search' : pinned ? 'tools' : null,
      metric: metric.value, comparisonMetric: metric.value === 'eigenvector' ? 'betweenness' : 'eigenvector',
      threshold: 1, mode: student || !classId ? 'matrix' : 'community',
    });
  }
  function locate(event) {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left, y = event.clientY - rect.top;
    let hit, closest = event.pointerType === 'touch' ? 16 : 9;
    for (const point of ordered) {
      if (point.visibility < .6 || (focus && focus !== point.group) || (pinned && point.category !== pinned)) continue;
      const distance = Math.hypot(x - point.px, y - point.py);
      if (distance < closest) {
        hit = point;
        closest = distance;
      }
    }
    if (mix === 1 && !hit && !focus) {
      const label = atlas.classes.find(c => Math.abs(c.cx - x) < (width > 530 ? 54 : 35) && Math.abs(c.labelY - y - 4) < 12);
      if (label) return { group: label };
    }
    return hit;
  }
  function placeTooltip(point, neighbors) {
    const w = tooltip.offsetWidth, h = tooltip.offsetHeight;
    let x = point.px + 16 + w > width ? point.px - w - 16 : point.px + 16;
    let y = point.py < h + 40 ? point.py + 15 : point.py - h - 9;
    if (focus && focusAmount > .8) {
      ({ x, y } = detailCorner(width, height, w, h, canvas.offsetTop ? 5 : 44, point, neighbors, focus.points));
    }
    tooltip.style.transform = `translate(${Math.max(0,x)}px, ${canvas.offsetTop + Math.min(height - h, y)}px)`;
    return { x, y, w, h };
  }
  function inspect(point) {
    if (point && hover === point) return;
    hover = point;
    labels = null;
    tooltip.hidden = !point?.node;
    canvas.style.cursor = point ? 'pointer' : expanded ? 'default' : 'grab';
    if (point?.node) {
      const { node } = point;
      const ordinal = value => Number.isFinite(value) ? value + ' 档' : '缺失';
      tooltip.textContent = `学生 ${node.id} · 班级 ${node.classId}\n自评 ${ordinal(node.perceivedDecile)} · ${CATEGORY_LABELS[point.category]}\n${METRICS[metric.value]} ${ordinal(node.actualDeciles[metric.value])}`;
    }
    schedule();
  }
  function setExpanded(value) {
    expanded = value;
    focus = null;
    inspect(null);
    updateLegend();
  }
  function zoomTo(group) {
    focus = group;
    inspect(null);
    updateLegend();
  }
  classInput.onchange = () => zoomTo(atlas.classes.find(c => c.classId === classInput.value));
  inspectClass.onclick = () => { if (focus) open(focus.classId); };
  unfold.onclick = () => setExpanded(!expanded);
  motion.onclick = () => {
    rotating = !rotating;
    updateLegend();
    schedule();
  };
  metric.onchange = () => { inspect(null); updateLegend(); };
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
    didDrag = true;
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
    const choices = atlas.points.filter(point =>
      (!focus || point.group === focus) && (!pinned || gapCategory(point.node.gaps[metric.value]) === pinned));
    if (!choices.length) return;
    const index = choices.indexOf(hover);
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const current = index === -1 && step < 0 ? 0 : index;
    inspect(choices[(current + step + choices.length) % choices.length]);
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
    actions.cue(7.5, () => zoomTo(example.group));
    actions.cue(9, () => inspect(example));
  }
  function cleanup(next) {
    cancelAnimationFrame(request);
    visibility.disconnect();
    resizeObserver.disconnect();
    // Pass the actual projected locations on screen to the next scene.
    if (next !== 'bridge' || !example || !onScreen || compactMotion.matches ||
        (focus && focus !== example.group)) return;
    const rect = canvas.getBoundingClientRect();
    return new Map(atlas.points.filter(p => p.group === example.group)
      .map(p => [p.node.id, new DOMPoint(rect.left + p.px, rect.top + p.py)]));
  }
  cleanup.anchors = () => {
    const rect = canvas.getBoundingClientRect();
    return new Map(atlas.points.filter(p => p.visibility > .5 && (!pinned || p.category === pinned)).map(p => [p.node.id,
      { x: rect.left + p.px, y: rect.top + p.py, color: colors[p.category] }]));
  };
  return cleanup;
}
