// Reachability follows each arrow. Component sizes ignore direction and include isolates.
function reachable(graph, start, seen = new Set()) {
  const queue = [start];
  seen.add(start);
  for (const id of queue) {
    for (const neighbor of graph.get(id)) {
      if (seen.has(neighbor)) continue;
      seen.add(neighbor);
      queue.push(neighbor);
    }
  }
  return queue;
}

function summarize(nodes, edges, removedId) {
  const directed = new Map(nodes.map(({ id }) => [id, []]));
  const undirected = new Map(nodes.map(({ id }) => [id, []]));
  for (const { source, target } of edges) {
    directed.get(source).push(target);
    undirected.get(source).push(target);
    undirected.get(target).push(source);
  }
  let components = 0;
  let largest = 0;
  let pairs = 0;
  const seen = new Set();
  for (const { id } of nodes) {
    if (!seen.has(id)) {
      components++;
      largest = Math.max(largest, reachable(undirected, id, seen).length);
    }
    // Use identical endpoints before and after. The removed student can only
    // be an intermediate vertex in the original network.
    if (id !== removedId) {
      for (const end of reachable(directed, id)) {
        if (end !== id && end !== removedId) pairs++;
      }
    }
  }
  return { components, largest, pairs };
}

export function simulateRemoval(nodes, edges, id) {
  const remaining = nodes.filter(node => node.id !== id);
  const links = edges.filter(edge => edge.source !== id && edge.target !== id);
  return {
    nodes: remaining,
    edges: links,
    before: summarize(nodes, edges, id),
    after: summarize(remaining, links, id),
  };
}
