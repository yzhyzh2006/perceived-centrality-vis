import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { defaultTrace, groupByGap, traceCohort } from '../web/js/traceData.js';
import { overlapGroups } from '../web/js/overlap.js';

const { nodes } = JSON.parse(readFileSync(new URL('../web/data/centrality.json', import.meta.url)));

test('the 56-person ribbon splits by indegree, preserving both students and the overlap IDs', () => {
  const cohort = traceCohort(nodes, defaultTrace(nodes));
  assert.deepEqual(cohort.axes, ['betweenness', 'eigenvector', 'indegree']);
  assert.equal(cohort.nodes.length, 56);
  const { over, equal, under } = groupByGap(cohort.valid, 'indegree');
  assert.deepEqual([over.length, equal.length, under.length], [30, 7, 19]);
  assert.equal(under.find(n => n.id === '423').gaps.indegree, -5);
  assert.equal(over.find(n => n.id === '413').gaps.indegree, 2);
  const { groups } = overlapGroups(cohort.nodes, 1);
  for (const [index, members] of [[0, over], [1, under], [3, equal]]) {
    assert.deepEqual(new Set(members.map(n => n.id)), new Set(groups[index].ids));
  }
});

test('opening the full sample does not mutate scope, selected IDs or the threshold', () => {
  const preset = { ...defaultTrace(nodes), ids: ['423', '426', '423'], classId: '71', communityId: '71:3', threshold: 4 };
  const all = traceCohort(nodes, preset, true);
  assert.deepEqual([all.nodes.length, all.valid.length, all.classId, all.communityId], [604, 474, null, null]);
  const selected = traceCohort(nodes, preset);
  assert.deepEqual([selected.classId, selected.communityId, selected.threshold], ['71', '71:3', 4]);
  assert.deepEqual(selected.nodes.map(n => n.id).sort(), ['423', '426']);
});

test('the trace always has three distinct axes and excludes unscored paths', () => {
  const missing = nodes.find(n => n.perceivedDecile === null);
  const preset = { ...defaultTrace(nodes), ids: [missing.id], metric: 'eigenvector' };
  const cohort = traceCohort(nodes, preset);
  assert.equal(new Set(cohort.axes).size, 3);
  assert.equal(cohort.valid.length, 0);
  assert.deepEqual(groupByGap(cohort.nodes, 'indegree'), { over: [], equal: [], under: [] });
});
