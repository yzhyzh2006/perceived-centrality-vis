import { labelPositions, drawLabels } from './atlasLens.js';
import { motionOK } from './motion.js';

// The first label is the inspected ID. Choose the closest vacant direction
// with the fewest arrows underneath. Sample the actual, curved nominations.
function clearArrows(labels, focus, peers, edges, width, height) {
  const label = labels.find(l => l.point === focus);
  if (!label) return;
  const samples = [];
  for (const { a, b, control, length } of edges) {
    const steps = Math.ceil(length / 8);
    for (let i = 1; i < steps; i++) {
      const t = i / steps, q = 1 - t;
      samples.push([0, 1].map(k => q * q * a[k] + 2 * q * t * control[k] + t * t * b[k]));
    }
  }
  const cost = (x, y) => samples.filter(([u, v]) => Math.abs(x - u) < label.half + 2 && Math.abs(y - v) < 10).length;
  let best = cost(label.x, label.y);
  for (const gap of [0, 12, 24]) {
    for (const dy of [-1, 1]) {
      for (const dx of [0, 1, -1]) {
        if (!best) return;
        const x = focus.px + dx * (focus.size + label.half + 7 + gap);
        const y = focus.py + dy * (focus.size + 15 + (dx ? 0 : gap));
        if (x < label.half + 1 || x > width - label.half - 1 || y < 12 || y > height - 10) continue;
        if (peers.some(p => Math.abs(x - p.px) < p.size + label.half + 4 && Math.abs(y - p.py) < p.size + 12)) continue;
        if (labels.some(l => l !== label && Math.abs(x - l.x) < l.half + label.half + 2 && Math.abs(y - l.y) < 19)) continue;
        const score = cost(x, y);
        if (score < best) {
          best = score;
          Object.assign(label, { x, y });
        }
      }
    }
  }
}

// A private, non-interactive drawing layer leaves the chart's hit testing,
// roam transform and persistent selection unchanged while exploring a point.
export function createNetworkFocus(container, chart) {
  const canvas = document.createElement('canvas');
  const tags = document.createElement('canvas');
  canvas.className = 'network-focus';
  tags.className = 'network-labels';
  canvas.setAttribute('aria-hidden', 'true');
  tags.setAttribute('aria-hidden', 'true');
  canvas.hidden = tags.hidden = true;
  container.after(canvas, tags);
  const ctx = canvas.getContext('2d');
  const ink = tags.getContext('2d');
  let frame;

  function stop() {
    cancelAnimationFrame(frame);
    canvas.hidden = tags.hidden = true;
  }

  function show(ids, points, animate) {
    stop();
    const series = chart.getModel().getSeriesByIndex(0);
    const width = chart.getWidth(), height = chart.getHeight();
    const active = new Set(ids.filter(id => points.has(id)));
    if (!active.size || !width || !height) return;
    const single = ids.length === 1;
    const focus = single && points.get(ids[0]);
    const lit = new Set(active);
    const edges = [];
    const project = pos => series.coordinateSystem.dataToPoint(pos);

    // ECharts trims each curve at its arrowhead. Following those exact
    // points keeps the incoming and outgoing paths distinct in a mutual tie.
    series.getGraph().eachEdge(edge => {
      const source = edge.node1.id, target = edge.node2.id;
      const from = active.has(source), to = active.has(target);
      if (single ? !from && !to : !from || !to) return;
      lit.add(source);
      lit.add(target);
      const [a, b, c] = edge.getLayout().map(project);
      const length = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (!Number.isFinite(length) || length < 2) return;
      const control = c || [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      edges.push({ a, b, control, length, color: edge.getModel().get(['lineStyle', 'color']) });
    });
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    for (const layer of [canvas, tags]) {
      if (layer.width !== Math.round(width * ratio)) layer.width = Math.round(width * ratio);
      if (layer.height !== Math.round(height * ratio)) layer.height = Math.round(height * ratio);
      layer.getContext('2d').setTransform(ratio, 0, 0, ratio, 0, 0);
    }
    canvas.hidden = false;
    const visible = p => p.px >= 0 && p.px <= width && p.py >= 0 && p.py <= height;
    const peers = [...lit].map(id => points.get(id)).filter(visible);
    if (focus && visible(focus)) {
      // The cross-chart curve reaches the target horizontally. Reserve its
      // tangent on both sides (phones can route through either gutter).
      const corridor = { x: focus.px - 48, y: focus.py - 3, w: 96, h: 6 };
      const labels = labelPositions(focus, peers, width, height + 38, 3, corridor);
      clearArrows(labels, focus, peers, edges, width, height);
      ink.clearRect(0, 0, width, height);
      drawLabels(ink, labels, focus);
      tags.hidden = false;
    }
    const moving = single && edges.length && animate && motionOK();
    let start;
    function paint(now) {
      start ??= now;
      const time = (now - start) / 930;
      const pulse = moving && time < 2 && motionOK() && !document.hidden;
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = single ? 'rgba(6,16,34,.38)' : 'rgba(6,16,34,.45)';
      ctx.fillRect(0, 0, width, height);
      ctx.lineCap = 'round';
      ctx.lineWidth = single ? 1.65 : 1.2;
      ctx.globalAlpha = single ? .95 : .72;
      for (const { a, b, control, color, length } of edges) {
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.moveTo(...a);
        ctx.quadraticCurveTo(...control, ...b);
        ctx.stroke();
        const angle = Math.atan2(b[1] - control[1], b[0] - control[0]);
        const tip = Math.min(single ? 6 : 4, length * .24);
        ctx.beginPath();
        ctx.moveTo(b[0] - tip * Math.cos(angle - .5), b[1] - tip * Math.sin(angle - .5));
        ctx.lineTo(...b);
        ctx.lineTo(b[0] - tip * Math.cos(angle + .5), b[1] - tip * Math.sin(angle + .5));
        ctx.stroke();
        if (pulse && length > 15) {
          const t = time % 1, q = 1 - t;
          const at = i => q * q * a[i] + 2 * q * t * control[i] + t * t * b[i];
          ctx.fillStyle = '#fff';
          ctx.beginPath();
          ctx.arc(at(0), at(1), 2, 0, 2 * Math.PI);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      for (const { node, px, py, color, size } of peers) {
        const chosen = active.has(node.id);
        ctx.beginPath();
        ctx.arc(px, py, size, 0, 2 * Math.PI);
        ctx.strokeStyle = chosen ? '#ffd298' : '#d3edff';
        ctx.lineWidth = chosen ? 1.8 : .8;
        ctx.fillStyle = color;
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#ffffffbf';
        ctx.beginPath();
        ctx.arc(px - .17 * size, py - .17 * size, size * .3, 0, 2 * Math.PI);
        ctx.fill();
      }
      if (pulse) frame = requestAnimationFrame(paint);
    }
    paint(performance.now());
  }
  return { show, stop, visible: () => !canvas.hidden };
}
