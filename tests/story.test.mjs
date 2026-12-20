import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { simulateRemoval } from "../web/js/networkExperiment.js";
import {
  countReversals, groupCrossCommunityReversals, transitionCells,
} from "../web/js/presentation.js";

const { nodes, edges } = JSON.parse(readFileSync(new URL("../web/data/centrality.json", import.meta.url)));
const comparison = { metric: "betweenness", comparisonMetric: "eigenvector", threshold: 1 };

test("flow cohorts and matrix cells partition paired ratings at all nine thresholds", () => {
  for (const [metric, comparisonMetric] of [
    ["betweenness", "eigenvector"], ["indegree", "betweenness"], ["indegree", "eigenvector"],
  ]) {
    for (let threshold = 1; threshold <= 9; threshold++) {
      const reversal = countReversals(nodes, { metric, comparisonMetric, threshold });
      const cells = transitionCells(nodes, metric, comparisonMetric, threshold);
      const ids = cells.flatMap(cell => cell.studentIds);
      assert.equal(ids.length, 474);
      assert.equal(new Set(ids).size, reversal.eligibleCount);
      assert.deepEqual(new Set([...cells[6].studentIds, ...cells[2].studentIds]), reversal.ids);
      for (const cell of cells) assert.equal(cell.value[2], cell.studentIds.length);
    }
  }
});

test("both bridge students belong to the 56-person cohort and still reverse at threshold two", () => {
  const cells = transitionCells(nodes, "betweenness", "eigenvector", 1);
  assert.deepEqual(cells[6].value, [0, 2, 56]);
  assert.deepEqual(cells[2].value, [2, 0, 54]);
  const strict = countReversals(nodes, { ...comparison, threshold: 2 });
  assert.equal(strict.count, 49);
  for (const id of ["423", "413"]) {
    assert.ok(cells[6].studentIds.includes(id));
    assert.ok(strict.ids.has(id));
  }
  assert.equal(countReversals(nodes, { ...comparison, metric: "indegree" }).count, 66);
});

test("a missing counterpart cannot become the middle group, a zero gap can", () => {
  const sample = [null, undefined, 0, 1, 2].map((a, id) => ({ id, gaps: { a, b: -2 } }));
  const cells = transitionCells(sample, "a", "b", 2);
  assert.deepEqual(cells[5].studentIds, [2, 3]);
  assert.deepEqual(cells[2].studentIds, [4]);
  assert.equal(countReversals(sample, { metric: "a", comparisonMetric: "b", threshold: 2 }).eligibleCount, 3);
});

test("class 71 removals compare directed reachability for the same surviving endpoints", () => {
  const roster = nodes.filter(n => n.classId === "71");
  const ids = new Set(roster.map(n => n.id));
  const links = edges.filter(edge => ids.has(edge.source));
  assert.deepEqual([roster.length, links.length], [38, 94]);
  for (const [id, pairs, components, largest] of [["423", 521, 2, 35], ["413", 663, 1, 37]]) {
    const { actualDeciles } = roster.find(n => n.id === id);
    assert.deepEqual([actualDeciles.betweenness, actualDeciles.eigenvector], [10, 1]);
    const result = simulateRemoval(roster, links, id);
    assert.equal(result.nodes.length, 37);
    assert.equal(result.before.pairs, 681);
    assert.deepEqual(result.after, { pairs, components, largest });
  }
});

test("the class comparison exposes both one-person denominators", () => {
  function summary(classId) {
    const members = nodes.filter(n => n.classId === classId);
    const reversal = countReversals(members, comparison);
    const groups = groupCrossCommunityReversals({ ...comparison, nodes: members, reversal }, "share");
    return groups.map(group => [group.studentIds.length, group.total]);
  }
  assert.deepEqual(summary("5"), [[3, 10], [4, 7], [1, 1]]);
  assert.deepEqual(summary("7"), [[8, 21], [1, 24], [1, 1]]);
});
