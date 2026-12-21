import { escapeHtml, gapCategory, groupCrossCommunityReversals, transitionCells, CATEGORY_COLORS, CATEGORY_LABELS, METRICS } from "./presentation.js";

const percentFormat = new Intl.NumberFormat("zh-CN", {
  style: "percent", maximumFractionDigits: 1,
});
const ink = '#edf5ff';
const mist = '#a5bbce';
const rule = '#344c68';
const sea = '#78efd2';
const gold = '#ffd298';
const axisLine = { lineStyle: { color: rule } };
const tooltipAppearance = {
  confine: true,
  className: 'chart-tooltip',
  backgroundColor: 'rgba(10,28,49,.97)',
  borderColor: '#41647f', borderWidth: 1,
  padding: [8, 12],
  textStyle: { color: '#c5d7e9', fontSize: 12, lineHeight: 20 },
  extraCssText: 'border-radius:9px;box-shadow:0 8px 26px #02092166;width:max-content;max-width:calc(100% - 10px);white-space:normal',
  position([x, y], _params, _dom, _rect, { viewSize: [width, height], contentSize: [w, h] }) {
    return [x < width / 2 ? width - w - 5 : 5, Math.max(0, Math.min(height - h, y - h / 2))];
  },
};

function percentageAxis(name, compact) {
  return {
    type: "value",
    name,
    min: 0,
    max: 1,
    interval: compact ? .5 : .25,
    nameGap: compact ? 9 : 14,
    nameTextStyle: { color: mist, align: 'left', fontSize: 12 },
    splitLine: { lineStyle: { color: '#8eb5d534', type: [3, 5] } },
    axisLabel: { color: mist, fontSize: 11, formatter: value => percentFormat.format(value) },
  };
}

function barFill(color) {
  return new echarts.graphic.LinearGradient(0, 0, 0, 1, [
    { offset: 0, color }, { offset: 1, color: echarts.color.lerp(.2, [color, '#0b2742']) },
  ]);
}

const linkedStyle = {
  opacity: 1, borderColor: '#ffebbc', borderWidth: 2,
  shadowBlur: 12, shadowColor: '#ffd29873',
};
const selectedBadge = {
  fontSize: 11, fontWeight: 600, color: gold, backgroundColor: '#ffd2981f',
  padding: [1, 5], borderRadius: 4, lineHeight: 18,
};

function matrixOutline(_params, api) {
  const [x, y] = api.coord([api.value(0), api.value(1)]);
  const [width, height] = api.size([1, 1]);
  const inset = 4;
  const selected = api.value(2) === 1;
  return {
    type: 'rect',
    shape: { x: x - width / 2 + inset, y: y - height / 2 + inset, width: width - 2 * inset, height: height - 2 * inset, r: 5 },
    style: { fill: 'none', stroke: selected ? gold : sea, lineWidth: selected ? 2.5 : 1.4 },
  };
}

function matrixMargins(width) {
  return width < 490 ? { left: 60, right: 5 } : { left: '13%', right: '8%' };
}

export function createComparisonView(container, callbacks) {
  container.innerHTML = `
    <div class="comparison-header">
      <div class="comparison-title-group">
        <div class="comparison-heading">
          <h2>班级偏差对比</h2>
          <button class="comparison-revisit" type="button" hidden>回看双图 ↑</button>
          <span class="comparison-locator" hidden></span>
        </div>
        <p id="panel-hint" class="chart-heading-p">默认显示各班偏差比例</p>
      </div>
      <div class="comparison-tabs" role="group" aria-label="对比图类型">
        <button id="btn-mode-class" class="active">全班对比</button>
        <button id="btn-mode-community">社区对比</button>
        <button id="btn-mode-matrix">指标转移矩阵</button>
        <button id="btn-mode-cross-community">跨社区联系</button>
      </div>
    </div>
    <label class="cross-grouping" hidden>分组方式
      <select id="cross-grouping">
        <option value="presence">有无跨社区邻居</option>
        <option value="share">跨社区邻居占比</option>
      </select>
    </label>
    <div class="comparison-body">
      <div id="echarts-container"></div>
      <div class="comparison-classes" role="group" aria-label="选择要对比的班级" hidden></div>
    </div>
  `;

  let currentMode = "class";
  const revisit = container.querySelector('.comparison-revisit');
  revisit.onclick = callbacks.onRevisit;
  let chartInstance = null;
  let lastView = null;
  let activeCellKey = null;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let layoutKey = null;
  let marks = [];
  let highlighted = [];
  let linkedIds = [];

  const tabs = {
    class: container.querySelector("#btn-mode-class"),
    community: container.querySelector("#btn-mode-community"),
    matrix: container.querySelector("#btn-mode-matrix"),
    crossCommunity: container.querySelector("#btn-mode-cross-community"),
  };
  const heading = container.querySelector(".comparison-title-group h2");
  const locator = container.querySelector(".comparison-locator");
  const hint = container.querySelector("#panel-hint");
  const chartDom = container.querySelector("#echarts-container");
  const grouping = container.querySelector("#cross-grouping");
  const chooser = container.querySelector(".comparison-classes");
  const classes = new Map();

  // Hovering links the charts without changing the selection or undo stack.
  // A separate highlight key keeps ECharts' own local hover independent.
  function preview(ids) {
    linkedIds = ids;
    const members = new Set(ids);
    if (!chooser.hidden) {
      for (const [button, group] of classes) {
        button.classList.toggle('linked', group.some(id => members.has(id)));
      }
      return;
    }
    const next = [];
    let count = 0;
    // A student belongs to at most one mark in each of the four views.
    if (ids.length) {
      for (const mark of marks) {
        const hits = mark.ids.reduce((n, id) => n + Number(members.has(id)), 0);
        if (hits) next.push(mark);
        count += hits;
      }
    }
    const apply = (type, items) => {
      if (!items.length) return;
      const batch = items.map(({ seriesIndex, dataIndex }) => ({ seriesIndex, dataIndex }));
      chartInstance.dispatchAction({ type, batch, highlightKey: 'linked', notBlur: true }, { silent: true });
    };
    apply('downplay', highlighted.filter(item => !next.includes(item)));
    apply('highlight', next.filter(item => !highlighted.includes(item)));
    highlighted = next;
    locator.hidden = !next.length;
    if (next.length) {
      const unit = { class: '个班级', community: '个社区', matrix: '个格子', crossCommunity: '组' }[currentMode];
      locator.textContent = next.length === 1
        ? `${next[0].label} · ${count} / ${next[0].ids.length} 人`
        : `${count} 人分布在 ${new Set(next.map(m => m.dataIndex)).size} ${unit}`;
    }
  }

  function publish(ids) {
    callbacks.onPreview?.(ids || []);
  }

  // The two within-class views can be opened before a class is filtered.
  // Keep the class choice here so a reader need not scroll back to the filters.
  function chooseClass(view) {
    const counting = !!view.selectedIds.size;
    hint.textContent = '点选班级缩小分析范围。' + (counting ? '数字为已选人数 / 班级人数。' : '悬停预览全班学生。');
    if (!classes.size) {
      for (const { classId } of view.dataset.classes) {
        const ids = view.dataset.nodes.filter(n => n.classId === classId).map(n => n.id);
        const button = document.createElement('button');
        button.type = 'button';
        button.append(`班级 ${classId}`, document.createElement('span'));
        button.onpointerenter = e => { if (e.pointerType !== 'touch') publish(ids); };
        button.onfocus = () => { if (button.matches(':focus-visible')) publish(ids); };
        button.onblur = button.onpointerleave = () => publish(null);
        button.onclick = () => callbacks.onClassSelect(classId);
        classes.set(button, ids);
        chooser.append(button);
      }
    }
    for (const [button, ids] of classes) {
      const selected = ids.filter(id => view.selectedIds.has(id)).length;
      button.lastElementChild.textContent = counting ? `${selected} / ${ids.length} 人` : `${ids.length} 人`;
      button.classList.toggle('has-selected', selected > 0);
    }
  }

  function display(option, key = currentMode) {
    const changed = key !== layoutKey;
    const motion = !reducedMotion.matches;
    marks = [];
    option.series?.forEach((series, seriesIndex) => {
      if (series.silent) return;
      series.data.forEach(({ studentIds, linkLabel }, dataIndex) => {
        if (studentIds?.length) marks.push({ ids: studentIds, seriesIndex, dataIndex, label: linkLabel });
      });
    });
    // Preserve the series and data IDs during metric/selection updates so the
    // bars interpolate in place. Only a new coordinate system needs a reset.
    chartInstance.setOption({
      animation: motion,
      animationDuration: 470, animationEasing: 'cubicOut',
      animationDelay: index => 20 * index,
      animationDurationUpdate: 360, animationEasingUpdate: 'cubicInOut',
      stateAnimation: { duration: motion ? 120 : 0 },
      aria: { enabled: true, label: { description: hint.textContent } },
      textStyle: { fontFamily: 'Segoe UI, Microsoft YaHei UI, sans-serif' },
      ...option,
    }, { notMerge: changed });
    if (changed) {
      chartDom.getAnimations().forEach(animation => animation.cancel());
      if (layoutKey && motion) {
        chartDom.animate([{ opacity: .35, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }],
          { duration: 270, easing: 'ease-out' });
        heading.animate([{ opacity: .4 }, { opacity: 1 }], { duration: 250, easing: 'ease-out' });
      }
    }
    layoutKey = key;
  }

  function empty(message) {
    display({ title: { text: message, left: 'center', top: 'center', textStyle: { color: mist, fontSize: 15, fontWeight: 500 } } }, 'empty');
  }

  function refreshGroupingOrMode() {
    activeCellKey = null;
    // The old cell/group loses its meaning here, but its students can still
    // be followed in the new view as an ordinary fixed selection.
    if (lastView?.selectionSource === "comparison" && lastView.selectedIds.size && callbacks.onKeepSelection) {
      callbacks.onKeepSelection([...lastView.selectedIds]);
    } else if (lastView?.selectionSource === "comparison" && callbacks.onClearSelection) {
      callbacks.onClearSelection();
    } else if (lastView) {
      renderLogic(lastView);
      callbacks.onModeChange?.();
    }
  }
  grouping.addEventListener("change", refreshGroupingOrMode);

  function setMode(mode, crossGrouping = grouping.value, cellKey = null) {
    currentMode = mode;
    activeCellKey = cellKey;
    grouping.value = crossGrouping;
    for (const [key, button] of Object.entries(tabs)) {
      button.classList.toggle("active", key === mode);
      button.setAttribute("aria-pressed", String(key === mode));
    }
  }
  setMode(currentMode);

  Object.entries(tabs).forEach(([mode, btn]) => {
    btn.onclick = () => {
      if (currentMode === mode) return;
      setMode(mode);
      refreshGroupingOrMode();
    };
  });

  function bindChart() {
    chartInstance = echarts.init(chartDom);
    chartInstance.getZr().on('click', onGridClick);
    const groupForAxis = ({ targetType, value }) => {
      if (currentMode !== 'crossCommunity' || targetType !== 'axisLabel') return null;
      return chartInstance.getOption().series[0]?.data.find(group => group.name === value);
    };
    // The same cell can be under the cursor after a scroll or a class change.
    // The preview controller deduplicates repeated references to its student list.
    chartInstance.on('mousemove', params => {
      const event = params.event?.event;
      if (event?.pointerType === 'touch' || event?.zrByTouch) return;
      publish((groupForAxis(params) || params.data)?.studentIds || null);
    });
    chartInstance.on('mouseout', () => publish(null));
    chartInstance.getZr().on('globalout', () => publish(null));
    chartInstance.on('click', 'xAxis', params => {
      const group = groupForAxis(params);
      if (group) callbacks.onStudentsSelect(group.studentIds);
    });
  }

  function renderLogic(view, resizing = false) {
    if (!resizing) publish(null);
    preview([]);
    lastView = view;
    const { metric, comparisonMetric, classId, communityId } = view;
    heading.textContent = {
      class: '班级偏差对比', community: '社区偏差对比', matrix: '指标反转总览', crossCommunity: '跨社区联系与反转率',
    }[currentMode];
    grouping.parentElement.hidden = currentMode !== 'crossCommunity' || !classId;
    if (view.selectionSource !== 'comparison') activeCellKey = null;

    const classText = classId ? `班级 ${classId}` : '全部班级';
    const commText = communityId ? `社区 ${communityId.split(':').at(-1)}` : '全部社区';
    const scopeText = `${classText} / ${commText}`;
    chooser.hidden = !!classId || (currentMode !== 'community' && currentMode !== 'crossCommunity');
    if (!chooser.hidden) {
      chartInstance?.dispatchAction({ type: 'hideTip' });
      chooseClass(view);
      return;
    }
    if (!chartInstance) bindChart();

    // Keep all other groups visible when drilling into a class or community.
    // The matrix and cross-community chart instead use the filtered scope.
    if (currentMode === 'class') {
      drawBarChart(view.dataset.nodes, metric, '班级', false, classId, scopeText);
    } else if (currentMode === 'community') {
      const classmates = view.dataset.nodes.filter(n => n.classId === classId);
      if (!classmates.length) {
        hint.textContent = '当前班级没有学生数据';
        empty(hint.textContent);
        return;
      }
      drawBarChart(classmates, metric, '社区', true, communityId?.split(':').at(-1) ?? null, scopeText);
    } else if (currentMode === 'matrix') {
      if (!view.nodes.length) {
        hint.textContent = `当前筛选无有效学生。当前范围 · ${scopeText}`;
        empty('无数据');
        return;
      }
      const centerHint = view.threshold > 1
        ? `「未达阈值」表示偏差绝对值小于 ${view.threshold} 档。`
        : '「一致」表示偏差为 0。';
      const { count, eligibleCount } = view.reversal;
      const rate = eligibleCount ? `（${percentFormat.format(count / eligibleCount)}）` : '';
      hint.textContent = `${scopeText} · 阈值 ${view.threshold} 档 · 反转 ${count}/${eligibleCount} 人${rate}。${centerHint}悬停预览，点击格子选人。`;
      drawMatrix(view.nodes, metric, comparisonMetric, view.threshold, eligibleCount, view.selectedIds);
    } else if (currentMode === 'crossCommunity') {
      drawCrossCommunityChart(view, scopeText);
    }
  }

  function onGridClick(event) {
    const option = chartInstance.getOption();
    const series = option?.series?.[0];
    const point = [event.offsetX, event.offsetY];
    if (!series || !chartInstance.containPixel("grid", point)) return;
    const [col, row] = chartInstance.convertFromPixel({ seriesIndex: 0 }, point);
    if (currentMode === "matrix") {
      const cell = series.data.find(({ value }) => value[0] === col && value[1] === row);
      if (cell) {
        activeCellKey = `${row}-${col}`;
        callbacks.onStudentsSelect(cell.studentIds);
      }
    } else if (currentMode === "crossCommunity") {
      const group = series.data[col];
      if (group) callbacks.onStudentsSelect(group.studentIds);
    } else {
      const name = option.xAxis[0].data[col];
      if (name && currentMode === "class") callbacks.onClassSelect(name.replace("班级 ", ""));
      if (name && currentMode === "community") {
        callbacks.onCommunitySelect(`${lastView.classId}:${name.replace("社区 ", "")}`);
      }
    }
  }

  function drawBarChart(nodes, metric, labelPrefix, isCommunity, activeId, scopeText) {
    const { selectedIds } = lastView;
    const stats = new Map();
    for (const node of nodes) {
      const key = isCommunity ? node.communityId.split(':').at(-1) : node.classId;
      if (!stats.has(key)) {
        stats.set(key, { key, over: [], equal: [], under: [], valid: 0, selected: 0, selectedMissing: 0 });
      }
      const group = stats.get(key);
      const category = gapCategory(node.gaps[metric]);
      if (category !== 'missing') {
        group.valid++;
        group[category].push(node.id);
      }
      if (selectedIds.has(node.id)) {
        group.selected++;
        if (category === 'missing') group.selectedMissing++;
      }
    }

    const groups = [...stats.values()].sort((a, b) => Number(a.key) - Number(b.key));
    const missing = groups.reduce((n, group) => n + group.selectedMissing, 0);
    const chartHeight = chartDom.clientHeight;
    const compact = chartHeight < 250;
    const grid = { left: 45, right: 9, bottom: (compact ? 39 : 47) + (selectedIds.size ? 19 : 0), top: compact ? 28 : 36 };
    const slot = (chartInstance.getWidth() - grid.left - grid.right) / groups.length;
    const narrow = slot < 66;
    const order = selectedIds.size ? '有效人数、已选人数' : '有效人数';
    const note = missing ? `其中 ${missing} 人缺少评分，不计入柱高。` : '';
    hint.textContent = `${scopeText} · 悬停色段预览，点击切换${labelPrefix}。柱下为${labelPrefix}、${order}。${note}`;
    const series = ['over', 'equal', 'under'].map(key => ({
      id: key, name: CATEGORY_LABELS[key], type: 'bar', stack: 'total', barMaxWidth: 49,
      itemStyle: { color: barFill(CATEGORY_COLORS[key]) },
      emphasis: { itemStyle: { ...linkedStyle, color: CATEGORY_COLORS[key] } },
      label: {
        show: !compact && slot >= 65, position: 'inside',
        color: '#08182d', fontSize: 11, fontWeight: 600,
        formatter: ({ data }) => data.showShare ? percentFormat.format(data.value) : '',
      },
      data: groups.map(group => {
        const studentIds = group[key];
        const selectedCount = studentIds.filter(id => selectedIds.has(id)).length;
        const active = group.key === activeId;
        const muted = activeId !== null && !active;
        const value = group.valid ? studentIds.length / group.valid : 0;
        return {
          id: group.key,
          value,
          linkLabel: `${labelPrefix} ${group.key} · ${CATEGORY_LABELS[key]}`,
          showShare: (active || selectedCount) && value * (chartHeight - grid.top - grid.bottom) >= 22,
          studentIds, selectedCount,
          itemStyle: {
            opacity: muted ? .35 : selectedIds.size && !group.selected ? .5 : 1,
            borderWidth: selectedCount ? 1.8 : 0, borderColor: gold,
            borderRadius: key === 'under' ? [4, 4, 0, 0] : key === 'over' ? [0, 0, 3, 3] : 0,
          },
        };
      }),
    }));

    const option = {
      legend: {
        top: 0, right: 6, icon: 'circle', itemWidth: 8, itemHeight: 8, itemGap: 14,
        data: [CATEGORY_LABELS.under, CATEGORY_LABELS.equal, CATEGORY_LABELS.over],
        textStyle: { color: mist, fontSize: 12 }, inactiveColor: '#60758e',
      },
      tooltip: {
        ...tooltipAppearance,
        trigger: 'axis',
        axisPointer: { type: 'shadow', shadowStyle: { color: '#b8ddff0f' } },
        formatter(items) {
          if (!items.length) return '';
          const group = groups[items[0].dataIndex];
          const header = `<strong>${escapeHtml(items[0].name)}</strong> · 有效 ${group.valid} 人`;
          const lines = [header];
          if (selectedIds.size) {
            const missing = group.selectedMissing ? `，其中 ${group.selectedMissing} 人缺少评分` : '';
            lines.push(`<em>已选 ${group.selected} 人${missing}</em>`);
          }
          if (group.valid) {
            for (const { marker, seriesName, data } of [...items].reverse()) {
              const selected = data.selectedCount ? ` · <em>已选 ${data.selectedCount}</em>` : '';
              lines.push(`${marker}${escapeHtml(seriesName)} ${data.studentIds.length} 人（${percentFormat.format(data.value)}）${selected}`);
            }
          }
          return lines.join('<br>');
        },
      },
      grid,
      xAxis: {
        type: 'category', data: groups.map(g => `${labelPrefix} ${g.key}`),
        axisLine,
        axisTick: { show: false },
        axisLabel: {
          margin: compact ? 4 : 7, interval: 0,
          rich: {
            active: { color: gold, fontWeight: 700, lineHeight: compact ? 16 : 18 },
            name: { color: ink, lineHeight: compact ? 16 : 18 },
            total: { color: mist, fontSize: 11, lineHeight: compact ? 15 : 17 },
            selected: selectedBadge, short: { ...selectedBadge, padding: [2, 2] },
          },
          formatter(label, index) {
            const group = groups[index];
            const title = group.key === activeId ? 'active' : 'name';
            const name = narrow ? group.key : label;
            const sample = narrow ? group.valid : `有效 ${group.valid} 人`;
            const badge = !group.selected ? '' : narrow
              ? `\n{short|${group.selected}}` : `\n{selected|已选 ${group.selected}}`;
            return `{${title}|${name}}\n{total|${sample}}${badge}`;
          },
        },
      },
      yAxis: percentageAxis('偏差比例', compact),
      series,
    };
    display(option, isCommunity ? `community:${lastView.classId}` : 'class');
  }

  function drawCrossCommunityChart(view, scopeText) {
    const groups = grouping.value === "share"
      ? groupCrossCommunityReversals(view, "share")
      : view.crossCommunityGroups;
    const compact = chartDom.clientHeight < 250;
    const data = groups.map(group => {
      const selected = group.studentIds.filter(id => view.selectedIds.has(id)).length;
      return {
        ...group, selected, id: group.name,
        linkLabel: group.name + ' · 反转',
        value: group.total ? group.studentIds.length / group.total : null,
        itemStyle: { borderColor: gold, borderWidth: selected ? 2 : 0 },
      };
    });
    const formatGroup = group => group.total
      ? `${group.studentIds.length}/${group.total} 人（${percentFormat.format(group.value)}）`
      : "无有效样本";
    const shareNote = grouping.value === "share" ? "占比按班内全部不同邻居计算，50% 归入中间组。" : "";
    hint.textContent = `${scopeText} · ${METRICS[view.metric]}对照${METRICS[view.comparisonMetric]} · 阈值 ${view.threshold} 档。${shareNote}分母为两项偏差均有效且有邻居的学生。点击组名或图列选中反转者。`;
    display({
      grid: { left: 45, right: 9, bottom: (compact ? 42 : 50) + (data.some(g => g.selected) ? 19 : 0), top: compact ? 28 : 36 },
      xAxis: {
        type: "category",
        data: groups.map(group => group.name),
        triggerEvent: true,
        axisLine, axisTick: { show: false },
        axisLabel: {
          interval: 0, margin: compact ? 4 : 8, color: ink,
          rich: { selected: selectedBadge, sample: { color: mist }, small: { color: gold } },
          lineHeight: 17,
          formatter(name, index) {
            const group = data[index];
            const badge = group.selected ? `\n{selected|已选 ${group.selected}}` : '';
            const label = chartInstance.getWidth() < 350 ? name.replace(' ', '') : name;
            const sample = group.total ? `${group.studentIds.length}/${group.total} 人` : '无有效样本';
            return `${label}\n{${group.total === 1 ? 'small' : 'sample'}|${sample}}${badge}`;
          },
        },
      },
      yAxis: percentageAxis("反转率", compact),
      tooltip: {
        ...tooltipAppearance, trigger: 'axis',
        axisPointer: { type: 'shadow', shadowStyle: { color: '#b8ddff0f' } },
        formatter: items => {
          const group = items[0]?.data;
          if (!group) return '';
          return `<strong>${group.name}</strong><br>${formatGroup(group)}`
            + (group.selected ? `<br>反转者中已选 ${group.selected} 人` : '')
            + (group.total === 1 ? '<br><em>样本仅 1 人</em>' : '');
        },
      },
      series: [{
        id: 'cross-reversals', type: "bar",
        barWidth: '45%', barMaxWidth: 80,
        showBackground: true, backgroundStyle: { color: '#92b8dc10', borderRadius: [5, 5, 0, 0] },
        itemStyle: { color: barFill(sea), borderRadius: [5, 5, 0, 0] },
        emphasis: { itemStyle: { ...linkedStyle, color: sea } },
        label: {
          show: true, position: 'top', color: sea, fontWeight: 600, fontSize: compact ? 12 : 14,
          formatter: ({ data: group }) => group.total ? percentFormat.format(group.value) : '',
        },
        data,
      }],
    }, 'crossCommunity:' + grouping.value);
  }

  function drawMatrix(nodes, metric, comparisonMetric, threshold, eligibleCount, selectedIds) {
    const compact = chartDom.clientHeight < 285;
    const narrow = chartInstance.getWidth() < 450;
    const centerLabel = threshold > 1 ? "未达阈值" : CATEGORY_LABELS.equal;
    const catLabels = [CATEGORY_LABELS.over, centerLabel, CATEGORY_LABELS.under];
    const cells = transitionCells(nodes, metric, comparisonMetric, threshold);

    const maxCount = Math.max(1, ...cells.map(({ value }) => value[2]));
    const tiles = cells.map(cell => {
      const [col, row, count] = cell.value;
      const isReversal = Math.abs(row - col) === 2;
      const selectedCount = cell.studentIds.filter(id => selectedIds.has(id)).length;
      const isActive = selectedCount > 0 || activeCellKey === `${row}-${col}`;
      const palette = isReversal ? ['#10303b', '#16615c'] : ['#10213a', '#2b547f'];
      return {
        ...cell,
        id: `tile-${row}-${col}`,
        isReversal,
        isActive,
        linkLabel: `${catLabels[row]} → ${catLabels[col]}`,
        selectedCount,
        itemStyle: { color: echarts.color.lerp(count / maxCount, palette) },
      };
    });

    const labelStyle = {
      interval: 0, fontWeight: 600, margin: compact ? 6 : 8, fontSize: narrow ? 11 : 12,
      color: name => name === centerLabel ? (threshold > 1 ? mist : sea)
        : name === CATEGORY_LABELS.over ? CATEGORY_COLORS.over : CATEGORY_COLORS.under,
    };
    const titleStyle = { color: ink, fontWeight: 600, fontSize: compact || narrow ? 12 : 13 };
    const option = {
      tooltip: {
        ...tooltipAppearance,
        formatter: ({ value: [col, row, count], data }) => {
          const share = eligibleCount ? percentFormat.format(count / eligibleCount) : '—';
          const transition = `${METRICS[metric]}${catLabels[row]}${narrow ? '<br>' : ' '}→ ${METRICS[comparisonMetric]}${catLabels[col]}`;
          const sample = eligibleCount ? `两项均有效 ${eligibleCount} 人 · 占比 ${share}` : '当前范围没有两项均有效的学生';
          const selected = selectedIds.size ? `<br><em>其中已选 ${data.selectedCount} 人</em>` : '';
          return `${transition}<br><strong>${data.isReversal ? '反转 ' : ''}${count} 人</strong> · <small>${sample}</small>${selected}`;
        },
      },
      grid: { ...matrixMargins(chartInstance.getWidth()), top: compact ? 23 : 33, bottom: compact ? 41 : 54 },
      xAxis: {
        type: 'category',
        data: catLabels,
        name: `对照 · ${METRICS[comparisonMetric]}`,
        nameLocation: 'middle',
        nameGap: compact ? 26 : 35,
        position: 'bottom',
        nameTextStyle: titleStyle,
        axisLine, axisTick: { show: false },
        axisLabel: labelStyle,
      },
      yAxis: {
        type: 'category',
        data: catLabels,
        name: `主指标 · ${METRICS[metric]}`,
        nameGap: compact ? 6 : 12,
        nameTextStyle: { ...titleStyle, align: 'left' },
        axisLine, axisTick: { show: false },
        axisLabel: labelStyle,
      },
      series: [{
        id: 'transition-cells', name: '转移人数',
        type: 'heatmap',
        data: tiles,
        itemStyle: { borderColor: '#0b1930', borderWidth: 4, borderRadius: 7 },
        label: {
          show: true,
          formatter: ({ value, data }) => {
            const caption = data.isActive ? `已选 ${data.selectedCount}` : data.isReversal ? '反转' : '';
            const count = `{${value[2] ? 'count' : 'zero'}|${value[2]}}`;
            const note = data.isActive ? 'selected' : 'reversal';
            return caption ? `${count}${compact ? '   ' : '\n'}{${note}|${caption}}` : count;
          },
          rich: {
            count: { color: ink, fontFamily: 'Georgia,serif', fontSize: compact ? 17 : 24, fontWeight: 600, lineHeight: compact ? 20 : 27 },
            zero: { color: mist, fontSize: 16, fontWeight: 500, lineHeight: 20 },
            reversal: { color: sea, fontSize: 11, fontWeight: 600, lineHeight: 17 },
            selected: { color: gold, fontSize: 11, fontWeight: 600, lineHeight: 17 },
          },
        },
        emphasis: { itemStyle: linkedStyle },
      }, {
        id: 'matrix-outlines',
        type: 'custom',
        coordinateSystem: 'cartesian2d',
        renderItem: matrixOutline,
        encode: { x: 0, y: 1 },
        data: tiles.filter(tile => tile.isReversal || tile.isActive)
          .map(({ id, value: [col, row], isActive }) => ({ id, value: [col, row, Number(isActive)] })),
        silent: true,
        tooltip: { show: false },
        z: 5,
      }],
    };
    display(option);
  }

  const observer = new ResizeObserver(() => {
    if (!chartInstance || !chartDom.clientWidth) return;
    if (chartInstance.getWidth() === chartDom.clientWidth && chartInstance.getHeight() === chartDom.clientHeight) return;
    // Resizing changes pixel coordinates, not which students are previewed.
    const activePreview = linkedIds;
    preview([]);
    chartInstance.dispatchAction({ type: "hideTip" });
    chartInstance.resize();
    if (lastView) renderLogic(lastView, true);
    if (activePreview.length) preview(activePreview);
  });
  observer.observe(chartDom);

  return {
    preview,
    setMode,
    getMode: () => ({ mode: currentMode, crossGrouping: grouping.value, cellKey: activeCellKey }),
    render(view) {
      revisit.hidden = !view.selectedIds.size;
      renderLogic(view);
    }
  };
}
