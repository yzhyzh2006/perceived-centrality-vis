import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { communityProfiles, gapBins, gapSelection, summarizeGaps } from '../web/js/gapData.js';
import { METRICS } from '../web/js/presentation.js';

const { nodes, classes } = JSON.parse(readFileSync(new URL('../web/data/centrality.json', import.meta.url)));
const eigen = 'eigenvector', betw = 'betweenness';
const roster = nodes.filter(n => n.classId === '71');

test('opposite signed errors cancel, absolute errors and ties survive', () => {
  const s = summarizeGaps(roster, eigen);
  assert.deepEqual([s.valid.length, s.signed, s.absolute, s.under, s.equal, s.over], [29, 0, 120 / 29, 11, 2, 16]);
  const all = summarizeGaps(nodes, betw);
  assert.deepEqual([all.valid.length, all.signed, all.absolute], [474, -11 / 474, 1411 / 474]);
  assert.equal(gapSelection(all.valid, betw, 'absolute', 3).size, 251);
  assert.equal(gapSelection(all.valid, betw, 'absolute', 5).size, 105);
  assert.equal(gapSelection(s.valid, eigen, 'gap', 0).size, 2);
});

test('both dot layouts partition the same IDs including tied ranks and empty columns', () => {
  for (const metric of Object.keys(METRICS)) {
    for (const { classId } of classes) {
      const { valid } = summarizeGaps(nodes.filter(n => n.classId === classId), metric);
      for (const byRank of [true, false]) {
        const bins = gapBins(valid, metric, byRank);
        assert.equal(bins.length, byRank ? 10 : 19);
        assert.equal(bins.flatMap(bin => bin.members).length, valid.length);
        for (const bin of bins) {
          assert.deepEqual(new Set(bin.members.map(n => n.id)),
            gapSelection(valid, metric, byRank ? 'rank' : 'gap', bin.value));
        }
      }
    }
  }
  const s = summarizeGaps(roster, eigen);
  const ids = gapSelection(s.valid, eigen, 'rank', 1);
  const samePeople = roster.filter(n => ids.has(n.id));
  assert.equal(ids.size, 15);
  assert.equal(summarizeGaps(samePeople, eigen).over, 15);
  assert.equal(summarizeGaps(samePeople, betw).under, 9);
  assert.ok(ids.has('413') && ids.has('423'));
});

test('excluding the two extreme ranks changes the class 71 signed mean, not the underlying sample', () => {
  const { valid } = summarizeGaps(roster, eigen);
  const ids = gapSelection(valid, eigen, 'middle');
  const middle = summarizeGaps(valid.filter(n => ids.has(n.id)), eigen);
  assert.deepEqual([ids.size, middle.signed, middle.absolute], [11, -40 / 11, 48 / 11]);
  assert.deepEqual(['under', 'equal', 'over'].map(v => gapSelection(valid, eigen, 'sign', v).size), [11, 2, 16]);
  assert.equal(valid.length, 29);
  assert.equal(gapSelection(valid, eigen, 'rank', 10).size, 3);
});

test('community comparison uses the same students on every axis and retains the full denominator', () => {
  const [a, b] = communityProfiles(nodes, '6');
  assert.deepEqual([a.number, a.valid.length, a.total, b.number, b.valid.length, b.total], [2, 21, 21, 6, 14, 15]);
  assert.deepEqual([a.scores[eigen].self, b.scores[eigen].self], [125 / 21, 83 / 14]);
  assert.deepEqual([a.scores[eigen].signed, b.scores[eigen].signed], [55 / 21, -27 / 14]);
  assert.deepEqual([a.scores[betw].signed, b.scores[betw].signed], [-9 / 21, -2 / 14]);
  const missing = { ...a.valid[0], gaps: { ...a.valid[0].gaps, [betw]: null } };
  const [group] = communityProfiles([missing], '6');
  assert.equal(group.total, 1);
  assert.equal(group.scores[eigen].signed, null);
  const groups = classes.flatMap(({ classId }) => communityProfiles(nodes, classId));
  assert.equal(groups.length, 78);
  assert.equal(groups.filter(g => g.valid.length === 0).length, 2);
  assert.equal(groups.filter(g => g.valid.length < 5).length, 34);
});
