// A transition is a correspondence between observations, never array indices.
export function matchingStudents(from, to, width, height) {
  const inside = p => p && Number.isFinite(p.x) && Number.isFinite(p.y) &&
    p.x >= 0 && p.x < width && p.y >= 0 && p.y < height;
  const paths = [];
  for (const [id, a] of from) {
    const b = to.get(id);
    if (!inside(a) || !inside(b)) continue;
    const length = Math.hypot(a.x - b.x, a.y - b.y);
    if (length < 3) continue;
    paths.push({ id, a, b, lift: Math.min(length * .16, 76, a.y * .72, b.y * .72) });
  }
  return paths;
}

export const motionOK = () => !matchMedia('(prefers-reduced-motion: reduce)').matches;

const idle = () => {};
let stop = idle;
export function cancelFlight() { stop(); }

// Draw one short, non-interactive trail per matching student. Coordinates are
// viewport pixels, so any change to the camera invalidates the whole animation.
export function flyStudents(from, to, { duration = 740 } = {}) {
  stop();
  if (!motionOK() || !from?.size || !to?.size) return idle;
  const paths = matchingStudents(from, to, innerWidth, innerHeight);
  if (!paths.length) return idle;
  const layer = document.createElement('canvas');
  const ratio = Math.min(devicePixelRatio || 1, 2);
  layer.width = Math.ceil(innerWidth * ratio);
  layer.height = Math.ceil(innerHeight * ratio);
  layer.setAttribute('aria-hidden', 'true');
  layer.className = 'student-flight';
  const ctx = layer.getContext('2d');
  ctx.scale(ratio, ratio);
  ctx.lineCap = 'round';
  const size = paths.length > 125 ? 2.5 : paths.length > 20 ? 3.8 : 5;
  const opacity = paths.length > 125 ? .69 : .95;
  let frame, start;
  function finish() {
    cancelAnimationFrame(frame);
    layer.remove();
    for (const event of events) window.removeEventListener(event, finish, true);
    if (stop === finish) stop = idle;
  }
  const events = ['pointerdown', 'wheel', 'resize', 'keydown', 'pagehide'];
  for (const event of events) window.addEventListener(event, finish, true);
  stop = finish;
  document.body.append(layer);
  function paint(time) {
    start ??= time;
    const elapsed = (time - start) / duration;
    if (elapsed >= 1) return finish();
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const [i, { a, b, lift }] of paths.entries()) {
      const t = Math.min(1, Math.max(0, (elapsed - .12 * i / paths.length) / .88));
      if (t <= 0 || t >= 1) continue;
      const ease = v => v * v * (3 - 2 * v);
      const p = ease(t), q = ease(Math.max(0, t - .05));
      const x = v => a.x + (b.x - a.x) * v;
      const y = v => a.y + (b.y - a.y) * v - 4 * lift * v * (1 - v);
      const alpha = opacity * Math.min(1, t * 9, (1 - t) * 6);
      const color = (p < .5 ? a.color : b.color) || '#37c7b4';
      ctx.globalAlpha = alpha * .38;
      ctx.lineWidth = size * 1.35;
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(x(q), y(q));
      ctx.lineTo(x(p), y(p));
      ctx.stroke();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x(p), y(p), size, 0, Math.PI * 2);
      ctx.fill();
      if (paths.length < 100) {
        ctx.strokeStyle = '#ffffffca';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }
    frame = requestAnimationFrame(paint);
  }
  frame = requestAnimationFrame(paint);
  return finish;
}
