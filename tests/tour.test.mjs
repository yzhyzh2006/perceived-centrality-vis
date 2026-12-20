import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { detailCorner, labelPositions, smooth } from '../web/js/atlasLens.js';
import { transitionCells } from '../web/js/presentation.js';
import { ratingGroups } from '../web/js/ratingLegend.js';
import { chapters } from '../web/js/story.js';
import { guidance, tourClock } from '../web/js/tourTiming.js';

const { nodes } = JSON.parse(readFileSync(new URL('../web/data/centrality.json', import.meta.url)));
const counts = groups => Object.values(groups).map(ids => ids.length);

test('the atlas and analysis legend partition all students, including missing ratings', () => {
  const groups = ratingGroups(nodes, 'betweenness');
  assert.deepEqual(counts(groups), [222, 45, 207, 130]);
  assert.deepEqual(new Set(Object.values(groups).flat()), new Set(nodes.map(n => n.id)));
  const group71 = nodes.filter(n => n.classId === '71');
  const first = ratingGroups(group71, 'betweenness');
  const second = ratingGroups(group71, 'eigenvector');
  assert.deepEqual(counts(first), [17, 2, 10, 9]);
  assert.deepEqual(counts(second), [11, 2, 16, 9]);
  assert.deepEqual(first.missing, second.missing);
  assert.ok(first.under.includes('423') && second.over.includes('423'));
});

test('the two legend selections intersect at exactly the same 56 students as the flow', () => {
  const { under } = ratingGroups(nodes, 'betweenness');
  const { over } = ratingGroups(nodes, 'eigenvector');
  const both = under.filter(id => over.includes(id));
  assert.equal(both.length, 56);
  const flow = transitionCells(nodes, 'betweenness', 'eigenvector', 1);
  assert.deepEqual(new Set(both), new Set(flow[6].studentIds));
});

test('playback clock stays continuous at scene transitions and clamps frame overruns', () => {
  assert.equal(tourClock(chapters, 0, -1), '00:00 / 01:58');
  assert.equal(tourClock(chapters, 1, 0), '00:12 / 01:58');
  assert.equal(tourClock(chapters, 3, .99), '00:52 / 01:58');
  assert.equal(tourClock(chapters, 5, 18.25), '01:58 / 01:58');
  for (let i = 1; i < chapters.length; i++) {
    assert.equal(tourClock(chapters, i - 1, chapters[i - 1].duration), tourClock(chapters, i, 0));
  }
  assert.deepEqual(chapters.map(chapter => guidance[chapter.name].length), [4, 4, 5, 5, 6, 4]);
});

test('class zoom eases symmetrically and preserves its endpoints', () => {
  assert.equal(smooth(-.2), 0);
  assert.equal(smooth(1.1), 1);
  assert.equal(smooth(.5), .5);
  assert.ok(Math.abs(smooth(.2) + smooth(.8) - 1) < 1e-9);
});

test('the detail card leaves the hovered student and peer labels visible', () => {
  const a = { px: 80, py: 86 }, b = { px: 78, py: 300 }, c = { px: 590, py: 77 };
  const d = { px: 572, py: 292 };
  const pos = detailCorner(660, 400, 170, 92, 44, a, new Set([b, c]), [a, b, c, d]);
  assert.ok(pos.x > 400 && pos.y > 200);
  assert.ok(pos.y + 92 <= 400 - 42);
});

test('close neighbours receive distinct IDs clear of the card, the toolbar and each other', () => {
  const points = [[232, 180], [229, 164], [249, 162], [240, 194], [227, 210], [85, 180]]
    .map(([px, py]) => ({ px, py, size: 6 }));
  const card = { x: 8, y: 5, w: 120, h: 72 };
  const labels = labelPositions(points[0], new Set(points), 330, 300, 0, card);
  assert.equal(labels.length, points.length);
  assert.equal(labels[0].point, points[0]);
  for (const [i, { x, y }] of labels.entries()) {
    assert.ok(x >= 15 && x <= 315 && y >= 9 && y <= 252);
    assert.ok(x > 143 || y > 87);
    for (const other of labels.slice(i + 1)) {
      assert.ok(Math.abs(x - other.x) >= 30 || Math.abs(y - other.y) >= 19);
    }
  }
});
