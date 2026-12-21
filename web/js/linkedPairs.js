// null means no selection, an empty set is an explicitly empty result.
// Keep classmates together so that the network does not jump between classes.
export function playbackIds(nodes, selected, reversals, currentClass) {
  const cohort = nodes.filter(n => !selected || selected.has(n.id));
  const priority = node => {
    if (node.id === '423') return 0;
    if (node.id === '413') return 1;
    if (reversals.has(node.id)) return 2;
    return node.perceivedDecile == null ? 4 : 3;
  };
  const local = node => Number(node.classId === currentClass);
  const byId = new Intl.Collator('zh-CN', { numeric: true });
  return cohort.sort((a, b) => local(b) - local(a) || Number(a.classId) - Number(b.classId) ||
    priority(a) - priority(b) || byId.compare(a.id, b.id)).map(n => n.id);
}

// Missing ratings and nodes outside the network camera are intentionally
// one-sided. Never invent a second endpoint just to complete an animation.
export function linkedPairs(left, right, origin, rect, stacked) {
  const pairs = [];
  const local = p => ({ x: p.x - rect.left, y: p.y - rect.top });
  for (const [id, point] of left) {
    if (!right.has(id)) continue;
    const leftPoint = local(point), rightPoint = local(right.get(id));
    const [a, b] = origin === 'network' ? [rightPoint, leftPoint] : [leftPoint, rightPoint];
    const start = `M${a.x} ${a.y}`, end = `${b.x} ${b.y}`;
    const mx = (a.x + b.x) / 2;
    // On a phone the shared margin keeps the thread clear of both captions.
    const gutter = mx < rect.width / 2 ? 4 : rect.width - 4;
    const bend = Math.sign(b.y - a.y) * Math.min(40, Math.abs(b.y - a.y) / 2);
    const path = stacked
      ? `${start} Q${gutter} ${a.y} ${gutter} ${a.y + bend} V${b.y - bend} Q${gutter} ${b.y} ${end}`
      : `${start} C${mx} ${a.y} ${mx} ${b.y} ${end}`;
    pairs.push({ id, a, b, path, color: point.color });
  }
  return pairs;
}
