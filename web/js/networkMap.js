// Keep the reset control stationary until a highlighted mark needs its corner.
export function freeCorner(current, points, width, height, w, h) {
  const corners = new Set([current, 'se', 'ne', 'sw', 'nw']);
  let best = current, fewest = Infinity;
  for (const corner of corners) {
    let hits = 0;
    for (const { px, py, size } of points) {
      if (px < 0 || py < 0 || px > width || py > height) continue;
      const dx = corner.endsWith('e') ? width - px : px;
      const dy = corner.startsWith('s') ? height - py : py;
      if (dx < w + size + 29 && dy < h + size + 25) hits++;
    }
    if (!hits) return corner;
    if (hits < fewest) { fewest = hits; best = corner; }
  }
  return best;
}

// Reproject the current canvas corners onto the original graph. The fitted
// network is not always centered in the canvas (labels need extra headroom).
function cameraBounds(coords, width, height) {
  const home = pixel => coords.dataToPoint(coords.pointToData(pixel), true);
  const [x, y] = home([0, 0]);
  const [right, bottom] = home([width, height]);
  const distance = Math.max(Math.abs(x), Math.abs(y), Math.abs(right - width), Math.abs(bottom - height));
  if (!Number.isFinite(distance) || distance < 0.5) return null;
  return { x, y, right, bottom };
}

export function createNetworkMap(container, chart) {
  const map = document.createElement('div');
  map.className = 'network-map';
  map.hidden = true;
  map.innerHTML = `
    <svg aria-hidden="true" viewBox="0 0 112 64">
      <rect class="network-map-home"/>
      <rect class="network-map-window"/>
      <path class="network-map-dots"/>
      <path class="network-map-selected"/>
    </svg>
    <div><span></span><button type="button" title="恢复默认缩放与位置" aria-label="复位关系网视角">复位</button></div>`;
  // Keep the button outside ECharts so pressing it cannot clear a selection.
  container.after(map);
  const [home, camera, dots, selected] = map.querySelector('svg').children;
  const zoom = map.querySelector('span');
  const button = map.querySelector('button');

  function hide() {
    map.hidden = true;
    map.dataset.corner = 'se';
    button.onclick = null;
  }

  function avoid(points) {
    if (map.hidden || !points.length || map.matches(':hover')) return;
    const corner = freeCorner(map.dataset.corner || 'se', points,
      chart.getWidth(), chart.getHeight(), map.offsetWidth, map.offsetHeight);
    if (corner !== map.dataset.corner) map.dataset.corner = corner;
  }

  function update(layout, selectedIds, reset) {
    const width = chart.getWidth(), height = chart.getHeight();
    const coords = chart.getModel().getSeriesByIndex(0)?.coordinateSystem;
    if (!layout || !width || !height || !coords) return hide();
    const bounds = cameraBounds(coords, width, height);
    if (!bounds) return hide();

    // Fit the union so even a view panned entirely off the network is visible.
    const { x, y, right, bottom } = bounds;
    const left = Math.min(0, x), top = Math.min(0, y);
    const w = Math.max(width, right) - left, h = Math.max(height, bottom) - top;
    const scale = Math.min(104 / w, 56 / h);
    const px = value => 56 + (value - left - w / 2) * scale;
    const py = value => 32 + (value - top - h / 2) * scale;
    function rectangle(element, x, y, w, h) {
      element.setAttribute('x', px(x));
      element.setAttribute('y', py(y));
      element.setAttribute('width', w * scale);
      element.setAttribute('height', h * scale);
    }
    rectangle(home, 0, 0, width, height);
    rectangle(camera, x, y, right - x, bottom - y);

    // Two paths of round-capped dots avoid rebuilding one SVG node per student
    // on every drag. Paint the selection last so it stays visible in a group.
    let regular = '', active = '';
    for (const [id, point] of layout.positions) {
      if (id === layout.removedId) continue;
      const [u, v] = coords.dataToPoint([point.x, point.y], true);
      const dot = `M${px(u).toFixed(2)} ${py(v).toFixed(2)}h.01`;
      if (selectedIds.has(id)) active += dot;
      else regular += dot;
    }
    dots.setAttribute('d', regular);
    selected.setAttribute('d', active);
    zoom.textContent = Math.round(coords.getZoom() * 100) + '%';
    button.onclick = reset;
    map.hidden = false;
  }

  return { update, hide, avoid };
}
