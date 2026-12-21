import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { overlapGroups } from '../web/js/overlap.js';

const { nodes } = JSON.parse(readFileSync(new URL('../web/data/centrality.json', import.meta.url)));

test('the 277 pairwise reversals involve 155 distinct students', () => {
  const result = overlapGroups(nodes, 1);
  assert.equal(result.eligible, 474);
  assert.deepEqual(result.totals, [110, 101, 66]);
  assert.equal(result.occurrences, 277);
  assert.equal(result.ids.length, 155);
  assert.equal(result.repeated, 122);
  assert.deepEqual(result.groups.map(g => g.ids.length), [63, 30, 29, 17, 9, 7]);
});

test('a fixed cohort can split into different groups at higher thresholds', () => {
  const cohort = nodes.filter(n => n.gaps.betweenness < 0 && n.gaps.eigenvector > 0);
  const current = overlapGroups(cohort, 1);
  assert.equal(cohort.length, 56);
  assert.deepEqual(current.groups.map(g => g.ids.length), [30, 19, 0, 7, 0, 0]);
  assert.ok(current.groups[0].ids.includes('413'));
  assert.ok(current.groups[1].ids.includes('423'));
  const strict = overlapGroups(cohort, 4);
  assert.equal(strict.eligible, 56);
  assert.deepEqual(strict.groups[1].ids, ['423']);
  assert.ok(strict.groups[3].ids.includes('413'));
});

test('six disjoint columns partition all reversal IDs at every allowed threshold', () => {
  const expected = [155, 76, 31, 6, 0, 0, 0, 0, 0];
  for (const [i, count] of expected.entries()) {
    const { groups, ids, repeated } = overlapGroups(nodes, i + 1);
    const entries = groups.flatMap(g => g.ids);
    assert.equal(entries.length, count);
    assert.deepEqual(new Set(entries), new Set(ids));
    assert.equal(new Set(entries).size, count);
    assert.equal(groups.filter(g => g.indices.length === 2).flatMap(g => g.ids).length, repeated);
  }
});

test('exclude incomplete ratings even where a single pair would be valid', () => {
  const rows = [0, null, undefined, NaN, Infinity].map((indegree, i) => ({
    id: String(i), gaps: { indegree, betweenness: 4, eigenvector: -2 },
  }));
  const result = overlapGroups(rows, 2);
  assert.equal(result.eligible, 1);
  assert.deepEqual(result.totals, [1, 0, 0]);
  assert.deepEqual(result.ids, ['0']);
  assert.deepEqual(overlapGroups([], 1).ids, []);
});
