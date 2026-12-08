# perceived-centrality-vis

## 当前仓库结构

```text
perceived-centrality-vis/
├── README.md                        # 项目目录说明
├── .gitignore                       # Git 忽略规则
├── requirements.txt                 # Python 依赖，当前使用 NetworkX
├── data/
│   ├── README.md                    # 数据来源、许可证、字段与处理说明
│   └── raw/
│       ├── graph_nodes.csv          # 原始节点表
│       ├── graph_edges.csv          # 原始有向关系表
│       ├── node_level_data.csv      # 学生属性和中心性数据
│       └── Instructions_for_Data.pdf # 作者提供的字段说明
├── scripts/
│   └── prepare_data.py              # 核对 ID、计算偏差与社区，导出数据
└── web/
    ├── index.html                   # 页面与分析控件
    ├── style.css                    # 页面布局与公共样式
    ├── comparison.css               # 对比面板样式
    ├── js/
    │   ├── main.js                  # 数据读取与共享交互状态
    │   ├── scatter.js               # 自评与实际中心性散点图
    │   ├── network.js               # 班级有向关系图
    │   ├── presentation.js          # 指标名称与偏差颜色
    │   └── comparison.js             # 对比面板组件：createComparisonView(container, callbacks)
    └── data/
        └── centrality.json          # 前端读取的 11 个班级的处理结果

```

数据从 `data/raw/` 读入，经 `scripts/prepare_data.py` 处理后生成 `web/data/centrality.json`。数据引用、字段定义和生成命令见 [数据说明](data/README.md)。

## 本地启动

在仓库根目录启动静态服务。仓库已包含处理好的数据，浏览器需要联网加载 ECharts 5.6.0。

```powershell
python -m http.server 8000 --bind 127.0.0.1 --directory web
```

打开 [本地分析页面](http://127.0.0.1:8000)。页面默认显示班级 `71`，应有 **38 名学生、94 条关系、29 名主指标有效学生**。点选散点或关系图节点可检查双向高亮，散点图右上角的矩形工具可一次选择多人。切换主指标后，可在学生详情中查看新的实际十分位和偏差。

选择「全部班级」，用介数中心性对照特征向量中心性时，阈值为 `1` 档的反转人数为 **110/474**，调到 `2` 档后为 **49/474**。

## 对比面板口径说明

- **全班对比**：使用全量班级数据，选中班级仅做柱子高亮淡化。
- **社区对比**：选择一个班级后显示该班全部社区。选中社区仅样式高亮，其余柱子保留、半透明淡化。全部班级模式下会提示先选班。
- **指标转移矩阵**：遵从页面完整筛选（班级 + 社区同时生效），分类跟随反转阈值滑块动态变化。
- **跨社区联系**：选择班级后，在当前筛选范围内对照「无跨社区邻居」与「有跨社区邻居」两组的反转率。沿用当前两项指标和阈值，每组分母为两项评分均有效且有邻居的人数。点击柱子可高亮该组的反转者。

全班和社区对比按原始偏差将每组分成高估、一致、低估，默认显示各类占该组有效评分人数的比例。横轴标出有效人数，悬停可查看各类人数。3×3 转移矩阵按当前阈值划分高估、中间类别和低估，与页面反转统计和反转案例的口径一致。阈值为 1 档时，中间类别「一致」表示偏差为 0。阈值大于 1 档时，该类别显示为「未达阈值」，表示偏差绝对值小于所选档数。

## 接入对比面板

对比组件已在 `web/index.html` 接入：`<head>` 中引入 `./comparison.css` 样式，`#comparison‑view` 节点配置 `data‑module="./comparison.js"`，模块路径相对于 `web/js/main.js` 解析。组件导出 `createComparisonView(container, callbacks)`，返回带有 `render(view)` 的对象。

组件包含「全班对比」「社区对比」「指标转移矩阵」「跨社区联系」四种模式。用户选择班级、社区或学生时，组件通过回调通知主程序更新共享状态，并与散点图、关系图联动刷新。

- 点击班级柱子：切换班级筛选，散点图、关系图、矩阵同步更新范围；
- 点击社区柱子：切换社区筛选，散点图、关系图、矩阵同步更新范围；
- 点击矩阵格子：高亮该格子对应的一批学生，散点图、关系图同步选中。
- 点击跨社区联系柱子：高亮该组中符合当前阈值的反转学生。


| 回调 | 参数 |
| --- | --- |
| `onClassSelect(classId)` | 班级 ID，或用 `null` 选择全部班级 |
| `onCommunitySelect(communityId)` | 如 `"71:1"`，或用 `null` 清除社区筛选 |
| `onStudentsSelect(ids)` | `nodes[].id` 的字符串数组，空数组表示选中零人 |

`view.dataset` 提供全量 `nodes`、`edges`、`classes`。`view.nodes` 和 `view.edges` 对应当前 `classId`、`communityId` 的范围，`view.classes` 为全量班级。`view.metric` 和 `view.comparisonMetric` 使用 `indegree`、`betweenness` 或 `eigenvector`。`view.selectedIds` 是当前选中 ID 的 `Set`，`view.selectionSource` 记录选择来源，清除选择后为 `null`。`view.threshold` 为偏差档数，`view.reversal` 提供配对有效人数 `eligibleCount`、反转人数 `count` 和反转学生的 ID 集合 `ids`。组件读取这些数据，通过回调更新共享状态。
