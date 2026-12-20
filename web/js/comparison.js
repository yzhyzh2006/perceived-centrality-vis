import { escapeHtml, gapCategory, groupCrossCommunityReversals, transitionCells, CATEGORY_LABELS, METRICS } from "./presentation.js";

const percentFormat = new Intl.NumberFormat("zh-CN", {
  style: "percent", maximumFractionDigits: 1,
});
const tooltipAppearance = {
  confine: true,
  className: 'chart-tooltip',
  backgroundColor: 'rgba(255,255,255,.92)',
  textStyle: { color: '#16324f' },
};

function percentageAxis(name) {
  return {
    type: "value",
    name,
    min: 0,
    max: 1,
    interval: 0.25,
    nameTextStyle: { color: "#4c6370" },
    splitLine: { lineStyle: { color: "#e4ebed", type: "dashed" } },
    axisLabel: { color: "#4c6370", formatter: value => percentFormat.format(value) },
  };
}

const REVERSAL_OUTLINE = '#126c64';
const ACTIVE_CELL_OUTLINE = '#163b4c';
const linkedEmphasis = {
  itemStyle: {
    opacity: 1, borderColor: '#087c81', borderWidth: 2,
    shadowBlur: 12, shadowColor: 'rgba(9, 151, 145, 0.32)',
  },
};
const selectedBadge = {
  fontSize: 11, fontWeight: 600, color: '#13565d', backgroundColor: '#d9f4ee',
  padding: [2, 5], borderRadius: 4, lineHeight: 20,
};

function matrixOutline(_params, api) {
  const [x, y] = api.coord([api.value(0), api.value(1)]);
  const [width, height] = api.size([1, 1]);
  const inset = 4;
  const selected = api.value(2) === 1;
  return {
    type: 'rect',
    shape: { x: x - width / 2 + inset, y: y - height / 2 + inset, width: width - 2 * inset, height: height - 2 * inset, r: 5 },
    style: { fill: 'none', stroke: selected ? ACTIVE_CELL_OUTLINE : REVERSAL_OUTLINE, lineWidth: selected ? 3 : 2 },
  };
}

function matrixMargins(width) {
  return width < 420 ? { left: 62, right: 10 } : { left: '17%', right: '12%' };
}

export function createComparisonView(container, callbacks) {
  // 复用页面骨架的排版
  container.innerHTML = `
    <div class="comparison-header">
      <div class="comparison-title-group">
        <h2>班级偏差对比</h2>
        <p id="panel-hint" class="chart-heading-p">默认显示各班偏差比例</p>
      </div>
      <div class="comparison-tabs">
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
    <div id="echarts-container"></div>
  `;

  let currentMode = "class"; 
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
  const hint = container.querySelector("#panel-hint");
  const chartDom = container.querySelector("#echarts-container");
  const grouping = container.querySelector("#cross-grouping");

  // Hovering links the charts without changing the selection or undo stack.
  // A separate highlight key keeps ECharts' own local hover independent.
  function preview(ids) {
    linkedIds = ids;
    const members = new Set(ids);
    const next = ids.length ? marks.filter(mark => mark.ids.some(id => members.has(id))) : [];
    const apply = (type, items) => {
      if (!items.length) return;
      const batch = items.map(({ seriesIndex, dataIndex }) => ({ seriesIndex, dataIndex }));
      chartInstance.dispatchAction({ type, batch, highlightKey: 'linked', notBlur: true }, { silent: true });
    };
    apply('downplay', highlighted.filter(item => !next.includes(item)));
    apply('highlight', next.filter(item => !highlighted.includes(item)));
    highlighted = next;
  }

  function publish(ids) {
    callbacks.onPreview?.(ids || []);
  }

  function display(option, key = currentMode) {
    const changed = key !== layoutKey;
    const motion = !reducedMotion.matches;
    marks = [];
    option.series?.forEach((series, seriesIndex) => {
      if (series.silent) return;
      series.data.forEach(({ studentIds }, dataIndex) => {
        if (studentIds?.length) marks.push({ ids: studentIds, seriesIndex, dataIndex });
      });
    });
    // Preserve the series and data IDs during metric/selection updates so the
    // bars interpolate in place. Only a new coordinate system needs a reset.
    chartInstance.setOption({
      animation: motion,
      animationDuration: 430, animationEasing: 'cubicOut',
      animationDurationUpdate: 320, animationEasingUpdate: 'cubicInOut',
      stateAnimation: { duration: motion ? 150 : 0 },
      textStyle: { fontFamily: '"Segoe UI", "Microsoft YaHei UI", sans-serif' },
      ...option,
    }, { notMerge: changed });
    if (changed) {
      chartDom.getAnimations().forEach(animation => animation.cancel());
      if (layoutKey && motion) {
        chartDom.animate([{ opacity: .35, transform: 'translateY(5px)' }, { opacity: 1, transform: 'none' }],
          { duration: 270, easing: 'ease-out' });
      }
    }
    layoutKey = key;
  }

  function empty(message) {
    display({ title: { text: message, left: 'center', top: 'center', textStyle: { color: '#647883' } } }, 'empty');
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
    if (!chartInstance) bindChart();

    // Keep all other groups visible when drilling into a class or community.
    // The matrix and cross-community chart instead use the filtered scope.
    if (currentMode === 'class') {
      drawBarChart(view.dataset.nodes, metric, '班级', false, classId, scopeText);
    } else if (currentMode === 'community') {
      const classmates = view.dataset.nodes.filter(n => n.classId === classId);
      if (!classmates.length) {
        const title = classId ? '当前班级没有学生数据' : '请先选择一个班级';
        hint.textContent = classId ? title : '在上方班级筛选器选择一个班级，即可查看该班的社区对比。';
        empty(title);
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
    const order = selectedIds.size ? '有效人数、已选人数' : '有效人数';
    const note = missing ? `已选学生中有 ${missing} 人缺少评分，不计入柱高。` : '';
    hint.textContent = `${scopeText} · 悬停色段预览，点击柱子切换${labelPrefix}。柱下依次为${labelPrefix}、${order}。${note}`;
    const palette = { over: '#e78a6b', equal: '#b0c4c9', under: '#5fa5d9' };
    const series = Object.entries(palette).map(([key, color]) => ({
      id: key, name: CATEGORY_LABELS[key], type: 'bar', stack: 'total', barMaxWidth: 38,
      itemStyle: { color }, emphasis: linkedEmphasis,
      data: groups.map(group => {
        const studentIds = group[key];
        const selectedCount = studentIds.filter(id => selectedIds.has(id)).length;
        const active = group.key === activeId;
        const muted = activeId !== null && !active;
        return {
          id: group.key,
          value: group.valid ? studentIds.length / group.valid : 0,
          studentIds, selectedCount,
          itemStyle: {
            opacity: muted ? .42 : selectedIds.size && !group.selected ? .65 : 1,
            borderWidth: selectedCount ? 1.5 : 0, borderColor: ACTIVE_CELL_OUTLINE,
            borderRadius: key === 'under' ? [4, 4, 0, 0] : 0,
          },
        };
      }),
    }));

    const option = {
      legend: {
        top: 0, right: 6, icon: 'circle', itemWidth: 10, itemHeight: 10,
        textStyle: { color: '#4c6370', fontSize: 12 },
      },
      tooltip: {
        ...tooltipAppearance,
        trigger: 'axis',
        axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(22, 88, 111, .05)' } },
        formatter(items) {
          if (!items.length) return '';
          const group = groups[items[0].dataIndex];
          const header = `${escapeHtml(items[0].name)} · 有效 ${group.valid} 人`;
          const lines = [header];
          if (selectedIds.size) {
            const missing = group.selectedMissing ? `，其中 ${group.selectedMissing} 人缺少评分` : '';
            lines.push(`已选 ${group.selected} 人${missing}`);
          }
          if (group.valid) {
            for (const { marker, seriesName, data } of items) {
              const selected = data.selectedCount ? ` · 已选 ${data.selectedCount}` : '';
              lines.push(`${marker}${escapeHtml(seriesName)} ${data.studentIds.length} 人（${percentFormat.format(data.value)}）${selected}`);
            }
          }
          return lines.join('<br>');
        },
      },
      grid: { left: 52, right: 16, bottom: 70, top: 37 },
      xAxis: {
        type: 'category', data: groups.map(g => `${labelPrefix} ${g.key}`),
        axisLine: { lineStyle: { color: '#d4dfe2' } },
        axisTick: { show: false },
        axisLabel: {
          margin: 9, interval: 0,
          rich: {
            active: { color: '#16324f', fontWeight: 700, lineHeight: 18 },
            name: { color: '#40576a', lineHeight: 18 },
            total: { color: '#5d7380', fontSize: 11, lineHeight: 17 },
            selected: selectedBadge, short: { ...selectedBadge, padding: [2, 2] },
          },
          formatter(label, index) {
            const group = groups[index];
            const narrow = chartInstance.getWidth() - 68 < groups.length * 65;
            const title = group.key === activeId ? 'active' : 'name';
            const name = narrow ? group.key : label;
            const sample = narrow ? group.valid : `有效 ${group.valid} 人`;
            const badge = !group.selected ? '' : narrow
              ? `\n{short|${group.selected}}` : `\n{selected|已选 ${group.selected}}`;
            return `{${title}|${name}}\n{total|${sample}}${badge}`;
          },
        },
      },
      yAxis: percentageAxis('偏差比例'),
      series,
    };
    display(option, isCommunity ? `community:${lastView.classId}` : 'class');
  }

  function drawCrossCommunityChart(view, scopeText) {
    if (!view.classId) {
      hint.textContent = "选择一个班级后，可按跨社区邻居分组比较反转率。";
      empty("请先选择一个班级");
      return;
    }

    const groups = grouping.value === "share"
      ? groupCrossCommunityReversals(view, "share")
      : view.crossCommunityGroups;
    const data = groups.map(group => {
      const selected = group.studentIds.filter(id => view.selectedIds.has(id)).length;
      return {
        ...group, selected, id: group.name,
        value: group.total ? group.studentIds.length / group.total : null,
        itemStyle: { borderColor: ACTIVE_CELL_OUTLINE, borderWidth: selected ? 2 : 0 },
      };
    });
    const formatGroup = group => group.total
      ? `${group.studentIds.length}/${group.total} 人（${percentFormat.format(group.value)}）`
      : "无有效样本";
    const shareNote = grouping.value === "share" ? "占比按班内全部不同邻居计算，50% 归入中间组。" : "";
    hint.textContent = `${scopeText} · ${METRICS[view.metric]}对照${METRICS[view.comparisonMetric]} · 阈值 ${view.threshold} 档。${shareNote}分母为两项偏差均有效且有邻居的学生。点选组名或对应图列可高亮该组反转者。`;
    display({
      grid: { left: 52, right: 16, bottom: 68, top: 35 },
      xAxis: {
        type: "category",
        data: groups.map(group => group.name),
        triggerEvent: true,
        axisLabel: {
          interval: 0,
          rich: { selected: selectedBadge },
          lineHeight: 17,
          formatter(name, index) {
            const group = data[index];
            const badge = group.selected ? `\n{selected|已选 ${group.selected}}` : '';
            const label = chartInstance.getWidth() < 350 ? name.replace(' ', '') : name;
            return label + "\n" + (group.total ? `${group.studentIds.length}/${group.total} 人` : "无有效样本") + badge;
          },
        },
      },
      yAxis: percentageAxis("反转率"),
      tooltip: { ...tooltipAppearance, formatter: ({ data: group }) =>
        `${group.name}<br>${formatGroup(group)}` + (group.selected ? `<br>反转者中已选 ${group.selected} 人` : '') },
      series: [{
        id: 'cross-reversals', type: "bar",
        barMaxWidth: 64,
        itemStyle: { color: "#177c74", borderRadius: [5, 5, 0, 0] },
        emphasis: linkedEmphasis,
        label: { show: true, position: "top", formatter: ({ data: group }) => group.total ? percentFormat.format(group.value) : "" },
        data,
      }],
    }, 'crossCommunity:' + grouping.value);
  }

  function drawMatrix(nodes, metric, comparisonMetric, threshold, eligibleCount, selectedIds) {
    const compact = chartDom.clientHeight < 285;
    const centerLabel = threshold > 1 ? "未达阈值" : CATEGORY_LABELS.equal;
    const catLabels = [CATEGORY_LABELS.over, centerLabel, CATEGORY_LABELS.under];
    const cells = transitionCells(nodes, metric, comparisonMetric, threshold);

    const maxCount = Math.max(1, ...cells.map(({ value }) => value[2]));
    const tiles = cells.map(cell => {
      const [col, row, count] = cell.value;
      const isReversal = Math.abs(row - col) === 2;
      const selectedCount = cell.studentIds.filter(id => selectedIds.has(id)).length;
      const isActive = selectedCount > 0 || activeCellKey === `${row}-${col}`;
      const palette = isReversal ? ['#eef8f5', '#a7d9ce'] : ['#f5f7f8', '#d7e5e7'];
      return {
        ...cell,
        id: `tile-${row}-${col}`,
        isReversal,
        isActive,
        selectedCount,
        itemStyle: { color: echarts.color.lerp(count / maxCount, palette) },
      };
    });

    const option = {
      tooltip: {
        ...tooltipAppearance,
        confine: true,
        position([x, y], params, dom, rect, { viewSize, contentSize }) {
          const [width, height] = viewSize;
          const [w, h] = contentSize;
          const left = x < width / 2 ? width - w - 6 : 6;
          return [left, Math.max(0, Math.min(height - h, y - h / 2))];
        },
        formatter: ({ value: [col, row, count], data }) => {
          const share = eligibleCount ? percentFormat.format(count / eligibleCount) : '—';
          const transition = `主指标${catLabels[row]} → 对照指标${catLabels[col]}`;
          const sample = eligibleCount ? `占两项均有效的 ${eligibleCount} 人（${share}）` : '当前范围没有两项均有效的学生';
          const selected = selectedIds.size ? `<br>其中已选 ${data.selectedCount} 人` : '';
          return `${data.isReversal ? '<strong>反转</strong><br>' : ''}${transition}<br><strong>${count} 人</strong> · ${sample}${selected}`;
        },
      },
      aria: { enabled: true, label: { description: hint.textContent } },
      grid: { ...matrixMargins(chartInstance.getWidth()), top: compact ? 25 : 40, bottom: compact ? 44 : 67 },
      xAxis: { 
        type: 'category', 
        data: catLabels, 
        name: `对照 (${METRICS[comparisonMetric]})`, 
        nameLocation: 'middle',
        nameGap: compact ? 26 : 35,
        position: 'bottom',
        nameTextStyle: { color: '#162d40', fontWeight: 600, fontSize: 13 },
        axisLine: { lineStyle: { color: '#d4dfe2' } },
        axisLabel: { color: '#162d40', fontWeight: 600, margin: 10, interval: 0 }
      },
      yAxis: { 
        type: 'category', 
        data: catLabels, 
        name: `主指标 (${METRICS[metric]})`,
        nameGap: compact ? 8 : 15,
        nameTextStyle: { color: '#162d40', fontWeight: 600, align: 'left', fontSize: 13, padding: [0, 0, compact ? 0 : 10, 0] },
        axisLine: { lineStyle: { color: '#d4dfe2' } },
        axisLabel: { color: '#162d40', fontWeight: 600 }
      },
      series: [{
        id: 'transition-cells', name: '转移人数',
        type: 'heatmap',
        data: tiles,
        itemStyle: { borderColor: '#fff', borderWidth: 3 },
        label: {
          show: true,
          formatter: ({ value, data }) => {
            const caption = data.isActive ? `已选 ${data.selectedCount}` : data.isReversal ? '反转' : '';
            const count = `{${value[2] ? 'count' : 'zero'}|${value[2]}}`;
            return caption ? `${count}${compact ? '   ' : '\n'}{caption|${caption}}` : count;
          },
          rich: {
            count: { color: '#162d40', fontSize: compact ? 17 : 22, fontWeight: 700, lineHeight: compact ? 20 : 26 },
            zero: { color: '#5f7480', fontSize: 18, fontWeight: 550, lineHeight: 24 },
            caption: { color: REVERSAL_OUTLINE, fontSize: 11, fontWeight: 650, lineHeight: 17 },
          },
        },
        emphasis: { itemStyle: { ...linkedEmphasis.itemStyle, borderWidth: 4 } },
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
    if (layoutKey === 'matrix' && lastView) renderLogic(lastView, true);
    if (activePreview.length) preview(activePreview);
  });
  observer.observe(chartDom);

  return {
    preview,
    setMode,
    getMode: () => ({ mode: currentMode, crossGrouping: grouping.value, cellKey: activeCellKey }),
    render(view) { renderLogic(view); }
  };
}
