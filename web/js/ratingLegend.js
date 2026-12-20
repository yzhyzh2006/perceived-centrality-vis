import { gapCategory } from './presentation.js';

// Keep the same order and membership in the star map and analysis legend.
export function ratingGroups(nodes, metric) {
  const groups = { under: [], equal: [], over: [], missing: [] };
  for (const node of nodes) groups[gapCategory(node.gaps[metric])].push(node.id);
  return groups;
}
