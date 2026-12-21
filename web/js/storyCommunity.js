import { countReversals, groupCrossCommunityReversals } from "./presentation.js";
import { motionOK } from "./motion.js";

const settings = { metric: "betweenness", comparisonMetric: "eigenvector", threshold: 1 };
const percent = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 1 });
const groupLabels = ["没有跨社区邻居", "跨社区邻居占比在 (0%, 50%]", "跨社区邻居占比超过 50%"];

function groupsForClass(dataset, classId) {
  const nodes = dataset.nodes.filter(student => student.classId === classId);
  const reversal = countReversals(nodes, settings);
  return groupCrossCommunityReversals({ ...settings, nodes, reversal }, "share").map(group => ({
    ...group,
    rate: group.total ? group.studentIds.length / group.total : null,
  }));
}

function changeText({ classId, groups }) {
  const [first, second] = groups;
  if (!first.total || !second.total) return `班级 ${classId} 缺少可比样本`;
  const change = (second.rate - first.rate) * 100;
  if (change === 0) return `班级 ${classId} 两组相同`;
  return `班级 ${classId} ${change > 0 ? "上升" : "下降"} ${Math.abs(change).toFixed(1)} 个百分点`;
}

// Read one horizontal category across both classes. A missing denominator
// isn't a zero rate, and a singleton should never drive a trend comparison.
function comparison(sides, index) {
  const groups = sides.map(side => side.groups[index]);
  const label = groups[0].name + ' 组';
  if (sides.length < 2) return '';
  if (groups.some(g => !g.total)) return label + ' · 缺少可比样本';
  if (groups.some(g => g.total === 1)) return label + ' · 存在单人组，不宜推断趋势';
  const delta = groups[0].rate - groups[1].rate;
  if (!delta) return label + ' · 两班反转率相同';
  return `${label} · 班级 ${sides[delta > 0 ? 0 : 1].classId} 的反转率高 ${(Math.abs(delta) * 100).toFixed(1)} 个百分点`;
}

// The space between station centres is one third of each chart's width.
function slopeLines(groups, side) {
  const shade = `community-shade-${side}`;
  const segments = [];
  for (let i = 0; i < groups.length - 1; i++) {
    const left = groups[i];
    const right = groups[i + 1];
    if (!left.total || !right.total) continue;
    const singleton = left.total === 1 || right.total === 1;
    segments.push(`
      <g data-segment="${i}">
        <path fill="url(#${shade})" opacity="${singleton ? 0.3 : 1}" />
        <path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"
          vector-effect="non-scaling-stroke" ${singleton ? 'stroke-dasharray="4 6" opacity=".66"' : ""} />
      </g>`);
  }
  return `<svg class="cohort-lines" viewBox="0 0 300 100" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient id="${shade}" x1="0" y1="0" x2="0" y2="1">
        <stop stop-color="currentColor" stop-opacity=".25"/>
        <stop offset="1" stop-color="currentColor" stop-opacity="0"/>
      </linearGradient>
    </defs>
    ${segments.join("")}
  </svg>`;
}

// Lines and marks share a clock. A second class change starts from the
// positions already on screen and leaves the other chart undisturbed.
function positionSeries(side, chart, buttons) {
  if (side.frame != null) cancelAnimationFrame(side.frame);
  side.frame = null;
  const segments = [...chart.querySelectorAll('[data-segment]')];
  const next = side.groups.map(g => g.rate);
  const from = side.positions;
  function paint(rates) {
    side.positions = rates;
    rates.forEach((rate, i) => buttons[i].style.setProperty('--rate', (rate ?? 0) * 100 + '%'));
    for (const segment of segments) {
      const i = Number(segment.dataset.segment);
      const x = 50 + 100 * i;
      const path = `M${x},${100 * (1 - rates[i])} L${x + 100},${100 * (1 - rates[i + 1])}`;
      segment.children[0].setAttribute('d', path + ' V100 H' + x + ' Z');
      segment.children[1].setAttribute('d', path);
    }
  }
  if (!from || !motionOK()) return paint(next);
  const start = performance.now();
  function tick(time) {
    const t = Math.min(1, Math.max(0, (time - start) / 480));
    paint(next.map((rate, i) => rate == null || from[i] == null ? rate : rate + (from[i] - rate) * (1 - t) ** 3));
    side.frame = t < 1 ? requestAnimationFrame(tick) : null;
  }
  tick(start);
}

function groupButton(group, index, classId) {
  const count = group.studentIds.length;
  const rateText = group.total ? percent.format(group.rate) : "—";
  const fraction = group.total ? `${count} / ${group.total} 人` : "无样本";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "cohort-station";
  button.disabled = !group.total;
  button.setAttribute("aria-label", `班级 ${classId}，${groupLabels[index]}，反转 ${fraction}，${rateText}`);
  button.style.setProperty("--station", index);
  const dots = Array.from({ length: group.total }, (_, i) =>
    i < count ? '<i class="cohort-lit"></i>' : "<i></i>"
  ).join("");
  button.innerHTML = `
    <span class="cohort-track">
      <span class="cohort-reading">
        <strong>${rateText}</strong>
        ${group.total ? '<span class="cohort-mark"></span>' : ""}
      </span>
    </span>
    <span class="cohort-bin">${group.name}</span>
    <span class="cohort-fraction">${fraction}</span>
    <span class="cohort-people" style="--columns:${Math.min(8, group.total) || 1}" aria-hidden="true">${dots}</span>`;
  return button;
}

export function mountCommunity({ copy, art, dataset, actions }) {
  const available = dataset.classes.map(row => row.classId);
  const initial = available.includes("5") ? "5" : available[0];
  const other = available.includes("7") && initial !== "7" ? "7" : available.find(id => id !== initial);
  const sides = [initial, other].filter(Boolean).map(classId => ({
    classId, groups: groupsForClass(dataset, classId),
  }));
  let currentSide = 0;
  let currentGroup = 1;
  copy.innerHTML = `
    <p class="story-kicker">跨社区联系 · 班级对照</p>
    <h2>跨社区联系越多，<br>越容易反转吗？</h2>
    <p class="story-lede cohort-finding"></p>
    <p class="cohort-caution" aria-live="polite"></p>
    <div class="story-actions">
      <button type="button" class="story-primary"></button>
    </div>`;
  art.innerHTML = `
    <div class="cohort-figure">
      <div class="cohort-heading"><strong>判断反转率</strong><span>介数与特征向量对照 · 阈值 1 档</span></div>
      <div class="cohort-plots"></div>
      <p class="cohort-comparison"></p>
      <div class="cohort-caption">
        <span>横轴为跨社区邻居占比</span><span>下方每点 1 人，亮点为反转者</span>
      </div>
    </div>`;
  const finding = copy.querySelector(".cohort-finding");
  const caution = copy.querySelector(".cohort-caution");
  const explore = copy.querySelector(".story-primary");
  const plots = art.querySelector(".cohort-plots");
  const figure = art.querySelector(".cohort-figure");
  const buttons = [];
  const selectors = [];
  const readout = art.querySelector(".cohort-comparison");
  readout.hidden = sides.length < 2;

  function compareGroup(index) {
    buttons.forEach(row => row.forEach((button, j) => {
      button.classList.toggle('cohort-paired', j === index);
    }));
    readout.textContent = comparison(sides, index);
  }

  function selectGroup(side, index) {
    const { classId, groups } = sides[side];
    const group = groups[index];
    if (!group.total) return;
    currentSide = side;
    currentGroup = index;
    buttons.forEach((row, i) => row.forEach((button, j) => {
      button.setAttribute("aria-pressed", String(i === side && j === index));
    }));
    compareGroup(index);
    const count = group.studentIds.length;
    explore.textContent = count ? `在分析页追踪这 ${count} 人` : "该组没有反转者";
    explore.disabled = !count;
    explore.title = groupLabels[index];
    caution.className = `cohort-caution cohort-side-${side}`;
    caution.textContent = `班级 ${classId} · ${groupLabels[index]}。这一组的 ${group.total} 人中有 ${count} 人反转。`;
    if (group.total === 1) {
      caution.textContent = `班级 ${classId} 的这一组只有 1 人。${percent.format(group.rate)} 只反映这名学生的情况，无法推断总体趋势。`;
    }
  }

  function draw(changed) {
    finding.replaceChildren("从 0% 组到 (0%, 50%] 组，反转率在");
    sides.forEach((side, i) => {
      const label = document.createElement("strong");
      label.className = `cohort-side-${i}`;
      label.textContent = changeText(side);
      finding.append(label, i === sides.length - 1 ? "。" : "，在");
    });
    if (sides.length === 2 && sides.every(side => side.groups[2].total === 1)) {
      finding.append("两班的占比过半组各只有 1 人。");
    }
    for (const [i, { classId, groups }] of sides.entries()) {
      selectors[i].value = classId;
      for (const option of selectors[i].options) {
        option.disabled = option.value !== classId && sides.some(side => side.classId === option.value);
      }
      if (changed != null && changed !== i) continue;
      const chart = selectors[i].closest(".cohort-plot").querySelector(".cohort-data");
      chart.classList.toggle('cohort-updated', changed != null);
      chart.innerHTML = `
        <div class="cohort-ticks" aria-hidden="true">
          ${[100, 75, 50, 25, 0].map(tick => `<span>${tick}%</span>`).join("")}
        </div>
        ${slopeLines(groups, i)}`;
      buttons[i] = groups.map((group, j) => {
        const button = groupButton(group, j, classId);
        button.addEventListener("click", () => selectGroup(i, j));
        button.onpointerenter = event => { if (event.pointerType !== 'touch') compareGroup(j); };
        button.onfocus = () => compareGroup(j);
        button.onblur = button.onpointerleave = () => compareGroup(currentGroup);
        chart.append(button);
        return button;
      });
      positionSeries(sides[i], chart, buttons[i]);
    }
    if (!sides[currentSide].groups[currentGroup].total) {
      currentGroup = sides[currentSide].groups.findIndex(group => group.total);
    }
    if (currentGroup >= 0) selectGroup(currentSide, currentGroup);
    else {
      currentGroup = 1;
      explore.disabled = true;
      explore.textContent = "无有效样本";
      caution.textContent = "请选择其他班级查看反转者。";
    }
  }

  for (const [i, side] of sides.entries()) {
    const plot = document.createElement("div");
    plot.className = `cohort-plot cohort-side-${i}`;
    plot.innerHTML = `
      <div class="cohort-selector"><select aria-label="选择第 ${i + 1} 个对照班级"></select></div>
      <div class="cohort-data"></div>`;
    const select = plot.querySelector("select");
    for (const id of available) select.add(new Option(`班级 ${id}`, id));
    select.disabled = available.length < 2;
    select.addEventListener("change", () => {
      side.classId = select.value;
      side.groups = groupsForClass(dataset, side.classId);
      currentSide = i;
      draw(i);
    });
    selectors.push(select);
    plots.append(plot);
  }
  explore.addEventListener("click", () => {
    const { classId, groups } = sides[currentSide];
    actions.explore({
      ...settings, classId, ids: groups[currentGroup].studentIds, mode: "crossCommunity", crossGrouping: "share",
    });
  });
  figure.classList.toggle("cohort-single", sides.length === 1);
  draw();
  if (sides.length === 2) {
    actions.cue(4, () => selectGroup(1, 1));
    actions.cue(9, () => selectGroup(0, 2));
    actions.cue(13, () => selectGroup(1, 2));
  }
  function cleanup() {
    for (const side of sides) if (side.frame != null) cancelAnimationFrame(side.frame);
  }
  cleanup.anchors = () => {
    const group = sides[currentSide].groups[currentGroup];
    const dots = buttons[currentSide][currentGroup].querySelectorAll('.cohort-lit');
    return new Map(group.studentIds.map((id, i) => {
      const rect = dots[i].getBoundingClientRect();
      return [id, { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, color: getComputedStyle(dots[i]).backgroundColor }];
    }));
  };
  return cleanup;
}
