# 数据来源与处理

## 数据版本

本项目使用 Kovářík、Ozaita、Sánchez 和 Brañas-Garza 为论文 *Perception of own centrality in social networks* 发布的匿名数据。复现时使用 **Zenodo v3（记录 `17818469`）**，该记录的 DOI 为 `10.5281/zenodo.17818469`。下表四个文件原样收录于 `data/raw/`，如需重新获取可从 Zenodo 下载。 [Zenodo 数据记录](https://zenodo.org/records/17818469) · [DOI](https://doi.org/10.5281/zenodo.17818469) · [论文全文](https://pmc.ncbi.nlm.nih.gov/articles/PMC12663979/)

原始数据及字段说明按 Zenodo 记录标注的 **CC BY 4.0** 共享，作者与来源见上文。`data/raw/` 中的文件未经修改，校验值见下表。 [CC BY 4.0 许可证](https://creativecommons.org/licenses/by/4.0/)


| 原始文件                    | 读入字段或用途                                                                                                                                                                     | Zenodo 公布的 MD5                  |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| `graph_nodes.csv`           | `V.graph_to_share.` 是关系图的匿名节点 ID。用于核对原始关系节点与属性表。                                                                                                          | `2cdbe4ea880592ddad17814192a4d51a` |
| `graph_edges.csv`           | `from` 和 `to` 是有向关系的起点和终点，分别输出为 `edges[].source` 和 `edges[].target`。                                                                                           | `87bc59364c069984603f456e046b6717` |
| `node_level_data.csv`       | `id` 和 `class_all` 提供学生 ID 与班级，`centralidad` 是自评，`decile_betw_class` 和 `decile_eigen_class` 是作者已计算的班内实际十分位，`indegree` 与 `outdegree` 用于核对边归属。 | `033a029a1eda912181aa831d3b79d552` |
| `Instructions_for_Data.pdf` | 字段说明，用于核对 ID、班级、自评和中心性指标的含义。                                                                                                                              | `b43583b9be7cd4d97e08c5338801da40` |

## 数据匹配与质量核对

`node_level_data.csv` 有 26 个原始 `id` 在不同班级各出现一次。脚本用 `(class_all, id)` 唯一定位每条学生记录。重号节点的网页 ID 写成 `班级:原始ID`，例如 `11:500`，并用 `rawId` 保留原值。原始 ID 已全局唯一的学生直接沿用该 ID。

重号会让同一个原始图 ID 混合不同班级学生的连线。脚本逐条检查边的两个端点，保留同班且和原表入度、出度方向相符的唯一匹配。再逐人复核重建后的入度和出度，与属性表中的所有有效值一致。共还原 **1,737 条有向关系**。若某条边无法唯一匹配，脚本报错并保留上一份导出结果。

节点表中有 26 个 ID 既无属性记录，也没有出现在任何关系端点中。分析以有班级属性的记录为单位，导出时跳过这些空节点。另有一个 ID `604` 同时出现在属性表和边表中，脚本根据这两份来源保留该节点。原始文件保留发布时的内容。

## 指标与社区

1. **自评十分位。** 对有效的 `centralidad` 用 `11 - centralidad // 10` 换算为 1–10 档，数值越大表示越中心。换算方向与发布数据的 `accuracy_betw_class` 和 `accuracy_eigen_class` 核对一致。
2. **实际十分位。** 介数和特征向量中心性采用作者发布的班内十分位。入度由恢复出的班内有向关系计算，即每人收到的关系条数。在同一班内按入度从低到高排序，同值取平均秩 `r`，用 `1 + floor(10 × (r - 0.5) / n)` 转成十分位，其中 `n` 是该班节点数。
3. **偏差。** `gaps[指标] = perceivedDecile - actualDeciles[指标]`。正数表示高估，负数表示低估，零表示一致。自评或该项实际值缺失时，偏差为 `null`。没有自评的学生仍参与关系网及入度计算。
4. **班内社区。** 将每个班的关系网转为无向简单图做 Louvain 社区检测，种子固定为 `42`。关系图输出保留原边方向。`communityId` 形如 `71:1`，编号在班级内使用。`crossCommunityNeighborRatio` 是不同社区的邻居数除以该学生的全部邻居数，无邻居时为 `null`。 [NetworkX Louvain 文档](https://networkx.org/documentation/stable/reference/algorithms/generated/networkx.algorithms.community.louvain.louvain_communities.html)

## 前端数据与回查


| JSON 字段                                                        | 用途与来源                                                                                                           |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| `nodes[].id`、`rawId`、`classId`                                 | `id` 是前端联动键。用 `(classId, rawId)` 在 `node_level_data.csv` 的 `(class_all, id)` 中回查学生原始记录。          |
| `nodes[].perceivedDecile`、`actualDeciles`、`gaps`               | 自评十分位和三组实际值、偏差，指标名统一为 `indegree`、`betweenness`、`eigenvector`。                                |
| `nodes[].indegree`、`communityId`、`crossCommunityNeighborRatio` | 原始量纲的入度、班内社区和跨社区邻居比例。                                                                           |
| `edges[].source`、`target`                                       | 都引用 `nodes[].id`。找到相应节点的 `rawId` 后，按 `(source, target)` 的方向查 `graph_edges.csv` 中的 `(from, to)`。 |
| `classes[]`                                                      | 每班的 `classId`、`nodeCount`、`edgeCount`、`selfRatingCount`、`communityCount`，可供筛选器和摘要使用。              |

全量应导出 **11 个班、604 个节点、1,737 条班内有向关系、474 名有自评的学生**。介数与特征向量中心性的配对复核结果仍是 **110/474 人**偏差方向反转。两边偏差绝对值均至少两档时，反转人数为 **49/474**。

## 生成网页数据

使用 Python 3.11 或更新版本。在仓库根目录运行：

```powershell
python -m pip install -r requirements.txt
python scripts/prepare_data.py
```

默认输出全量 `web/data/centrality.json`。需要独立的班级 71 原型时，可在仓库根目录另存一份样例：

```powershell
python scripts/prepare_data.py --class-id 71 --output web/data/centrality-class-71.json
```

班级 71 仍有 **38 个节点、94 条关系、29 名有自评的学生**，其原型的学生 ID、连线、自评和原有两种中心性指标均可继续使用。
