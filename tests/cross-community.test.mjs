import assert from "node:assert/strict";
import test from "node:test";
import { groupCrossCommunityReversals } from "../web/js/presentation.js";

function student(id, ratio, primary = -4, comparison = 5) {
  return {
    id,
    crossCommunityNeighborRatio: ratio,
    gaps: { betweenness: primary, eigenvector: comparison },
  };
}

const view = {
  metric: "betweenness",
  comparisonMetric: "eigenvector",
  nodes: [
    student("within", 0, 0),
    student("one-third", 1 / 3),
    student("half", 0.5),
    student("two-thirds", 2 / 3, 2),
    student("all", 1),
    student("isolated", null),
    student("missing-primary", 0.5, null),
    student("missing-comparison", 1, -4, null),
  ],
  reversal: { ids: new Set(["one-third", "half", "all", "isolated"]) },
};

function results(groups) {
  return groups.map(({ total, studentIds }) => [total, studentIds]);
}

test("presence groups use paired scores and a defined neighbor ratio", () => {
  assert.deepEqual(results(groupCrossCommunityReversals(view)), [
    [1, []], [4, ["one-third", "half", "all"]],
  ]);
});

test("share groups count each eligible student once and include half in the middle", () => {
  assert.deepEqual(results(groupCrossCommunityReversals(view, "share")), [
    [1, []], [2, ["one-third", "half"]], [2, ["all"]],
  ]);
});

test("an empty scope retains all three categories with zero denominators", () => {
  assert.deepEqual(results(groupCrossCommunityReversals({ ...view, nodes: [] }, "share")), [
    [0, []], [0, []], [0, []],
  ]);
});
