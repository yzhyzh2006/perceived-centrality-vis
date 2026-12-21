import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { matchingStudents } from '../web/js/motion.js';
import { overlapGroups } from '../web/js/overlap.js';
import { defaultTrace, groupByGap, traceCohort } from '../web/js/traceData.js';

const { nodes } = JSON.parse(readFileSync(new URL('../web/data/centrality.json', import.meta.url)));
const one = (x, y) => new Map([['423', { x, y }]]);

test('match the same IDs across reordered charts, including students sharing a pixel', () => {
  const source = Object.freeze({ x: 10, y: 70, color: '#69beff' });
  const from = new Map([['423', source], ['413', source], ['7', source]]);
  const to = new Map([
    [7, { x: 55, y: 45 }],
    ['413', { x: 60, y: 30, color: '#ffa07c' }],
    ['423', { x: 60, y: 80, color: '#65bfff' }],
    ['new', { x: 70, y: 80 }],
  ]);
  const paths = matchingStudents(from, to, 100, 100);
  assert.equal(paths.length, 2);
  assert.deepEqual(new Set(paths.map(p => p.id)), new Set(['423', '413']));
  for (const { id, a, b } of paths) {
    assert.deepEqual(a, source);
    assert.deepEqual(b, to.get(id));
  }
  assert.deepEqual(matchingStudents(from, new Map(), 100, 100), []);
});

test('both endpoints must lie in the visible, half-open viewport', () => {
  const center = one(50, 40);
  const invalidPoints = [
    null, undefined, {}, { x: null, y: 30 }, { x: 25, y: '42' },
    { x: -1, y: 30 }, { x: 20, y: -1 }, { x: 100, y: 30 }, { x: 10, y: 80 },
    { x: NaN, y: 30 }, { x: 5, y: Infinity }, { x: -Infinity, y: 0 },
  ];
  for (const point of invalidPoints) {
    const invalid = new Map([['423', point]]);
    assert.deepEqual(matchingStudents(invalid, center, 100, 80), []);
    assert.deepEqual(matchingStudents(center, invalid, 100, 80), []);
  }
  assert.equal(matchingStudents(one(0, 0), one(99.9, 79.9), 100, 80).length, 1);
  assert.deepEqual(matchingStudents(center, one(10, 20), 0, 0), []);
});

test('short movements are skipped and the arc stays on screen in both directions', () => {
  const center = one(100, 100);
  assert.deepEqual(matchingStudents(center, center, 1500, 800), []);
  assert.deepEqual(matchingStudents(center, one(102, 102), 1500, 800), []);
  assert.equal(matchingStudents(center, one(100, 103), 1500, 800).length, 1);
  for (const [from, to] of [[one(0, 0), center], [one(80, 2), center], [center, one(1400, 770)]]) {
    const [path] = matchingStudents(from, to, 1500, 800);
    const [reverse] = matchingStudents(to, from, 1500, 800);
    assert.equal(path.lift, reverse.lift);
    assert.ok(path.lift >= 0 && path.lift <= Math.min(76, path.a.y, path.b.y));
    if (path.a.y > 0) assert.ok(path.lift > 0);
  }
});

test('track the 19 students who underestimate indegree in the 56-person ribbon as the threshold rises', () => {
  const cohort = traceCohort(nodes, defaultTrace(nodes));
  const { under } = groupByGap(cohort.valid, 'indegree');
  const anchors = (ids, x) => new Map(ids.map((id, i) => [id, { x, y: 20 + i * 3 }]));
  const ribbon = anchors(cohort.valid.map(n => n.id), 20);
  const traces = anchors(under.map(n => n.id), 180);
  const paths = matchingStudents(ribbon, traces, 800, 500);
  assert.equal(ribbon.size, 56);
  assert.equal(paths.length, 19);
  assert.ok(paths.some(p => p.id === '423'));
  assert.ok(!paths.some(p => p.id === '413'));
  for (const [i, expected] of [19, 12, 5, 2, 0].entries()) {
    const { groups } = overlapGroups(cohort.nodes, i + 1);
    const columns = anchors(groups.flatMap(g => g.ids), 430);
    const arrived = matchingStudents(traces, columns, 800, 500);
    assert.equal(arrived.length, expected);
    assert.ok(arrived.every(p => traces.has(p.id)));
    if (i === 1) {
      const ids = new Set(arrived.map(p => p.id));
      assert.deepEqual(groups.map(g => g.ids.filter(id => ids.has(id)).length), [0, 7, 0, 3, 0, 2]);
    }
  }
});
