# perceived-centrality-vis

## 当前仓库结构

```text
perceived-centrality-vis/
├── README.md                      # 项目目录说明
├── .gitignore                     # Git 忽略规则
├── requirements.txt               # Python 依赖，当前使用 NetworkX
├── data/
│   ├── README.md                  # 数据来源、许可证、字段与处理说明
│   └── raw/
│       ├── graph_nodes.csv        # 原始节点表
│       ├── graph_edges.csv        # 原始有向关系表
│       ├── node_level_data.csv    # 学生属性和中心性数据
│       └── Instructions_for_Data.pdf  # 作者提供的字段说明
├── scripts/
│   └── prepare_data.py            # 核对 ID、计算偏差与社区，导出数据
└── web/
    ├── index.html                 # 页面与分析控件
    ├── style.css                  # 页面布局与公共样式
    ├── js/
    │   ├── main.js                # 数据读取与共享交互状态
    │   ├── scatter.js             # 自评与实际中心性散点图
    │   ├── network.js             # 班级有向关系图
    │   └── presentation.js        # 指标名称与偏差颜色
    └── data/
        └── centrality.json        # 前端读取的 11 个班级的处理结果
```

数据从 `data/raw/` 读入，经 `scripts/prepare_data.py` 处理后生成 `web/data/centrality.json`。数据引用、字段定义和生成命令见 [数据说明](data/README.md)。

## 本地启动

在仓库根目录启动静态服务。仓库已包含处理好的数据，浏览器需要联网加载 ECharts 5.6.0。

```powershell
python -m http.server 8000 --bind 127.0.0.1 --directory web
```

打开 [本地分析页面](http://127.0.0.1:8000)。页面默认显示班级 `71`，应有 **38 名学生、94 条关系、29 名主指标有效学生**。点选散点或关系图节点可检查双向高亮，散点图右上角的矩形工具可一次选择多人。切换主指标后，可在学生详情中查看新的实际十分位和偏差。

选择「全部班级」，用介数中心性对照特征向量中心性时，阈值为 `1` 档的反转人数为 **110/474**，调到 `2` 档后为 **49/474**。

## 接入对比面板

对比组件完成后，在 `web/index.html` 中给 `#comparison-view` 加上 `data-module="./comparison.js"`，并在 `<head>` 引入 `./comparison.css`。模块路径相对于 `web/js/main.js` 解析。组件导出 `createComparisonView(container, callbacks)`，返回带有 `render(view)` 的对象。

| 回调 | 参数 |
| --- | --- |
| `onClassSelect(classId)` | 班级 ID，或用 `null` 选择全部班级 |
| `onCommunitySelect(communityId)` | 如 `"71:1"`，或用 `null` 清除社区筛选 |
| `onStudentsSelect(ids)` | `nodes[].id` 的字符串数组，空数组表示选中零人 |

`view.dataset` 提供全量 `nodes`、`edges`、`classes`。`view.nodes` 和 `view.edges` 对应当前 `classId`、`communityId` 的范围，`view.classes` 为全量班级。`view.metric` 和 `view.comparisonMetric` 使用 `indegree`、`betweenness` 或 `eigenvector`。`view.selectedIds` 是当前选中 ID 的 `Set`，`view.selectionSource` 记录选择来源，清除选择后为 `null`。`view.threshold` 为偏差档数，`view.reversal` 提供配对有效人数 `eligibleCount`、反转人数 `count` 和反转学生的 ID 集合 `ids`。组件读取这些数据，通过回调更新共享状态。
