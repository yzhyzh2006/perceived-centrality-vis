// Both arrays belong to the current scope. Count a nomination only once,
// even when both students have missing self-ratings.
export function summarizeCoverage(nodes, edges) {
  const missing = new Set(nodes.filter(n => !Number.isFinite(n.perceivedDecile)).map(n => n.id));
  const recipients = new Set();
  let involved = 0;
  let toRated = 0;
  for (const { source, target } of edges) {
    if (missing.has(source) || missing.has(target)) involved++;
    if (missing.has(source) && !missing.has(target)) {
      toRated++;
      recipients.add(target);
    }
  }
  return { missingIds: [...missing], recipientIds: [...recipients], involved, toRated };
}
