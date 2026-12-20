import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { summarizeCoverage } from "../web/js/coverage.js";

const { nodes, edges } = JSON.parse(readFileSync(new URL("../web/data/centrality.json", import.meta.url)));

test("missing self-ratings remain part of the network, with unique rated recipients", () => {
  const { missingIds, recipientIds, involved, toRated } = summarizeCoverage(nodes, edges);
  assert.deepEqual([missingIds.length, involved, edges.length, toRated, recipientIds.length],
    [130, 373, 1737, 72, 64]);
  const rated = new Set(nodes.filter(n => Number.isFinite(n.perceivedDecile)).map(n => n.id));
  assert.ok(missingIds.every(id => !rated.has(id)));
  assert.ok(recipientIds.every(id => rated.has(id)));
});

test("class and community denominators use only nominations inside the active scope", () => {
  for (const [scope, expected] of [
    ["71", [9, 25, 94, 5, 5]],
    ["6", [5, 18, 317, 6, 6]],
    ["6:2", [0, 0, 65, 0, 0]],
    ["6:6", [1, 2, 56, 0, 0]],
  ]) {
    const roster = nodes.filter(n => n.classId === scope || n.communityId === scope);
    const ids = new Set(roster.map(n => n.id));
    const links = edges.filter(e => ids.has(e.source) && ids.has(e.target));
    const { missingIds, recipientIds, involved, toRated } = summarizeCoverage(roster, links);
    assert.deepEqual([missingIds.length, involved, links.length, toRated, recipientIds.length], expected);
  }
});

test("count missing-to-missing edges once and ignore incoming edges for recipient selection", () => {
  const roster = [null, undefined, 2, 6].map((perceivedDecile, id) => ({ id, perceivedDecile }));
  const links = [[0, 1], [1, 0], [0, 2], [1, 2], [3, 0], [2, 3]].map(([source, target]) => ({ source, target }));
  assert.deepEqual(summarizeCoverage(roster, links), {
    missingIds: [0, 1], recipientIds: [2], involved: 5, toRated: 2,
  });
  assert.deepEqual(summarizeCoverage(roster.slice(0, 1), []), {
    missingIds: [0], recipientIds: [], involved: 0, toRated: 0,
  });
});
