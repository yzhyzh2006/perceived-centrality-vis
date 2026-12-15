import { gapCategory, METRICS } from './presentation.js';

function summarize(nodes, view) {
  const counts = { size: nodes.length, valid: 0, over: 0, equal: 0, under: 0, paired: 0, reversed: 0 };
  for (const student of nodes) {
    const category = gapCategory(student.gaps[view.metric]);
    if (category === 'missing') continue;
    counts.valid++;
    counts[category]++;
    if (!Number.isFinite(student.gaps[view.comparisonMetric])) continue;
    counts.paired++;
    if (view.reversal.ids.has(student.id)) counts.reversed++;
  }
  return counts;
}

function element(tag, text, className) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
}

function shareCell(count, total, format) {
  const cell = element('td');
  if (!total) {
    cell.textContent = '—';
    return cell;
  }
  const share = count / total;
  const reading = element('div', '', 'group-reading');
  const track = element('span', '', 'group-track');
  track.style.setProperty('--share', share * 100 + '%');
  track.setAttribute('aria-hidden', 'true');
  reading.append(track, element('strong', format.format(share)), element('span', count + '/' + total));
  cell.append(reading);
  return cell;
}

export function showGroupDetails(container, view, format) {
  const selected = [], others = [];
  for (const node of view.nodes) {
    (view.selectedIds.has(node.id) ? selected : others).push(node);
  }
  const groups = [summarize(selected, view), summarize(others, view)];
  const scope = view.classId === null ? '全部班级' : '班级 ' + view.classId +
    (view.communityId ? ' / 社区 ' + view.communityId.split(':').at(-1) : '');
  const header = element('div', '', 'group-summary');
  header.append(
    element('strong', '已选中 ' + selected.length + ' 名学生'),
    element('span', scope + ' · ' + METRICS[view.metric] + ' 对照 ' + METRICS[view.comparisonMetric] + ' · 阈值 ' + view.threshold + ' 档')
  );
  const table = element('table', '', 'group-table');
  table.setAttribute('aria-label', '选中群体与当前范围内其余学生的偏差及反转率');
  const head = table.createTHead().insertRow();
  for (const label of ['指标', '选中组 ' + selected.length + ' 人', '其余 ' + others.length + ' 人', '差值']) {
    const cell = element('th', label);
    cell.scope = 'col';
    head.append(cell);
  }
  const body = table.createTBody();
  for (const [key, label] of [['over', '高估'], ['equal', '一致'], ['under', '低估'], ['reversed', '反转率']]) {
    const row = body.insertRow();
    row.dataset.metric = key;
    const title = element('th', label);
    title.scope = 'row';
    row.append(title);
    const base = key === 'reversed' ? 'paired' : 'valid';
    for (const group of groups) row.append(shareCell(group[key], group[base], format));
    let delta = '—';
    if (groups.every(g => g[base])) {
      const [a, b] = groups.map(g => g[key] / g[base]);
      const difference = Number(((a - b) * 100).toFixed(1));
      delta = (difference > 0 ? '+' : '') + difference;
    }
    row.append(element('td', delta, 'group-delta'));
  }
  const note = element('div', '', 'group-note');
  const notes = ['高估、一致、低估按主指标有效人数计算，反转率按两项均有效人数计算。差值为选中组减其余组，单位为百分点。'];
  if (!others.length) notes.push('已选中当前范围内的所有学生，没有其余学生可供对比。');
  if (groups.some(g => g.size && !g.paired)) notes.push('无有效数据的比例用「—」表示。');
  if (view.metric === view.comparisonMetric) notes.push('两项指标相同，无法发生反转。');
  note.textContent = notes.join('');
  container.replaceChildren(header, table, note);
}
