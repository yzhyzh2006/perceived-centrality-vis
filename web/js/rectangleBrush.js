// Both charts share a one-shot brush. The sibling overlay keeps drag gestures
// away from ECharts' pan, click and hover handlers, including on touch screens.
let cancelActive;

export function createRectangleBrush(chart, button, getPoints, onSelect, onPreview) {
  const layer = document.createElement('div');
  const box = document.createElement('div');
  const badge = document.createElement('span');
  layer.className = 'brush-layer';
  layer.hidden = true;
  box.className = 'brush-box';
  box.hidden = true;
  badge.textContent = '拖动框选 · 松开确认';
  layer.append(box, badge);
  chart.getDom().parentElement.append(layer);
  const label = button.querySelector('span');
  let drag;

  function cancel() {
    if (cancelActive !== cancel) return;
    cancelActive = null;
    drag = null;
    onPreview?.([]);
    layer.hidden = box.hidden = true;
    button.setAttribute('aria-pressed', 'false');
    label.textContent = '框选';
    document.removeEventListener('keydown', escape);
  }
  function escape(event) {
    if (event.key === 'Escape') cancel();
  }
  button.addEventListener('click', () => {
    if (!layer.hidden) return cancel();
    cancelActive?.();
    cancelActive = cancel;
    chart.dispatchAction({ type: 'hideTip' });
    layer.hidden = false;
    badge.textContent = '拖动框选 · 松开确认';
    label.textContent = '取消';
    button.setAttribute('aria-pressed', 'true');
    document.addEventListener('keydown', escape);
  });

  function position(event) {
    const rect = layer.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(rect.width, event.clientX - rect.left)),
      y: Math.max(0, Math.min(rect.height, event.clientY - rect.top)),
    };
  }
  function update(event) {
    const { x, y } = position(event);
    const left = Math.min(drag.x, x), right = Math.max(drag.x, x);
    const top = Math.min(drag.y, y), bottom = Math.max(drag.y, y);
    Object.assign(box.style, {
      left: left + 'px', top: top + 'px',
      width: right - left + 'px', height: bottom - top + 'px',
    });
    box.hidden = false;
    const ids = drag.points.filter(p => p.x >= left && p.x <= right && p.y >= top && p.y <= bottom)
      .map(p => p.id);
    badge.textContent = '已框选 ' + ids.length + ' 人';
    onPreview?.(ids, true);
    return ids;
  }

  layer.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || drag) return;
    layer.setPointerCapture(event.pointerId);
    drag = { ...position(event), pointer: event.pointerId, points: getPoints() };
    update(event);
  });
  layer.addEventListener('pointermove', event => {
    if (drag?.pointer === event.pointerId) update(event);
  });
  layer.addEventListener('pointerup', event => {
    if (drag?.pointer !== event.pointerId) return;
    const ids = update(event);
    cancel();
    onSelect(ids);
  });
  layer.addEventListener('lostpointercapture', event => {
    if (drag?.pointer === event.pointerId) cancel();
  });
  layer.addEventListener('pointercancel', cancel);

  return {
    cancel,
    refresh(disabledReason = '') {
      cancel();
      button.disabled = Boolean(disabledReason);
      button.title = disabledReason || '拖动矩形选择学生，按 Esc 取消';
    },
  };
}
