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
    └── data/
        └── centrality.json         # 前端读取的 11 个班级的处理结果
```

数据从 `data/raw/` 读入，经 `scripts/prepare_data.py` 处理后生成 `web/data/centrality.json`。数据引用、字段定义和生成命令见 [数据说明](data/README.md)。
