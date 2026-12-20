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

  function refreshGroupingOrMode() {
    activeCellKey = null;
    if (lastView?.selectionSource === "comparison" && callbacks.onClearSelection) {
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
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        chartDom.getAnimations().forEach(animation => animation.cancel());
        chartDom.animate([{ opacity: 0.45 }, { opacity: 1 }], { duration: 220, easing: "ease-out" });
      }
    };
  });

function renderLogic(view) {
  lastView = view;
  const { metric, comparisonMetric, classId, communityId } = view;
  heading.textContent = currentMode === "matrix" ? "指标反转总览" : "班级偏差对比";
  grouping.parentElement.hidden = currentMode !== "crossCommunity" || !classId;

  let chartNodes;
  if (currentMode === "class") {
    // 全班对比：全部原始数据，画出所有班级
    chartNodes = view.dataset.nodes;
  } else if (currentMode === "community") {
    // 社区编号属于各自的班级。选中某个社区后仍保留该班的其他社区用于对比。
    chartNodes = classId ? view.dataset.nodes.filter(n => n.classId === classId) : [];
  }else{
    // matrix矩阵：正常使用已经过滤完的 view.nodes（classId+communityId同时生效）
    chartNodes = view.nodes;
  }

  if (view.selectionSource !== "comparison") {
    activeCellKey = null;
  }

  const classText = classId ? `班级 ${classId}` : "全部班级";
  const commText = communityId ? `社区 ${communityId.split(":").pop()}` : "全部社区";
  const scopeText = `${classText} / ${commText}`;

  if (!chartInstance) {
    chartInstance = echarts.init(chartDom);
    chartInstance.getZr().on("click", onGridClick);
    chartInstance.on("click", "xAxis", ({ targetType, value }) => {
      if (currentMode !== "crossCommunity" || targetType !== "axisLabel") return;
      const group = chartInstance.getOption().series[0]?.data.find(item => item.name === value);
      if (group) callbacks.onStudentsSelect(group.studentIds);
    });
  }

  if (currentMode === "class") {
    hint.textContent = `点击柱子可下钻到对应班级，并联动上方图表。当前范围：${scopeText}`;
    drawBarChart(chartNodes, "classId", metric, "班级", false, classId);
  } else if (currentMode === "community") {
    if (chartNodes.length === 0) {
      const title = classId ? "当前班级没有学生数据" : "请先选择一个班级";
      hint.textContent = classId ? title : "在上方班级筛选器选择一个班级，即可查看该班的社区对比。";
      chartInstance.clear();
      chartInstance.setOption({ title: { text: title, left: 'center', top: 'center', textStyle: { color: '#889' } } });
      return;
    }
    hint.textContent = `点击柱子可筛选对应社区；全部社区保留展示，选中项高亮淡化其余。当前范围：${scopeText}`;
    const currentCommNum = communityId ? communityId.split(":").pop() : null;
    drawBarChart(chartNodes, "communityId", metric, "社区", true, currentCommNum);
  } else if (currentMode === "matrix") {
    if (chartNodes.length === 0) {
      hint.textContent = `当前筛选无有效学生。当前范围：${scopeText}`;
      chartInstance.clear();
      chartInstance.setOption({ title: { text: '无数据', left: 'center', top: 'center', textStyle: { color: '#889' } } });
      return;
    }
    const centerHint = view.threshold > 1
      ? `「未达阈值」表示偏差绝对值小于 ${view.threshold} 档。`
      : "「一致」表示偏差为 0。";
    const { count, eligibleCount } = view.reversal;
    const rate = eligibleCount ? `（${percentFormat.format(count / eligibleCount)}）` : "";
    hint.textContent = `${scopeText} · 阈值 ${view.threshold} 档 · 反转 ${count}/${eligibleCount} 人${rate}。${centerHint}点击格子高亮学生。`;
    drawMatrix(chartNodes, metric, comparisonMetric, view.threshold, eligibleCount, view.selectedIds);
  } else if (currentMode === "crossCommunity") {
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

  // 画柱状图（班级/社区通用）
  function drawBarChart(nodes, groupKey, metric, labelPrefix, isCommunity = false, activeId = null) {
    const stats = {};
    nodes.forEach(node => {
      let key = node[groupKey];
      if (!key) return;
      if (isCommunity) key = key.split(":").pop(); 

      if (!stats[key]) stats[key] = { over: 0, equal: 0, under: 0 };
      const cat = gapCategory(node.gaps[metric]);
      if (cat !== "missing") stats[key][cat]++;
    });

    const categories = Object.keys(stats).sort((a,b) => a.localeCompare(b, undefined, {numeric: true}));
    const totals = categories.map(key => stats[key].over + stats[key].equal + stats[key].under);
    
    const colorOver = '#e78a6b';  // 柔和橘红
    const colorEqual = '#b0c4c9'; // 柔和灰蓝
    const colorUnder = '#5fa5d9'; // 柔和天蓝

    // 【新增】一个内部函数，用来生成带有高亮/淡化效果的数据项
    const buildSeriesData = (key) => {
      return categories.map((c, index) => {
        // 判断当前项是不是选中的那一项
        const isActive = activeId !== null && String(c) === String(activeId);
        
        // 如果当前有选中项（activeId !== null），且这一项不是选中的，则半透明
        const opacity = activeId === null ? 1 : (isActive ? 1 : 0.45);

        const count = stats[c][key];
        const total = totals[index];
        return {
          value: total ? count / total : 0,
          count,
          total,
          itemStyle: { 
            opacity,
            shadowBlur: isActive ? 6 : 0,
            shadowColor: 'rgba(0, 0, 0, 0.1)',
            shadowOffsetY: isActive ? 2 : 0
          }  
        };
      });
    };

    const option = {
      animation: false,          // 全局关闭
      animationDuration: 0,      // 初始渲染时长设 0
      animationDurationUpdate: 0,// 更新时长设 0
      animationEasing: 'linear',
      animationEasingUpdate: 'linear',  
      textStyle: { fontFamily: '"Segoe UI", "Microsoft YaHei UI", sans-serif' },
      // 【改进点2】图例放到右上角，给下方柱子留出空间
      legend: { 
        top: 0, 
        right: 10, 
        icon: 'circle',
        itemWidth: 10, 
        itemHeight: 10,
        textStyle: { color: '#4c6370', fontSize: 12 }
      },
      tooltip: { 
        ...tooltipAppearance,
        trigger: 'axis', 
        axisPointer: { type: 'shadow' },
        formatter(items) {
          if (!items.length) return "";
          const { name, data: { total } } = items[0];
          const header = `${escapeHtml(name)} · 有效 ${total} 人`;
          if (!total) return header;
          return [header, ...items.map(({ marker, seriesName, data }) =>
            `${marker}${escapeHtml(seriesName)} ${data.count} 人（${percentFormat.format(data.value)}）`,
          )].join("<br>");
        },
      },
      grid: { left: '8%', right: '10%', bottom: '5%', top: '15%', containLabel: true },
      xAxis: { 
        type: 'category', 
        data: categories.map(c => `${labelPrefix} ${c}`),
        axisLine: { lineStyle: { color: '#d4dfe2' } },
        axisLabel: { margin: 10,
            formatter: (label, index) => `${label}\n有效 ${totals[index]} 人`,
            fontWeight: (value, index) => (activeId !== null && String(categories[index]) === String(activeId)) ? 'bold' : 'normal',
            color: (value, index) => (activeId !== null && String(categories[index]) === String(activeId)) ? '#162d40' : '#4c6370'
         } 
      },
      yAxis: percentageAxis("偏差比例"),
      series: [
        { 
          name: CATEGORY_LABELS['over'], 
          type: 'bar', 
          stack: 'total', 
          // 限制柱子最大宽度，避免太胖或太挤，并在最顶层加圆角
          barMaxWidth: 36,
          itemStyle: { color: colorOver }, 
          data: buildSeriesData('over'),
        },
        { 
          name: CATEGORY_LABELS['equal'], 
          type: 'bar', 
          stack: 'total', 
          itemStyle: { color: colorEqual }, 
          data: buildSeriesData('equal'),
        },
        { 
          name: CATEGORY_LABELS['under'], 
          type: 'bar', 
          stack: 'total', 
          // 给最底部的蓝色柱加圆角（视觉上更温润）
          itemStyle: { color: colorUnder, borderRadius: [4, 4, 0, 0] }, 
          data: buildSeriesData('under'),
        }
      ]
    };
    chartInstance.clear(); 
    chartInstance.setOption(option);
  }

  function drawCrossCommunityChart(view, scopeText) {
    chartInstance.clear();
    if (!view.classId) {
      hint.textContent = "选择一个班级后，可按跨社区邻居分组比较反转率。";
      chartInstance.setOption({
        title: { text: "请先选择一个班级", left: "center", top: "center", textStyle: { color: "#889" } },
      });
      return;
    }

    const groups = grouping.value === "share"
      ? groupCrossCommunityReversals(view, "share")
      : view.crossCommunityGroups;
    const data = groups.map(group => ({
      ...group,
      value: group.total ? group.studentIds.length / group.total : null,
    }));
    const formatGroup = group => group.total
      ? `${group.studentIds.length}/${group.total} 人（${percentFormat.format(group.value)}）`
      : "无有效样本";
    const shareNote = grouping.value === "share" ? "占比按班内全部不同邻居计算，50% 归入中间组。" : "";
    hint.textContent = `${scopeText} · ${METRICS[view.metric]}对照${METRICS[view.comparisonMetric]} · 阈值 ${view.threshold} 档。${shareNote}分母为两项偏差均有效且有邻居的学生。点选组名或对应图列可高亮该组反转者。`;
    chartInstance.setOption({
      animation: false,
      grid: { left: "8%", right: "10%", bottom: "8%", top: "16%", containLabel: true },
      xAxis: {
        type: "category",
        data: groups.map(group => group.name),
        triggerEvent: true,
        axisLabel: {
          interval: 0,
          formatter(name, index) {
            const group = groups[index];
            return name + "\n" + (group.total ? `${group.studentIds.length}/${group.total} 人` : "无有效样本");
          },
        },
      },
      yAxis: percentageAxis("反转率"),
      tooltip: { ...tooltipAppearance, formatter: ({ data: group }) => `${group.name}<br>${formatGroup(group)}` },
      series: [{
        type: "bar",
        barMaxWidth: 64,
        itemStyle: { color: "#126c64" },
        label: { show: true, position: "top", formatter: ({ data: group }) => group.total ? percentFormat.format(group.value) : "" },
        data,
      }],
    });
  }

  function drawMatrix(nodes, metric, comparisonMetric, threshold, eligibleCount, selectedIds) {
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
        isReversal,
        isActive,
        selectedCount,
        itemStyle: { color: echarts.color.lerp(count / maxCount, palette) },
      };
    });

    const option = {
      animation: false,
      textStyle: { fontFamily: '"Segoe UI", "Microsoft YaHei UI", sans-serif' },
      tooltip: {
        ...tooltipAppearance,
        confine: true,
        position: 'top',
        formatter: ({ value: [col, row, count], data }) => {
          const share = eligibleCount ? percentFormat.format(count / eligibleCount) : '—';
          const transition = `主指标${catLabels[row]} → 对照指标${catLabels[col]}`;
          const sample = eligibleCount ? `占两项均有效的 ${eligibleCount} 人（${share}）` : '当前范围没有两项均有效的学生';
          const selected = selectedIds.size ? `<br>其中已选 ${data.selectedCount} 人` : '';
          return `${data.isReversal ? '<strong>反转</strong><br>' : ''}${transition}<br><strong>${count} 人</strong> · ${sample}${selected}`;
        },
      },
      aria: { enabled: true, label: { description: hint.textContent } },
      grid: { left: '17%', right: '12%', top: 40, bottom: 67 },
      xAxis: { 
        type: 'category', 
        data: catLabels, 
        name: `对照 (${METRICS[comparisonMetric]})`, 
        nameLocation: 'middle',
        nameGap: 35,
        position: 'bottom',
        nameTextStyle: { color: '#162d40', fontWeight: 600, fontSize: 13 },
        axisLine: { lineStyle: { color: '#d4dfe2' } },
        axisLabel: { color: '#162d40', fontWeight: 600, margin: 10 }
      },
      yAxis: { 
        type: 'category', 
        data: catLabels, 
        name: `主指标 (${METRICS[metric]})`,
        nameTextStyle: { color: '#162d40', fontWeight: 600, fontSize: 13, padding: [0, 0, 10, 0] },
        axisLine: { lineStyle: { color: '#d4dfe2' } },
        axisLabel: { color: '#162d40', fontWeight: 600 }
      },
      series: [{
        name: '转移人数',
        type: 'heatmap',
        data: tiles,
        itemStyle: { borderColor: '#fff', borderWidth: 3 },
        label: {
          show: true,
          formatter: ({ value, data }) => {
            const caption = data.isActive ? `已选 ${data.selectedCount}` : data.isReversal ? '反转' : '';
            const count = `{${value[2] ? 'count' : 'zero'}|${value[2]}}`;
            return caption ? `${count}\n{caption|${caption}}` : count;
          },
          rich: {
            count: { color: '#162d40', fontSize: 22, fontWeight: 700, lineHeight: 26 },
            zero: { color: '#5f7480', fontSize: 18, fontWeight: 550, lineHeight: 24 },
            caption: { color: REVERSAL_OUTLINE, fontSize: 11, fontWeight: 650, lineHeight: 17 },
          },
        },
        emphasis: { itemStyle: { shadowBlur: 8, shadowColor: 'rgba(22, 45, 64, 0.2)' } },
      }, {
        id: 'matrix-outlines',
        type: 'custom',
        coordinateSystem: 'cartesian2d',
        renderItem: matrixOutline,
        encode: { x: 0, y: 1 },
        data: tiles.filter(tile => tile.isReversal || tile.isActive)
          .map(({ value: [col, row], isActive }) => [col, row, Number(isActive)]),
        silent: true,
        tooltip: { show: false },
        z: 5,
      }],
    };
    chartInstance.clear();
    chartInstance.setOption(option);
  }

  const observer = new ResizeObserver(() => {
    if (!chartInstance || !container.clientWidth) return;
    chartInstance.dispatchAction({ type: "hideTip" });
    chartInstance.resize();
  });
  observer.observe(container);

  return {
    setMode,
    getMode: () => ({ mode: currentMode, crossGrouping: grouping.value, cellKey: activeCellKey }),
    render(view) { renderLogic(view); }
  };
}
