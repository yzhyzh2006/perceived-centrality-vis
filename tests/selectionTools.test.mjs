import assert from 'node:assert/strict';
import test from 'node:test';
import { combineSelection } from '../web/js/selectionTools.js';

test('plot operations use unique IDs without mutating the previous selection', () => {
  const current = new Set(['413', '423', '11:500']);
  const hits = ['423', '11:500', '12:500', '423'];
  assert.deepEqual(combineSelection(current, hits, 'replace'), ['423', '11:500', '12:500']);
  assert.deepEqual(combineSelection(current, hits, 'add'), ['413', '423', '11:500', '12:500']);
  assert.deepEqual(combineSelection(current, hits, 'subtract'), ['413']);
  assert.deepEqual(combineSelection(current, hits, 'intersect'), ['423', '11:500']);
  assert.deepEqual([...current], ['413', '423', '11:500']);
});

test('a second click on a single network node toggles only in replace mode', () => {
  const selected = new Set(['423']);
  assert.deepEqual(combineSelection(selected, ['423'], 'replace', true), []);
  assert.deepEqual(combineSelection(selected, ['423'], 'replace'), ['423']);
  assert.deepEqual(combineSelection(selected, ['423'], 'subtract', true), []);
  assert.deepEqual(combineSelection(selected, ['423'], 'add', true), ['423']);
  assert.deepEqual(combineSelection(selected, ['423'], 'intersect', true), ['423']);
});

test('empty brushes and disjoint selections respect the operation', () => {
  const selected = new Set(['423']);
  assert.deepEqual(combineSelection(selected, [], 'add'), ['423']);
  assert.deepEqual(combineSelection(selected, [], 'subtract'), ['423']);
  assert.deepEqual(combineSelection(selected, [], 'replace'), []);
  assert.deepEqual(combineSelection(selected, [], 'intersect'), []);
  assert.deepEqual(combineSelection(selected, ['413'], 'intersect'), []);
});
