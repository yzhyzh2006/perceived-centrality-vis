import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildPoints, tieOffsets } from '../web/js/scatter.js';
import { transitionCells } from '../web/js/presentation.js';

const { nodes } = JSON.parse(readFileSync(new URL('../web/data/centrality.json', import.meta.url)));
const screens = [[330, 238], [354, 325], [590, 272], [700, 450]];

test('tied students keep distinct positions inside their original decile cell', () => {
  for (const [w, h] of screens) {
    for (const metric of ['indegree', 'betweenness', 'eigenvector']) {
      const points = buildPoints({ nodes, metric, selectedIds: new Set() }, w, h);
      assert.equal(points.length, 474);
      assert.equal(new Set(points.map(p => p.value.join('/'))).size, points.length);
      for (const p of points) {
        assert.deepEqual(p.value.map(Math.round), [p.node.perceivedDecile, p.node.actualDeciles[metric]]);
      }
    }
  }
  for (const [dx, dy] of tieOffsets(3, 36, 23, true, 10)) assert.equal(dx, dy);
});

test('pinning a student lands on exact ranks without occupying another student’s position', () => {
  for (const id of ['423', '413']) {
    for (const [w, h] of screens) {
      for (const metric of ['indegree', 'betweenness', 'eigenvector']) {
        const points = buildPoints({ nodes, metric, selectedIds: new Set([id]) }, w, h);
        const last = points.at(-1);
        assert.equal(last.id, id);
        assert.deepEqual(last.value, [last.node.perceivedDecile, last.node.actualDeciles[metric]]);
        assert.equal(new Set(points.map(p => p.value.join('/'))).size, points.length);
      }
    }
  }
});

test('a 56-person brush keeps all jittered anchor positions and IDs stable', () => {
  const metric = 'betweenness';
  const ids = new Set(transitionCells(nodes, metric, 'eigenvector', 1)[6].studentIds);
  const points = selectedIds => buildPoints({ nodes, metric, selectedIds }, 330, 238);
  const marks = new Map(points(new Set()).map(p => [p.id, p.value]));
  const chosen = points(ids);
  assert.deepEqual(new Set(chosen.slice(-56).map(p => p.id)), ids);
  for (const p of chosen) assert.deepEqual(p.value, marks.get(p.id));
});
