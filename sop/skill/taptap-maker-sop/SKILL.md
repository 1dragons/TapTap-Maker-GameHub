---
name: taptap-maker-sop
description: 为使用 TapTap Maker（UrhoX + Lua）从零制作 3D 立体与 2D 平面小游戏接入 SOP v3.0 精简版，按 6 阶段双轨推进白模/2D 色块原型、3D+2D UI 视觉范式与 8 款商用字体、UrhoX 避坑与老档迁移、OPT 广告与口碑防线。发布前全量 QA 交由 taptap-maker-qa，线上数据诊断交由 game-diagnosis，版本文案头图交由 mini-game-version-ops；普通 H5 项目不自动采用。
---

# TapTap Maker 小游戏开发 SOP v3.0（3D / 2D 双轨精简版）

先确认中央 SOP 根目录（`{{SOP_ROOT}}`，可由用户、项目 `.sop/project.json` 或 GameHub 配置指定）及 `README.md` 存在；不存在时报告具体路径，不假称已遵循 SOP。

## 1. 入口与从零启动 / 项目接入

1. 先读 SOP `README.md`、`docs/流程/项目接入.md`，再读目标项目 `AGENTS.md`、`.sop/board.json`（若创作者已在 GameHub「从零做游戏」选定了 **3D / 2D 平面维度、视角/玩法类型、UI 范式、字体色板与核心循环**，优先严格遵循）、`.sop/进度.md`、`.sop/设计决定.md` 与实际源码。严禁将 SOP 资料库当作游戏初始化。
2. 新接入使用 `scripts/connect_project.py --project <明确绝对路径> --mode new|existing` 或 GameHub「从零新建游戏 / 一键接入」，绝不覆盖已有规则、进度与正式存档。
3. 已有老项目接入不静默推翻老架构；日常小改动只读对应 1 篇规范，不机械重跑全部 6 阶段。

## 2. 按路线与任务只读必要那 1 篇

- **流程与立项原型**：`docs/流程/总流程.md`（6 阶段 + 3 道门禁）、`docs/规范/玩法与变现.md`。
- **3D 立体路线（第一人称优先，兼顾第三人称/俯视 3D）**：`docs/规范/3D场景与美术.md`（平面动线图 → 白模防卡死 → 精模/阴影防跳变/60FPS → 图生 3D 三视图 → 官方 `generate_resource_meta`）、`docs/规范/3D界面与交互.md`、参考 `samples/garage3d/`。
- **2D 平面路线（经营/合成/卡牌/像素动作）**：`docs/规范/2D平面与美术交互.md`（NanoVG vs YogaUI 选型 → 虚拟逻辑坐标系与 4:3/16:9/20:9 安全区 → 2D 锚点主画 → 九宫格切图与对象池）、参考 `samples/teahouse2d/`。
- **字体与声音/震动**：`docs/规范/字体与声音.md`（8 款 OFL-1.1 字体选配、HUD 排版、物理音效/震动、激励广告返回音频上下文重建）。
- **UrhoX 工程防线、老档与风控**：`docs/规范/UrhoX工程防线.md`（`dt` 钳制、3D/2D 输入隔离防穿、路径大小写一致、LSP 0 警告、显式 `saveVersion` 渐进迁移、多槽位+撤销备份、排行榜防刷与调试开关清零）+ `maker://status` 当前指引。
- **广告、QA、发版与迭代**：`docs/规范/玩法与变现.md`（OPT 实战入口 + 严禁连续逼看 1★ 差评红线 + `maker://ads-integration-guide`）、`docs/规范/QA发布与双驱迭代.md`。

## 3. 四技能与 GameHub 分工移交

- **准备构建上传前体检** → **`taptap-maker-qa`**（静态审计 + Lua 校验 + 8 维审查与老档直升 + 自动修复 + 项目外 HTML 看板）。
- **商店版本文案与 16:9 / 2.5:1 头图** → **`mini-game-version-ops`**。
- **上线后留存/漏斗/广告数据诊断** → **`game-diagnosis`**（GamePropel 只读诊断 + ≤3 优化点看板）。
- **从零新建游戏、多项目管理、构建打卡与玩家评价排查** → **GameHub**。

## 4. 绝对红线与纪律

- **AI 防乱改**：改前必读上下文与调用链；最小必要改动，严禁顺手改名稳定存档字段、乱改无关布局或靠清档/放宽风控掩盖真 Bug。
- **三道人工门禁**：玩法确认、样板确认、**构建上传单独明确授权**（发布候选确认 ≠ 上传授权；工具提示“需要构建”也不算授权）。严禁借用其他游戏绑定配置。
- **保护现场与 6 级证据**：不执行 `git reset` / `git clean` 或覆写正式存档；L1~L6 证据分项如实记录；QA/诊断报告严禁放进游戏打包目录。
