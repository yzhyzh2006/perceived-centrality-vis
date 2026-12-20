import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { linkedPairs, playbackIds } from '../web/js/linkedPairs.js';
import { countReversals, transitionCells } from '../web/js/presentation.js';
import { labelPositions } from '../web/js/atlasLens.js';
import { freeCorner } from '../web/js/networkMap.js';

const { nodes } = JSON.parse(readFileSync(new URL('../web/data/centrality.json', import.meta.url)));
const primary = 'betweenness', comparison = 'eigenvector';
const reversal = countReversals(nodes, { metric: primary, comparisonMetric: comparison, threshold: 1 });
const selected = new Set(transitionCells(nodes, primary, comparison, 1)[6].studentIds);
const getNode = new Map(nodes.map(n => [n.id, n]));
const rect = { left: 30, top: -180, width: 700 };
const anchor = (x, y) => ({ x, y, r: 4, color: '#69c7ff' });

test('zooming near a selected student moves the inset only if its corner covers a target', () => {
  const focus = { px: 271, py: 210, size: 13 };
  const neighbor = { px: 251, py: 41, size: 8 };
  assert.equal(freeCorner('se', [focus], 300, 240, 90, 70), 'ne');
  assert.equal(freeCorner('se', [focus, neighbor], 300, 240, 90, 70), 'sw');
  assert.equal(freeCorner('sw', [neighbor], 300, 240, 90, 70), 'sw');
});

test('the 56-person playback starts at the visible class, keeps its members, and does not mutate the selection', () => {
  const before = [...selected];
  for (const [classId, count] of [['71', 9], ['6', 12], ['7', 2]]) {
    const playback = playbackIds(nodes, selected, reversal.ids, classId);
    assert.equal(playback.length, 56);
    assert.deepEqual(new Set(playback), selected);
    assert.equal(playback.findIndex(id => getNode.get(id).classId !== classId), count);
    if (classId === '71') assert.deepEqual(playback.slice(0, 2), ['423', '413']);
  }
  assert.deepEqual([...selected], before);
});

test('the intersection follows IDs across classes, including students sharing a plotted position', () => {
  const scatter = new Map([...selected].map(id => [id, anchor(80, 10)]));
  for (const [classId, count] of [['71', 9], ['6', 12], ['7', 2]]) {
    const network = new Map(nodes.filter(n => n.classId === classId).reverse().map((n,i) => [n.id, anchor(420 + i, 120)]));
    const matches = linkedPairs(scatter, network, 'scatter', rect, false);
    assert.equal(matches.length, count);
    for (const { id, a, b } of matches) {
      assert.ok(selected.has(id));
      assert.equal(getNode.get(id).classId, classId);
      assert.deepEqual(a, { x: 50, y: 190 });
      assert.deepEqual(b, { x: network.get(id).x - 30, y: 300 });
    }
  }
});

test('a network gesture reverses the path, and a phone uses a gutter instead of crossing the footnotes', () => {
  const scatter = new Map([['413', anchor(130, 45)]]);
  const network = new Map([['413', anchor(250, 490)]]);
  for (const stacked of [false, true]) {
    const [l] = linkedPairs(scatter, network, 'scatter', rect, stacked);
    const [r] = linkedPairs(scatter, network, 'network', rect, stacked);
    assert.deepEqual(l.a, r.b);
    assert.deepEqual(l.b, r.a);
    assert.equal(r.path.startsWith('M220 670 '), true);
    assert.equal(r.path.includes(' V'), stacked);
    assert.ok(!r.path.includes('NaN'));
  }
});

test('an empty comparison and no selection are distinct, and a missing rating has no invented scatter match', () => {
  assert.deepEqual(playbackIds(nodes, new Set(), reversal.ids, '71'), []);
  const all = playbackIds(nodes, null, reversal.ids, '71');
  assert.equal(new Set(all).size, 604);
  const scatter = new Map(nodes.filter(n => n.perceivedDecile != null).map(n => [n.id, anchor(130, 45)]));
  const network = new Map(nodes.map(n => [n.id, anchor(440, 235)]));
  assert.equal(linkedPairs(scatter, network, 'network', rect, false).length, 474);
  network.delete('423');
  assert.equal(linkedPairs(scatter, network, 'network', rect, false).length, 473);
  assert.ok(all.includes('440') && !scatter.has('440'));
});

test('compound student IDs stay distinct in playback and fit their network labels', () => {
  const ids = new Set(['2:515', '11:515']);
  assert.deepEqual(playbackIds(nodes, ids, reversal.ids, '11'), ['11:515', '2:515']);
  const point = { px: 42, py: 120, size: 8, node: getNode.get('11:515') };
  const [tag] = labelPositions(point, new Set(), 285, 250, 0, { x: 0, y: 0, w: 0, h: 0 });
  assert.ok(tag.half > 21 && tag.x >= tag.half && tag.x + tag.half <= 285);
});
