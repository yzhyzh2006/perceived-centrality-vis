import { gapCategory, CATEGORY_LABELS, METRICS } from "./presentation.js";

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
      </div>
    </div>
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
  };
  const hint = container.querySelector("#panel-hint");

  Object.entries(tabs).forEach(([mode, btn]) => {
    btn.onclick = () => {
      currentMode = mode;
      Object.values(tabs).forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      if (lastView) renderLogic(lastView);
    };
  });

function renderLogic(view) {
  lastView = view;
  const { metric, comparisonMetric, classId, communityId } = view;

  let chartNodes;
  if (currentMode === "class") {
    // 全班对比：全部原始数据，画出所有班级
    chartNodes = view.dataset.nodes;
  } else if(currentMode === "community"){
    //只过滤班级，忽略communityId，保留该班级下全部社区学生！
    if(classId === null){
      // classId=null：全部班级，拿全部学生
      chartNodes = view.dataset.nodes;
    }else{
      // 指定班级：只筛选班级，不筛社区
      chartNodes = view.dataset.nodes.filter(n => n.classId === classId);
    }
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

  const chartDom = container.querySelector("#echarts-container");
  if (!chartInstance) {
    chartInstance = echarts.init(chartDom);
  }

  chartInstance.getZr().off('click');
  chartInstance.getZr().on('click', (e) => {
    const pointInPixel = [e.offsetX, e.offsetY];
    if (!chartInstance.containPixel('grid', pointInPixel)) return;
    const res = chartInstance.convertFromPixel({ seriesIndex: 0 }, pointInPixel);
    if (!res) return;

    if (currentMode === "class" || currentMode === "community") {
      const xIndex = res[0];
      const option = chartInstance.getOption();
      const xAxisData = option.xAxis[0].data;
      if (xAxisData && xAxisData[xIndex]) {
        const name = xAxisData[xIndex];
        if (currentMode === "class") {
          callbacks.onClassSelect(name.replace("班级 ", ""));
        } else if (currentMode === "community" && lastView) {
          // 点击社区柱子，通知上层更新state.communityId，驱动矩阵/散点/网络图过滤
          callbacks.onCommunitySelect(`${lastView.classId}:${name.replace("社区 ", "")}`);
        }
      }
    } else if (currentMode === "matrix") {
      const col = Math.round(res[0]);
      const row = Math.round(res[1]);
      if (col >= 0 && col < 3 && row >= 0 && row < 3) {
        const key = `${row}-${col}`;
        activeCellKey = key;
        if (window._matrixCellData && window._matrixCellData[key]) {
          callbacks.onStudentsSelect(window._matrixCellData[key]);
        }
      }
    }
  });

  if (currentMode === "class") {
    hint.textContent = `点击柱子可下钻到对应班级，并联动上方图表。当前范围：${scopeText}`;
    drawBarChart(chartNodes, "classId", metric, "班级", false, classId);
  } else if (currentMode === "community") {
    if (chartNodes.length === 0) {
      hint.textContent = "当前筛选条件下没有学生数据";
      chartInstance.clear();
      chartInstance.setOption({ title: { text: '无数据', left: 'center', top: 'center', textStyle: { color: '#889' } } });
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
    hint.textContent = `纵轴为主指标，横轴为对照指标。点击格子高亮学生。当前范围：${scopeText}`;
    drawMatrix(chartNodes, metric, comparisonMetric, activeCellKey, view.threshold);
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
    
    const colorOver = '#e78a6b';  // 柔和橘红
    const colorEqual = '#b0c4c9'; // 柔和灰蓝
    const colorUnder = '#5fa5d9'; // 柔和天蓝

    // 【新增】一个内部函数，用来生成带有高亮/淡化效果的数据项
    const buildSeriesData = (key) => {
      return categories.map(c => {
        // 判断当前项是不是选中的那一项
        const isActive = activeId !== null && String(c) === String(activeId);
        
        // 如果当前有选中项（activeId !== null），且这一项不是选中的，则半透明
        const opacity = activeId === null ? 1 : (isActive ? 1 : 0.45);

        return {
          value: stats[c][key],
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
        trigger: 'axis', 
        axisPointer: { type: 'shadow' },
        backgroundColor: 'rgba(22, 45, 64, 0.9)',
        textStyle: { color: '#fff' }
      },
      grid: { left: '8%', right: '10%', bottom: '5%', top: '15%', containLabel: true },
      xAxis: { 
        type: 'category', 
        data: categories.map(c => `${labelPrefix} ${c}`),
        axisLine: { lineStyle: { color: '#d4dfe2' } },
        axisLabel: { margin: 10,
            fontWeight: (value, index) => (activeId !== null && String(categories[index]) === String(activeId)) ? 'bold' : 'normal',
            color: (value, index) => (activeId !== null && String(categories[index]) === String(activeId)) ? '#162d40' : '#4c6370'
         } 
      },
      yAxis: { 
        type: 'value', 
        name: '人数', 
        nameTextStyle: { color: '#4c6370', padding: [0, 0, 0, -25] },
        splitLine: { lineStyle: { color: '#e4ebed', type: 'dashed' } },
        axisLabel: { color: '#4c6370' }
      },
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

  function drawMatrix(nodes, metric, comparisonMetric, activeCellKey, threshold) {
    const catToIndex = { "over": 0, "equal": 1, "under": 2 };
    const catLabels = [CATEGORY_LABELS['over'], CATEGORY_LABELS['equal'], CATEGORY_LABELS['under']];
    const matrixData = []; 
    const cellStudents = {}; 

    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) {
        matrixData.push([i, j, 0]);
      }
    }

    nodes.forEach(node => {
      const gap1 = node.gaps[metric]; 
      const gap2 = node.gaps[comparisonMetric];
      if (!Number.isFinite(gap1) || !Number.isFinite(gap2)) return;

        //按照当前阈值划分三类，和main.js countReversals口径保持一致
        function getCat(gap) {
          if (gap >= threshold) return "over";
          if (gap <= -threshold) return "under";
          return "equal";
        }
        const cat1 = getCat(gap1);
        const cat2 = getCat(gap2);

        const r = catToIndex[cat1];
        const c = catToIndex[cat2];
        const idx = matrixData.findIndex(d => d[0] === c && d[1] === r);
        matrixData[idx][2] += 1;

        const key = `${r}-${c}`;
        if (!cellStudents[key]) cellStudents[key] = [];
        cellStudents[key].push(node.id);
      });
    window._matrixCellData = cellStudents;

    const accentColor = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#126c64';

    const option = {
      animation: false, // 全局关闭动画
      textStyle: { fontFamily: '"Segoe UI", "Microsoft YaHei UI", sans-serif' },
      tooltip: { 
        position: 'top', 
        formatter: (p) => `${catLabels[p.value[1]]} → ${catLabels[p.value[0]]}: <b>${p.value[2]}</b> 人` 
      },
      grid: { left: '12%', right: '18%', top: '12%', bottom: '18%' },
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
      visualMap: {
        min: 0, max: Math.max(...matrixData.map(d => d[2]), 5),
        calculable: true, orient: 'vertical', right: '10%', top: 'center',
        itemWidth: 20, itemHeight: 180,
        textStyle: { color: '#4c6370' },
        inRange: { color: ['#f3f6f7', '#d7e8e7', '#9cd3c7', '#55a89b'] }
      },
      series: [{
        name: '转移人数', 
        type: 'heatmap', 
        data:matrixData.map(item => {
          const row = item[1];
          const col = item[0];
          const isActive = activeCellKey === `${row}-${col}`;
          return {
            value: item,
            itemStyle: isActive ? {
              borderColor: '#d2d8dd', // 边框
              borderWidth: 2,         // 边框加粗
              shadowBlur: 10,
              shadowColor: 'rgba(22, 45, 64, 0.4)'
            } : {}
          };
        }),
        label: { 
          show: true, 
          formatter: (p) => p.value[2] > 0 ? p.value[2] : '',
          color: '#162d40',
          fontWeight: 600
        },
        itemStyle: {
          borderColor: '#fff',
          borderWidth: 2
        },
        emphasis: { itemStyle: { shadowBlur: 10, shadowColor: 'rgba(0, 0, 0, 0.2)' } }
      }]
    };
    chartInstance.clear();
    chartInstance.setOption(option);
  }

  const observer = new ResizeObserver(() => { if(chartInstance) chartInstance.resize(); });
  observer.observe(container);

  return {
    render(view) { renderLogic(view); }
  };
}