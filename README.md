# perceived-centrality-vis

perceived-centrality-vis/
├── README.md                  # 项目介绍、数据下载、处理和启动步骤
├── .gitignore                 # 忽略原始数据、生成文件和本地缓存
├── requirements.txt           # Python 依赖，例如 pandas、NetworkX
│
├── data/
│   ├── README.md              # Zenodo 来源、文件清单和字段说明
│   └── raw/                   # 下载的三个 CSV 和字段说明 PDF，本地存放
│
├── scripts/
│   └── prepare_data.py         # 清洗、计算偏差、划分社区，生成网页数据
│
└── web/
    ├── index.html              # 三张主图所在的页面
    ├── style.css               # 页面样式
    ├── data/
    │   └── centrality.json     # Python 脚本生成，网页直接读取
    └── js/
        ├── main.js             # 读取数据，管理班级、指标和选中学生
        ├── scatter.js          # 自评与实际中心性散点图
        ├── network.js          # 班级关系图
        └── comparison.js       # 班级／社区偏差对比，切换显示转移矩阵
