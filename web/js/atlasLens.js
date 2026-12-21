// The globe's frame is separate from the 604 observations. Only actual
// nomination edges receive coloured strokes or moving lights.
const tau = Math.PI * 2;
const clamp = n => Math.max(0, Math.min(1, n));
export function smooth(t) {
  t = clamp(t);
  return t * t * (3 - 2 * t);
}

// In the class close-up the central region contains the nomination paths.
// Prefer a quiet corner, protecting the selected student and labelled peers first.
export function detailCorner(width, height, w, h, top, point, peers, classmates) {
  let best, minimum = Infinity;
  for (const x of [8, width - w - 8]) {
    for (const y of [top, height - h - 42]) {
      let score = 0;
      for (const p of classmates) {
        if (p.px < x - 15 || p.px > x + w + 15 || p.py < y - 10 || p.py > y + h + 25) continue;
        score += p === point ? 10000 : peers.has(p) ? 100 : 1;
      }
      if (score < minimum) {
        minimum = score;
        best = { x, y };
      }
    }
  }
  return best;
}

// Place the selected ID first. Other labels fan out from that student.
// If space runs out, omit a secondary ID instead of covering a neighbour.
export function labelPositions(selected, peers, width, height, top, card) {
  const labels = [];
  const points = [selected, ...Array.from(peers).filter(p => p !== selected)];
  for (const point of points) {
    const { px, py, size } = point;
    const half = Math.max(14, 4 + String(point.node?.id ?? '').length * 3.6);
    const angle = point === selected ? Math.PI : Math.atan2(py - selected.py, px - selected.px);
    search: for (const offset of [0, 13, 26]) {
      for (const turn of [0, 1, -1, 2, -2, 3, -3, 4]) {
        const a = angle + turn * Math.PI / 4;
        const x = px + Math.cos(a) * (size + half + 7 + offset);
        const y = py + Math.sin(a) * (size + 15 + offset);
        if (x < half + 1 || x > width - half - 1 || y < top + 9 || y > height - 48) continue;
        if (x > card.x - half - 1 && x < card.x + card.w + half + 1 && y > card.y - 10 && y < card.y + card.h + 10) continue;
        if (points.some(p => p !== point && Math.abs(x - p.px) < p.size + half + 4 && Math.abs(y - p.py) < p.size + 12)) continue;
        if (labels.some(p => Math.abs(x - p.x) < p.half + half + 2 && Math.abs(y - p.y) < 19)) continue;
        labels.push({ point, x, y, half });
        break search;
      }
    }
  }
  return labels;
}

export function drawLabels(ctx, labels, selected) {
  ctx.save();
  ctx.font = '600 12px "Segoe UI",sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const { x, y, point, half } of labels) {
    const active = point === selected;
    const distance = Math.hypot(x - point.px, y - point.py);
    const k = (point.size + (active ? 6 : 3)) / distance;
    ctx.lineWidth = .9;
    ctx.strokeStyle = active ? '#ffd298' : '#b1d6e5bf';
    ctx.beginPath();
    ctx.moveTo(point.px + (x - point.px) * k, point.py + (y - point.py) * k);
    ctx.lineTo(x, y);
    ctx.stroke();
    ctx.fillStyle = active ? '#ffd298' : '#0a1b32ed';
    ctx.beginPath();
    ctx.roundRect(x - half, y - 8, half * 2, 16, 4);
    ctx.fill();
    ctx.fillStyle = active ? '#17243b' : '#d2efef';
    ctx.fillText(point.node.id, x, y);
  }
  ctx.restore();
}

export function drawFirmament(ctx, x, y, r, alpha, turn) {
  if (alpha <= 0 || r <= 0) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(r, r);
  ctx.globalAlpha = alpha;
  const light = ctx.createRadialGradient(-.12, -.08, .32, 0, 0, 1.29);
  light.addColorStop(0, '#08162960');
  light.addColorStop(.58, '#102d5066');
  light.addColorStop(.76, '#16426a73');
  light.addColorStop(.80, '#3f9fd62a');
  light.addColorStop(.83, '#2886c11d');
  light.addColorStop(1, '#1b6db300');
  ctx.fillStyle = light;
  ctx.fillRect(-1.4, -1.4, 2.8, 2.8);

  const arc = (radius, start, end, color, weight) => {
    ctx.lineWidth = weight / r;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, radius, start, end);
    ctx.stroke();
  };
  ctx.rotate(-.36);
  // A dotted graticule, projected on the inner shell.
  ctx.setLineDash([1.1 / r, 5 / r]);
  ctx.strokeStyle = '#97cafe36';
  ctx.lineWidth = .85 / r;
  for (const width of [.36, .69, .93]) {
    ctx.beginPath();
    ctx.ellipse(0, 0, width, 1, 0, 0, tau);
    ctx.stroke();
  }
  for (let i = -3; i <= 3; i++) {
    const v = i / 4;
    const u = Math.sqrt(1 - v * v);
    ctx.beginPath();
    ctx.ellipse(0, .985 * v, u, .17 * u, 0, 0, tau);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  const rim = ctx.createLinearGradient(-.91, -.84, .66, .94);
  rim.addColorStop(0, '#90e6ffba');
  rim.addColorStop(.27, '#6584cc3b');
  rim.addColorStop(.55, '#7fcef210');
  rim.addColorStop(1, '#59cac5aa');
  arc(1.008, 0, tau, rim, 1.15);
  arc(1.105, 0, tau, '#8bc6ec28', .86);
  arc(1.096, -1.83, -.45, '#8de4f082', 1);
  arc(1.096, .55, 1.98, '#74b9eb76', 1);
  ctx.rotate(turn * .22);
  ctx.beginPath();
  for (let i = 0; i < 180; i++) {
    const a = tau * i / 180, c = Math.cos(a), s = Math.sin(a);
    const end = 1.116 + (i % 15 === 0 ? 8 : i % 5 === 0 ? 4 : 1) / r;
    ctx.moveTo(1.11 * c, 1.11 * s);
    ctx.lineTo(end * c, end * s);
  }
  ctx.lineWidth = .8 / r;
  ctx.strokeStyle = '#90c5df65';
  ctx.stroke();
  ctx.restore();
}

// Draw the two halves on either side of the visible network, so the orbit
// actually passes behind the globe instead of cutting across it twice.
export function drawOrbit(ctx, x, y, r, alpha, front) {
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(-.39);
  const gold = ctx.createLinearGradient(-1.5 * r, 0, 1.5 * r, 0);
  gold.addColorStop(0, '#ffd198ad');
  gold.addColorStop(.43, '#ffdc9c27');
  gold.addColorStop(.75, '#f6bb6e68');
  gold.addColorStop(1, '#fddaa4bc');
  ctx.strokeStyle = gold;
  ctx.lineWidth = .95;
  const start = front ? 0 : Math.PI;
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 1.51, r * .38, 0, start, start + Math.PI);
  ctx.stroke();
  ctx.lineWidth = .65;
  ctx.strokeStyle = '#d5dfff36';
  ctx.beginPath();
  ctx.ellipse(0, 0, r * 1.46, r * .42, 0, start, start + Math.PI);
  ctx.stroke();
  ctx.restore();
}

export function drawLocator(ctx, point, width, height, alpha) {
  if (!point || alpha <= .01) return;
  const { px, py, size, node } = point;
  const left = width > 490 ? 15 : 6;
  const end = left + (width > 490 ? 76 : 63);
  const y = Math.min(height - 45, Math.max(74, py - 24));
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = '#acd8ebbe';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(left, y);
  ctx.lineTo(end, y);
  ctx.lineTo(px, py);
  ctx.stroke();
  ctx.shadowColor = '#071428';
  ctx.shadowBlur = 6;
  ctx.fillStyle = '#e8f5ff';
  ctx.textAlign = 'left';
  ctx.font = 'bold ' + (width > 490 ? 14 : 12) + 'px "Microsoft YaHei",sans-serif';
  ctx.fillText('学生 ' + node.id, left, y - 8);
  ctx.fillStyle = '#a5c9dd';
  ctx.font = '12px "Microsoft YaHei",sans-serif';
  ctx.fillText('班级 ' + node.classId, left, y + 18);
  ctx.strokeStyle = '#eeffff';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(px, py, size + 4.5, 0, tau);
  ctx.stroke();
  ctx.strokeStyle = '#a4e3ff96';
  ctx.beginPath();
  ctx.arc(px, py, size + 9, -.55, 4.58);
  ctx.stroke();
  ctx.restore();
}
