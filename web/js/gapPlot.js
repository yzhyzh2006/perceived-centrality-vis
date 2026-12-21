import { formatGap, gapCategory } from './presentation.js';
import { gapBins } from './gapData.js';

export function createGapPlot(plot, select) {
  const layer = plot.querySelector('.gap-dots');
  const columns = plot.querySelector('.gap-columns');
  const note = plot.querySelector('.gap-axis');
  const dots = new Map();
  let bins = [];
  let metric, byRank, selected;
  const caption = value => byRank ? `实际第 ${value} 档` : `偏差 ${formatGap(value)} 档`;
  function describe(bin) {
    const count = bin.members.filter(n => selected?.has(n.id)).length;
    return `${caption(bin.value)} · ${bin.members.length} 人` + (selected ? ` · 其中选中 ${count} 人` : '');
  }
  function resetNote() {
    note.textContent = byRank ? '实际档位  ·  1 最低，10 最高' : '偏差档位  ·  自评 − 实际';
  }

  // All non-empty columns share one dot size and packing width. Each dot
  // retains its identity while it travels between the two coordinate systems.
  function layout() {
    const { clientWidth: width, clientHeight: height } = layer;
    if (!width || !height || !bins.length) return;
    const band = width / bins.length;
    const max = Math.max(1, ...bins.map(b => b.members.length));
    const area = height - 34;
    let across = 1;
    const space = n => Math.min(band * .84 / n, area / Math.ceil(max / n));
    while (across < max && space(across + 1) > space(across)) across++;
    const step = Math.min(22, space(across));
    const rowStep = Math.min(50, area / Math.ceil(max / across));
    const diameter = Math.min(19, step * .82);
    layer.style.setProperty('--diameter', diameter + 'px');
    bins.forEach((bin, index) => {
      const rows = Math.ceil(bin.members.length / across);
      const y = i => height - (i + .5) * rowStep;
      const button = columns.children[index];
      button.style.setProperty('--stack', (rows ? height - y(rows - 1) + diameter / 2 : 0) + 'px');
      // A sweep from zero outwards for signed gaps, and left to right for ranks.
      const delay = (byRank ? index : Math.abs(bin.value)) * 27;
      button.style.setProperty('--delay', delay + 'ms');
      bin.members.forEach((node, i) => {
        const row = Math.floor(i / across);
        const rowLength = Math.min(across, bin.members.length - row * across);
        const x = (index + .5) * band + (i % across - (rowLength - 1) / 2) * step;
        const dot = dots.get(node.id);
        dot.style.setProperty('--delay', (delay + Math.min(6, row) * 18) + 'ms');
        dot.style.transform = `translate(${x}px,${y(row)}px)`;
        dot.dataset.sign = gapCategory(node.gaps[metric]);
        dot.classList.toggle('gap-muted', !!selected && !selected.has(node.id));
      });
    });
  }
  const observer = new ResizeObserver(layout);
  observer.observe(layer);
  function draw(nodes, key, rank, ids) {
    metric = key;
    byRank = rank;
    selected = ids;
    bins = gapBins(nodes, metric, byRank);
    layer.classList.toggle('gap-dense', nodes.length > 120);
    plot.classList.toggle('has-selection', !!ids);
    const visible = new Set(nodes.map(n => n.id));
    for (const [id, dot] of dots) {
      if (!visible.has(id)) { dot.remove(); dots.delete(id); }
    }
    for (const { id } of nodes) {
      if (dots.has(id)) continue;
      const dot = document.createElement('i');
      dots.set(id, dot);
      layer.append(dot);
    }
    resetNote();
    columns.classList.toggle('by-rank', byRank);
    if (columns.childElementCount !== bins.length) columns.replaceChildren(...bins.map(() => document.createElement('button')));
    bins.forEach((bin, index) => {
      const button = columns.children[index];
      const count = bin.members.length;
      button.type = 'button';
      button.disabled = !count;
      button.classList.toggle('gap-included', !!ids && bin.members.some(n => ids.has(n.id)));
      button.dataset.sign = byRank ? 'rank' : gapCategory(bin.value);
      button.setAttribute('aria-label', describe(bin));
      button.setAttribute('aria-pressed', String(!!count && count === ids?.size && bin.members.every(n => ids.has(n.id))));
      // Keep each count in place while selection or the metric changes.
      if (!button.firstElementChild) button.innerHTML = `<b></b><span>${byRank ? bin.value : formatGap(bin.value)}</span>`;
      button.firstElementChild.textContent = count || '';
      button.onpointerenter = button.onfocus = () => { note.textContent = describe(bin); };
      button.onpointerleave = button.onblur = resetNote;
      button.onclick = () => select(rank ? 'rank' : 'gap', bin.value);
    });
    layout();
  }
  function anchors() {
    const map = new Map();
    for (const [id, dot] of dots) {
      if (selected && !selected.has(id)) continue;
      // A second interaction can arrive while a dot is still moving.
      const { left, top, width, height } = dot.getBoundingClientRect();
      if (!width || !height) continue;
      map.set(id, { x: left + width / 2, y: top + height / 2, color: getComputedStyle(dot).backgroundColor });
    }
    return map;
  }
  return { draw, anchors, disconnect: () => observer.disconnect() };
}
