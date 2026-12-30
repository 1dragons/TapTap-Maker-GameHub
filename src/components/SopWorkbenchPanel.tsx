import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  Bot,
  Box,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Compass,
  Copy,
  FileBarChart2,
  FolderOpen,
  FolderPlus,
  Gamepad2,
  GitBranch,
  Layers,
  Lightbulb,
  Loader2,
  Maximize2,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { fmtRadarHeat } from '../radarAnalytics';
import {
  ProjectCardData,
  SopDraftSummary,
  SopGameDimension,
  SopGamePerspective,
  SopLibraryData,
  SopProjectBoard,
} from '../types';
import { formatShortDate, mediaUrl, sopAssetUrl } from '../utils';

interface SopWorkbenchPanelProps {
  projects: ProjectCardData[];
  library: SopLibraryData | null;
  theme: 'light' | 'dark';
  initialProjectId?: string | null;
  initialDraftId?: string | null;
  initialStep?: number | null;
  navigationNonce?: number;
  onOpenRadar: () => void;
  onSelectProjectDetail: (id: string) => void;
  onRefreshProjects: () => Promise<void>;
  onOpenDoc: (relId: string) => void;
  onSwitchTab: (tab: 'home' | 'manual' | 'library' | 'samples' | 'start') => void;
  onOpenLightbox: (img: { src: string; title: string; subtitle?: string }) => void;
  onToast: (text: string, kind?: 'ok' | 'err') => void;
}

interface StepCheckItem {
  id: string;
  label: string;
}

interface StepSpec {
  step: number;
  short: string;
  title: string;
  subtitle: string;
  why: string;
  output: string;
  pitfalls: string[];
  gateKey?: 'gameplay' | 'verticalSlice' | 'releaseCandidate';
  docRel: string;
  checks: StepCheckItem[];
}

function getStepSpecs(dimension: SopGameDimension): StepSpec[] {
  const is2d = dimension === '2d';
  const step1Common: StepSpec = {
    step: 1,
    short: '找题材定方向',
    title: '找题材与差异化立项构思',
    subtitle: '先看 TapTap 热度榜与聚光灯创意，找一个玩家本身爱看、体量可控、且有 1 个鲜明微创新的切入点。',
    why: '90% 的独立游戏不是输在代码，而是选了一个“没人想点开”或“大厂卷死”的重度题材。借势热榜再做微创新，冷启动成功率最高。',
    output: '暂定游戏名 + 1~3 款热榜对标参考 + 1 句差异化微创新卖点 + 2D/3D 与横竖屏路线。',
    pitfalls: [
      '别一上来就立项开放世界/重度 MMO，个人首版请锁定 2~4 周能做出完整 1 局的轻量题材。',
      '不要原样照搬热榜头部游戏，至少换 1 个强记忆点题材外衣或加 1 个爽快核心机制。',
    ],
    docRel: 'docs/流程/总流程.md',
    checks: [
      { id: 's0_market', label: '已查看 TapTap 游戏风向标，挑出 1~3 款对标游戏或明确赛道趋势' },
      { id: 's0_twist', label: '说得清“3 秒吸引玩家点进来”的差异化微创新卖点' },
      { id: 's0_scope_fit', label: '确认体量适合个人/小团队在 2~4 周跑出可玩首版，不盲目贪大' },
    ],
  };

  if (is2d) {
    return [
      step1Common,
      {
        step: 2,
        short: '循环与 2D 原型',
        title: '核心循环与 2D 色块原型',
        subtitle: '用 1 句话定清核心循环，选好 2D 品类与逻辑安全区，先用纯色块原型跑通点击、拖拽或合成手感。',
        why: '先用零成本的色块把玩法跑顺，避免画了半个月精绘才发现玩起来无聊要返工。',
        output: '可玩的纯色块 2D 原型 + 1 句话核心循环 + 首版砍范围（不做清单）。',
        pitfalls: [
          '千万别在原型阶段纠结图标好不好看，纯色矩形能玩爽才是真好玩。',
          '手机触控按钮热区不能小于 48dp，否则真机上手指点不中极易劝退。',
        ],
        docRel: 'docs/规范/2D平面与美术交互.md',
        checks: [
          { id: 's1_loop', label: '写清 1 句话核心循环与本版本明确不做的边界' },
          { id: 's1_2d_safe', label: '确定逻辑坐标系（1280×720 / 720×1280），核心玩法区锁在 4:3 安全框' },
          { id: 's1_2d_proto', label: '用纯色块 / 占位图跑通 1 轮完整点击、拖拽、合成或回合循环' },
          { id: 's1_2d_feel', label: '触控热区 ≥48dp，交互节奏顺手，不靠堆精绘就有清晰反馈' },
        ],
      },
      {
        step: 3,
        short: '玩法确认',
        title: '玩法方向确认（门禁①）',
        subtitle: '色块原型不好玩绝不提前精绘；由你亲自试玩拍板后再进入 2D 美术与 UI 定调。',
        why: '这是最省时间的一道闸门：如果自己都玩不下去 2 分钟，立刻微调规则远比后面推倒重来便宜 10 倍。',
        output: '试玩观察笔记 + 明确拍板「通过玩法门禁」。',
        pitfalls: [
          '不要靠“等我画好看点就好玩了”来安慰自己，手感拖沓必须在色块阶段解决。',
          '首分钟不要塞满弹窗新手教程，尽量让玩家点 2 下就明白怎么玩。',
        ],
        gateKey: 'gameplay',
        docRel: 'docs/规范/玩法与变现.md',
        checks: [
          { id: 's2_fun', label: '不靠堆数值，核心 2D 操作本身就有明确爽点与正反馈' },
          { id: 's2_firstmin', label: '首分钟无需长篇文字教程即可上手完成第一轮核心操作' },
          { id: 's2_scope', label: '已收敛版本范围并记下关键取舍，确认值得投入正式美术' },
        ],
      },
      {
        step: 4,
        short: '2D 视觉与样板',
        title: '2D 视觉范式、字体与首局样板',
        subtitle: '挑选 1 套 2D UI 范式、免费商用字体与九宫格色板，做出 1 段含真实画风与音效的完整首局。',
        why: '先定 1 张主画面风格锚点和全局色板字体 Token，后续所有弹窗、按钮和 AI 生成图才不会画风割裂。',
        output: '冻结的 ui_theme_2d.lua + 1 张风格锚点图 + 1 段真实画风与音效的首局样板。',
        pitfalls: [
          '切忌使用系统未授权商用字体，直接选下方内置的 8 款开源免费商用字体。',
          '右上角一定要给 TapTap 小游戏平台胶囊留白，防止金币栏或设置按钮被遮挡。',
        ],
        docRel: 'docs/规范/2D平面与美术交互.md',
        checks: [
          { id: 's3_anchor', label: '产出 1 张 2D 风格锚点主画面（锁定笔触粗细、光源与色板）' },
          { id: 's3_token', label: '选定 2D 范式与字体，冻结 ui_theme_2d.lua 与九宫格底板' },
          { id: 's3_slice', label: '完成 1 段完整首局样板（真实 UI + 核心 2D 精灵 + 反馈音效与震动）' },
          { id: 's3_safezone', label: '验证 4:3 / 16:9 / 20:9 背景铺满无黑边、右上角平台胶囊零遮挡' },
        ],
      },
      {
        step: 5,
        short: '样板冻结',
        title: '样板确认并冻结规范（门禁②）',
        subtitle: '验收 2D 画风、字体可读性、60FPS 与操作反馈；冻结后常规弹窗一律复用九宫格与组件。',
        why: '把画风和组件库彻底定死后，后面开发新系统就能直接按规范拼装，提速 3 倍且界面像成熟商业游戏。',
        output: '多比例安全区验收通过 + 冻结的视觉与音效规范。',
        pitfalls: [
          '不要每做一个新弹窗就换一套新配色或新圆角，所有 B 类常规弹窗一律复用 Token。',
          '背景与前景精灵要拉开明暗对比，确保小屏手机上一眼看清可操作物体。',
        ],
        gateKey: 'verticalSlice',
        docRel: 'docs/规范/字体与声音.md',
        checks: [
          { id: 's4_visual', label: '本地预览画风统一，前景精灵与背景层次分明，按钮字清晰' },
          { id: 's4_perf', label: '目标设备稳跑 60FPS，商店/图鉴/结算等常规弹窗按 Token 直出' },
          { id: 's4_audio', label: '点击、合成/命中音效、轻震动与 BGM 层次协调不吵耳' },
        ],
      },
      {
        step: 6,
        short: '闭环与 2D 防线',
        title: '分批闭环开发与 2D 工程防线',
        subtitle: '按体验闭环小步交付，前置落实 2D 渲染、输入防穿透、老档迁移与 OPT 广告 8 条硬防线。',
        why: 'TapTap 上大量差评并非玩法不好，而是切后台瞬移、看广告静音/没发奖、更新后玩家丢档。把防线前置能省掉 80% 线上救火。',
        output: '完整可通关的主内容 + 8 条工程防线全勾清 + 干净的 Git 演进记录。',
        pitfalls: [
          '激励广告回调必须严格判断 result.success == true 才发奖，且返回后立刻重建音频上下文。',
          '改存档结构一定要升 saveVersion 并写渐进迁移函数，绝不能让老玩家更新后清零。',
        ],
        docRel: 'docs/规范/UrhoX工程防线.md',
        checks: [
          { id: 's5_dt', label: '主循环、补间动画与倒计时强制 dt 上限钳制（math.min(dt, 0.05)）' },
          { id: 's5_2d_cover', label: '背景 Cover 外扩铺满不露黑边，核心棋盘/舞台严格居中安全区' },
          { id: 's5_2d_input', label: '弹窗弹出立刻阻断底层画布点击，拖拽中途失焦/看广告自动复位' },
          { id: 's5_2d_pool', label: '飘字、特效粒子与高频棋子走对象池复用，避免帧内频繁创建销毁' },
          { id: 's5_save', label: '显式 saveVersion 渐进迁移 + 撤销备份 + 老档流水瘦身' },
          { id: 's5_ad_audio', label: '激励广告返回重建音频上下文 + 仅 result.success == true 单次发奖' },
          { id: 's5_ad_redline', label: '无连续逼看广告红线，不看广告也能顺畅玩通核心内容' },
          { id: 's5_clean', label: '全仓路径大小写一致 + 官方 .meta 入库 + 生产 LSP 0 警告' },
        ],
      },
      {
        step: 7,
        short: 'QA 发版与复盘',
        title: '全量 QA、授权发版与上线复盘（门禁③）',
        subtitle: '跑通全量 QA 自动修清、备齐运营文案与双头图、确认版本号三对齐后授权上传，上线后看评价雷达持续迭代。',
        why: '上架不是终点，发版前跑一遍 QA 体检能兜底低级失误，上线后结合 TapTap 玩家评价雷达做 1~3 个精准更新最涨口碑。',
        output: 'QA 0 阻断 HTML 报告 + 限长运营文案与双头图 + 已构建上传的版本 + 上线口碑监控。',
        pitfalls: [
          '千万记得关闭测试作弊开关（无限金币/跳过关卡），并确保 QA HTML 报告放在项目目录外，不打进包体。',
          '上传前检查脚本版本、Maker 配置版本与 Git 提交版本三处完全一致。',
        ],
        gateKey: 'releaseCandidate',
        docRel: 'docs/规范/QA发布与双驱迭代.md',
        checks: [
          { id: 's6_qa', label: '完成 $taptap-maker-qa：阻断项清零、调试开关全关、老档直升明确' },
          { id: 's6_ops', label: '用 $mini-game-version-ops 备齐限长运营文案与 16:9 / 2.5:1 头图' },
          { id: 's6_ver', label: 'Lua 常量 / Maker 配置 / Git 提交三处版本号一致' },
          { id: 's6_iter', label: '上线后结合 $game-diagnosis 与玩家评价雷达聚焦 1~3 项迭代' },
        ],
      },
    ];
  }

  return [
    step1Common,
    {
      step: 2,
      short: '循环与 3D 白模',
      title: '核心循环与 3D 白模原型',
      subtitle: '写清 1 句话核心循环，先定眼高与室内动线，用白模跑通走位、镜头与交互触发。',
      why: '3D 游戏最容易踩空间比例失调和晕 3D 的坑，用纯白模方块 1 天内把尺度和交互跑顺再做精模最稳妥。',
      output: '平面动线图 + 可走动交互的 3D 白模原型 + 一句话核心循环与不做清单。',
      pitfalls: [
        '室内过道千万不要窄于 2.2m、门框不要小于 1.4m，否则摇杆一碰就卡墙非常难受。',
        '不要在白模期就花大精力去生成/精修 3D 模型，先把操作手感和核心反馈跑通。',
      ],
      docRel: 'docs/规范/3D场景与美术.md',
      checks: [
        { id: 's1_loop', label: '写清 1 句话核心循环与本版本明确不做的边界' },
        { id: 's1_floorplan', label: '画完平面动线图：眼高 1.6m / 台面 0.9m / 门框 ≥1.4m / 过道 ≥2.2m' },
        { id: 's1_greybox', label: '白模跑通左手走位 + 右半屏转视角 + 中心射线或核心交互' },
        { id: 's1_feel', label: '走动不卡墙、无晕 3D 晃动、中心射线不隔墙误触' },
      ],
    },
    {
      step: 3,
      short: '玩法确认',
      title: '玩法方向确认（门禁①）',
      subtitle: '白模手感没跑顺前不堆精模；由你亲自试玩拍板后再进入视觉定调。',
      why: '确保核心 3D 动作本身就有爽快正反馈，确认方向值不值得投入正式美术与 3D 资产。',
      output: '白模试玩记录 + 明确拍板「通过玩法门禁」。',
      pitfalls: [
        '如果视角旋转太飘或交互射线不好对准，必须立刻在这一步调顺灵敏度和拾取范围。',
        '首分钟不要让玩家在空荡荡的场景里不知道往哪走，加清晰视觉引导或高亮目标。',
      ],
      gateKey: 'gameplay',
      docRel: 'docs/规范/玩法与变现.md',
      checks: [
        { id: 's2_fun', label: '不靠堆数值，核心 3D 操作本身就有明确反馈和爽感' },
        { id: 's2_firstmin', label: '首分钟无需长篇文字教程即可完成第一轮行动' },
        { id: 's2_scope', label: '已收敛范围并记下关键取舍，确认方向值得投入正式美术' },
      ],
    },
    {
      step: 4,
      short: '3D 视觉与样板',
      title: '3D 视觉基线、字体与首局样板',
      subtitle: '挑选 1 套 3D UI 视觉范式、免费商用字体与色板，做出 1 段完整首局样板。',
      why: '3D 画面背景复杂，必须在早期就定好深浅 HUD 叠字对比度、光影色调与全局 Token，防止后期 UI 糊成一团。',
      output: '冻结的 ui_theme.lua + 1 张 3D 风格锚点主场景图 + 1 段真实画风首局样板。',
      pitfalls: [
        '3D 场景叠字一定要加半透底板或文字描边阴影，避免抬头看天空时白色字完全消失。',
        '右上角给 TapTap 平台胶囊留出安全区，避免 HUD 图标叠在胶囊下方点不到。',
      ],
      docRel: 'docs/规范/3D界面与交互.md',
      checks: [
        { id: 's3_anchor', label: '产出 1 张 3D 风格锚点主场景图（锁定光向、色调与材质）' },
        { id: 's3_token', label: '选定 3D UI 范式与字体，冻结 ui_theme.lua 色板 Token' },
        { id: 's3_slice', label: '完成 1 段完整首局样板（真实 UI + 核心 3D 资产 + 物理音效与震动）' },
        { id: 's3_safezone', label: '验证 4:3 / 16:9 / 20:9 与右上角平台胶囊零遮挡、飘字分槽' },
      ],
    },
    {
      step: 5,
      short: '样板冻结',
      title: '样板确认并冻结规范（门禁②）',
      subtitle: '验收画面、3D 叠字清晰度、60FPS 与声音手感；冻结后常规弹窗直接复用组件。',
      why: '冻结主画面灯光、材质与 UI 规范后，再批量补充道具和系统就能保持高度一致的品质感。',
      output: '多比例与 60FPS 核验通过 + 冻结的 ui_theme.lua 视觉基线。',
      pitfalls: [
        '手持道具靠近墙面时容易穿模，提前调整第一人称相机近裁剪面或道具层级。',
        '注意手机中低端机帧率，控制动态光源数量与贴图分辨率。',
      ],
      gateKey: 'verticalSlice',
      docRel: 'docs/规范/字体与声音.md',
      checks: [
        { id: 's4_visual', label: '本地预览画风统一、暗亮场景叠字清晰、手持道具贴墙不穿模' },
        { id: 's4_perf', label: '手机目标稳跑 60FPS、光照无过曝死黑、B 类弹窗按 Token 直出' },
        { id: 's4_audio', label: '物理材质音效、轻震动与 BGM 层次协调不打架' },
      ],
    },
    {
      step: 6,
      short: '闭环与 3D 防线',
      title: '分批闭环开发与 UrhoX 防线',
      subtitle: '按体验闭环小步推进，同步落实 UrhoX 3D 避坑、老档与变现 8 条硬防线。',
      why: 'UrhoX 3D 小游戏最常见的致命问题集中在多指摇杆串触、切后台 dt 爆炸穿墙、看广告丢声音与老档损坏，前置防线一次搞定。',
      output: '完整可玩的全部闭环批次 + 8 条 UrhoX 工程防线逐项勾清。',
      pitfalls: [
        '左手移动摇杆与右手滑屏转视角必须按 touchId 严格隔离，弹弹窗瞬间清零摇杆输入。',
        '看激励广告后经常触发底层音频失声，回到游戏第一时间重建音频上下文。',
      ],
      docRel: 'docs/规范/UrhoX工程防线.md',
      checks: [
        { id: 's5_dt', label: '主循环与镜头/物理入口强制 dt 上限钳制（math.min(dt, 0.05)）' },
        { id: 's5_touch', label: '左摇杆与右滑屏按 touchId 严格隔离，弹弹窗立刻清零输入' },
        { id: 's5_ray', label: '中心射线判墙体遮挡与 P0>P2 优先级，Pitch 俯仰角钳制 ±75°' },
        { id: 's5_save', label: '显式 saveVersion 渐进迁移 + 多槽位撤销备份 + 老档瘦身' },
        { id: 's5_ad_audio', label: '激励广告返回重建音频上下文 + 仅 result.success == true 单次发奖' },
        { id: 's5_ad_redline', label: '无连续逼看广告红线，不看广告也能顺畅玩通核心内容' },
        { id: 's5_rank', label: '排行榜防刷校验 + UTF-8 安全昵称截断（无榜单可勾豁免）' },
        { id: 's5_clean', label: '全仓路径大小写一致 + 生产 LSP 0 警告 + .gitignore 防污染包体' },
      ],
    },
    {
      step: 7,
      short: 'QA 发版与复盘',
      title: '全量 QA、授权发版与上线复盘（门禁③）',
      subtitle: '运行全量 QA 自动修清、备齐运营文案与双头图、确认版本三对齐后授权上传，上线后结合评价雷达持续优化。',
      why: '发版前走完整 QA 与商店包装，上线后通过 GameHub 详情页监控热度与玩家差评痛点，把游戏越做越好。',
      output: 'QA 0 阻断 HTML 报告 + 限长运营文案与 16:9 / 2.5:1 头图 + 已上架版本。',
      pitfalls: [
        '打包前务必核对脚本版本号、Maker 配置与 Git 提交三对齐，并关闭调试后门。',
        '不要在未获明确授权时自动执行构建上传，先在本地完整跑通一遍真机/预览闭环。',
      ],
      gateKey: 'releaseCandidate',
      docRel: 'docs/规范/QA发布与双驱迭代.md',
      checks: [
        { id: 's6_qa', label: '完成 $taptap-maker-qa：阻断项清零、调试开关全关、老档直升明确' },
        { id: 's6_ops', label: '用 $mini-game-version-ops 备齐限长运营文案与 16:9 / 2.5:1 头图' },
        { id: 's6_ver', label: 'Lua 常量 / Maker 配置 / Git 提交三处版本号一致' },
        { id: 's6_iter', label: '上线后结合 $game-diagnosis 与玩家评价雷达聚焦 1~3 项迭代' },
      ],
    },
  ];
}

const PERSPECTIVES_3D: { id: SopGamePerspective; label: string }[] = [
  { id: 'fpv-3d', label: '第一人称 3D' },
  { id: 'tps-3d', label: '第三人称 3D' },
  { id: 'iso-3d', label: '俯视 / 斜 45°' },
];

const PERSPECTIVES_2D: { id: SopGamePerspective; label: string }[] = [
  { id: '2d-cozy', label: '2D 模拟经营' },
  { id: '2d-casual', label: '2D 合成消除' },
  { id: '2d-card', label: '2D 策略卡牌' },
  { id: '2d-action', label: '2D 动作探索' },
];

const RENDER_MODES_2D: { id: 'hybrid' | 'yoga' | 'nanovg'; label: string }[] = [
  { id: 'hybrid', label: '画布 + Yoga UI（推荐）' },
  { id: 'yoga', label: '纯 Yoga UI' },
  { id: 'nanovg', label: '纯 NanoVG 手绘' },
];

const ALL_PERSPECTIVE_LABELS: Record<string, string> = {
  'fpv-3d': '第一人称 3D',
  'tps-3d': '第三人称 3D',
  'iso-3d': '俯视 / 斜 45° 3D',
  '2d-cozy': '2D 平面 · 模拟经营',
  '2d-casual': '2D 平面 · 合成消除',
  '2d-card': '2D 平面 · 策略卡牌',
  '2d-action': '2D 平面 · 动作探索',
  '2d': '2D 平面',
};

function makeBlankBoard(dimension: SopGameDimension = '3d'): SopProjectBoard {
  const is2d = dimension === '2d';
  return {
    version: '3.0.0',
    boardSchemaVersion: 2,
    updatedAt: '',
    currentStep: 1,
    dimension,
    perspective: is2d ? '2d-cozy' : 'fpv-3d',
    renderMode2d: 'hybrid',
    orientation: 'landscape',
    gameName: '',
    genre: '',
    coreLoop: '',
    outOfScope: '',
    playtestNotes: '',
    paradigmId: is2d ? 'paradigm-2d-cozy' : 'paradigm-tycoon',
    fontPrimary: 'chill-round',
    fontAccent: is2d ? 'barlow-condensed-eb' : 'chakra-petch-bold',
    customColors: is2d
      ? {
          surface: '#FFFDF7',
          card: '#FEF3C7',
          primary: '#F97316',
          accent: '#10B981',
        }
      : {
          surface: '#0B1220',
          card: '#131E32',
          primary: '#F97316',
          accent: '#38BDF8',
        },
    checklist: {},
    gates: {
      gameplay: { approved: false },
      verticalSlice: { approved: false },
      releaseCandidate: { approved: false },
    },
    batches: is2d
      ? [
          { id: 'b-core', title: '2D 核心玩法交互闭环（点击/拖拽/合成）+ 反馈音效', done: false },
          { id: 'b-save', title: '显式 saveVersion 存档与多比例安全区适配', done: false },
          { id: 'b-opt', title: 'OPT 激励广告救场入口 + 返回音频上下文恢复', done: false },
        ]
      : [
          { id: 'b-core', title: '第一人称核心交互闭环 + 物理音效与震动反馈', done: false },
          { id: 'b-save', title: '显式 saveVersion 多槽位存档与撤销备份', done: false },
          { id: 'b-opt', title: 'OPT 激励广告救场入口 + 返回音频上下文恢复', done: false },
        ],
    stepNotes: {},
  };
}

type TargetRef =
  | { kind: 'draft'; id: string }
  | { kind: 'project'; id: string };

export const SopWorkbenchPanel: React.FC<SopWorkbenchPanelProps> = ({
  projects,
  library,
  initialProjectId,
  initialDraftId,
  initialStep,
  navigationNonce,
  onOpenRadar,
  onSelectProjectDetail,
  onRefreshProjects,
  onOpenDoc,
  onSwitchTab,
  onOpenLightbox,
  onToast,
}) => {
  const activeProjects = useMemo(() => projects.filter((p) => !p.archived), [projects]);

  const [drafts, setDrafts] = useState<SopDraftSummary[]>([]);
  const [draftsLoaded, setDraftsLoaded] = useState(false);
  const [showCoachCard, setShowCoachCard] = useState(true);

  // Target: either a "from-scratch" draft or a local project
  const [target, setTarget] = useState<TargetRef>(() => {
    if (initialDraftId) return { kind: 'draft', id: initialDraftId };
    if (initialProjectId) return { kind: 'project', id: initialProjectId };
    return { kind: 'draft', id: `new-${Date.now().toString(36)}` };
  });

  const [board, setBoard] = useState<SopProjectBoard>(() => makeBlankBoard('3d'));
  const [loadingBoard, setLoadingBoard] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'err'>('idle');
  const [syncingDocs, setSyncingDocs] = useState(false);
  const [connectingMode, setConnectingMode] = useState<'new' | 'existing' | null>(null);
  const [newBatchText, setNewBatchText] = useState('');
  const [showPromptPreview, setShowPromptPreview] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Create real local project drawer state (from draft)
  const [showCreateDrawer, setShowCreateDrawer] = useState(false);
  const [createFolderName, setCreateFolderName] = useState('');
  const [createParentDir, setCreateParentDir] = useState('');
  const [creatingProject, setCreatingProject] = useState(false);

  const saveTimerRef = useRef<number | null>(null);
  const loadedTargetKeyRef = useRef<string>('');
  const pendingStepOverrideRef = useRef<number | null>(initialStep || null);

  const refreshDrafts = async () => {
    const list = await window.gameHub.listSopDrafts();
    setDrafts(list);
    return list;
  };

  // Load saved drafts on mount; if no explicit project/draft requested, prefer latest draft
  useEffect(() => {
    let cancelled = false;
    refreshDrafts().then((list) => {
      if (cancelled) return;
      setDraftsLoaded(true);
      if (initialDraftId) {
        setTarget({ kind: 'draft', id: initialDraftId });
      } else if (!initialProjectId && list.length > 0) {
        setTarget({ kind: 'draft', id: list[0].id });
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Sync default workspace root for "Create Project" drawer
  useEffect(() => {
    if (!createParentDir && library?.defaultWorkspaceRoot) {
      setCreateParentDir(library.defaultWorkspaceRoot);
    }
  }, [library?.defaultWorkspaceRoot, createParentDir]);

  // React to explicit navigation from CreationHome / Radar / ProjectDetail (consumed once per nonce)
  useEffect(() => {
    if (!navigationNonce) return;
    if (initialStep && initialStep >= 1 && initialStep <= 7) {
      pendingStepOverrideRef.current = initialStep;
    } else {
      pendingStepOverrideRef.current = null;
    }
    if (initialDraftId) {
      refreshDrafts().then(() => {
        setTarget({ kind: 'draft', id: initialDraftId });
      });
      return;
    }
    if (initialProjectId && activeProjects.some((p) => p.id === initialProjectId)) {
      setTarget({ kind: 'project', id: initialProjectId });
    }
  }, [navigationNonce, initialProjectId, initialDraftId, initialStep, activeProjects]);

  const currentProject = useMemo(
    () =>
      target.kind === 'project'
        ? activeProjects.find((p) => p.id === target.id) || null
        : null,
    [target, activeProjects]
  );

  const targetKey = `${target.kind}:${target.id}`;

  // Load board whenever target changes
  useEffect(() => {
    let cancelled = false;
    loadedTargetKeyRef.current = '';
    setSaveState('idle');

    const applyLoaded = (loaded: SopProjectBoard) => {
      const override = pendingStepOverrideRef.current;
      pendingStepOverrideRef.current = null;
      const nextStep =
        override && override >= 1 && override <= 7
          ? override
          : Math.max(1, Math.min(7, loaded.currentStep || 1));
      setBoard({ ...loaded, currentStep: nextStep });
    };

    if (target.kind === 'project') {
      if (!currentProject) return;
      setLoadingBoard(true);
      window.gameHub
        .getSopProjectBoard(currentProject.path)
        .then((loaded) => {
          if (cancelled) return;
          loadedTargetKeyRef.current = targetKey;
          applyLoaded(loaded);
        })
        .finally(() => {
          if (!cancelled) setLoadingBoard(false);
        });
    } else {
      const existingDraft = drafts.find((d) => d.id === target.id);
      if (existingDraft) {
        setLoadingBoard(true);
        window.gameHub
          .getSopDraft(target.id)
          .then((loaded) => {
            if (cancelled) return;
            loadedTargetKeyRef.current = targetKey;
            applyLoaded(loaded);
          })
          .finally(() => {
            if (!cancelled) setLoadingBoard(false);
          });
      } else {
        loadedTargetKeyRef.current = targetKey;
        if (pendingStepOverrideRef.current) {
          const override = pendingStepOverrideRef.current;
          pendingStepOverrideRef.current = null;
          setBoard((prev) => ({ ...prev, currentStep: override }));
        }
        setLoadingBoard(false);
      }
    }

    return () => {
      cancelled = true;
    };
  }, [targetKey, currentProject?.path, draftsLoaded]);

  const schedulePersist = (nextBoard: SopProjectBoard) => {
    if (loadedTargetKeyRef.current !== targetKey) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    setSaveState('saving');

    if (target.kind === 'project' && currentProject) {
      const targetPath = currentProject.path;
      saveTimerRef.current = window.setTimeout(async () => {
        const res = await window.gameHub.saveSopProjectBoard(targetPath, nextBoard, false);
        setSaveState(res.ok ? 'saved' : 'err');
      }, 360);
    } else if (target.kind === 'draft') {
      const draftId = target.id;
      saveTimerRef.current = window.setTimeout(async () => {
        const res = await window.gameHub.saveSopDraft(draftId, nextBoard);
        setSaveState(res.ok ? 'saved' : 'err');
        if (res.ok) refreshDrafts();
      }, 360);
    }
  };

  const updateBoard = (updater: (prev: SopProjectBoard) => SopProjectBoard) => {
    setBoard((prev) => {
      const next = updater(prev);
      schedulePersist(next);
      return next;
    });
  };

  const allParadigms = useMemo(
    () => (library?.resources || []).filter((r) => r.kind === 'paradigm'),
    [library]
  );
  const dimensionParadigms = useMemo(() => {
    const exact = allParadigms.filter(
      (p) => (p.dimension || '3d') === board.dimension && (p.orientation || 'landscape') === board.orientation
    );
    if (exact.length > 0) return exact;
    const byDim = allParadigms.filter((p) => (p.dimension || '3d') === board.dimension);
    return byDim.length > 0 ? byDim : allParadigms;
  }, [allParadigms, board.dimension, board.orientation]);

  const fonts = useMemo(
    () => (library?.resources || []).filter((r) => r.kind === 'font'),
    [library]
  );
  const cjkFonts = useMemo(() => fonts.filter((f) => f.script !== 'latin-num'), [fonts]);

  const handleSwitchDimension = (dim: SopGameDimension) => {
    if (board.dimension === dim) return;
    const is2dNext = dim === '2d';
    const firstP =
      allParadigms.find(
        (p) => (p.dimension || '3d') === dim && (p.orientation || 'landscape') === board.orientation
      ) || allParadigms.find((p) => (p.dimension || '3d') === dim);
    const tokens = firstP?.tokens || {};
    updateBoard((prev) => ({
      ...prev,
      dimension: dim,
      perspective: is2dNext ? '2d-cozy' : 'fpv-3d',
      paradigmId: firstP?.id || (is2dNext ? 'paradigm-2d-cozy' : 'paradigm-tycoon'),
      fontAccent: is2dNext ? 'barlow-condensed-eb' : 'chakra-petch-bold',
      customColors: {
        surface: tokens.surface || (is2dNext ? '#FFFDF7' : '#0B1220'),
        card: tokens.card || (is2dNext ? '#FEF3C7' : '#131E32'),
        primary: tokens.primary || '#F97316',
        accent: tokens.accent || (is2dNext ? '#10B981' : '#38BDF8'),
      },
    }));
  };

  const handleSwitchOrientation = (orient: 'landscape' | 'portrait') => {
    if (board.orientation === orient) return;
    const firstP = allParadigms.find(
      (p) => (p.dimension || '3d') === board.dimension && (p.orientation || 'landscape') === orient
    );
    const tokens = firstP?.tokens || {};
    updateBoard((prev) => ({
      ...prev,
      orientation: orient,
      paradigmId: firstP?.id || prev.paradigmId,
      customColors: firstP
        ? {
            surface: tokens.surface || prev.customColors.surface,
            card: tokens.card || prev.customColors.card,
            primary: tokens.primary || prev.customColors.primary,
            accent: tokens.accent || prev.customColors.accent,
          }
        : prev.customColors,
    }));
  };

  const handleStartNewBlankGame = (dim: SopGameDimension = board.dimension) => {
    const newId = `draft-${Date.now().toString(36)}`;
    const fresh = makeBlankBoard(dim);
    setBoard(fresh);
    setTarget({ kind: 'draft', id: newId });
    loadedTargetKeyRef.current = `draft:${newId}`;
    setShowCreateDrawer(false);
    setSaveState('idle');
    onToast(`已新建空白 ${dim === '2d' ? '2D 平面' : '3D 立体'} 游戏向导`);
  };

  const handleDeleteCurrentDraft = async () => {
    if (target.kind !== 'draft') return;
    await window.gameHub.deleteSopDraft(target.id);
    const remaining = await refreshDrafts();
    if (remaining.length > 0) {
      setTarget({ kind: 'draft', id: remaining[0].id });
    } else {
      handleStartNewBlankGame('3d');
    }
    onToast('已删除该新游草案');
  };

  const handleOpenCreateDrawer = () => {
    const suggested = (board.gameName || '').trim() || (board.dimension === '2d' ? '我的2D新游戏' : '我的3D新游戏');
    setCreateFolderName(suggested);
    if (!createParentDir && library?.defaultWorkspaceRoot) {
      setCreateParentDir(library.defaultWorkspaceRoot);
    }
    setShowCreateDrawer(true);
  };

  const handlePickParentDir = async () => {
    const picked = await window.gameHub.pickFolder();
    if (picked) setCreateParentDir(picked);
  };

  const handleCreateRealProject = async () => {
    const finalName = (board.gameName || createFolderName || '').trim();
    if (!finalName) {
      onToast('请先给你的新游戏起个名字', 'err');
      return;
    }
    if (!createParentDir.trim()) {
      onToast('请先选择存放新游戏的根目录', 'err');
      return;
    }
    setCreatingProject(true);
    try {
      const res = await window.gameHub.createSopGameProject({
        name: finalName,
        folderName: createFolderName.trim() || finalName,
        parentDir: createParentDir.trim(),
        board: { ...board, gameName: finalName },
        draftId: target.kind === 'draft' ? target.id : undefined,
      });
      if (res.ok && res.projectId) {
        setShowCreateDrawer(false);
        await onRefreshProjects();
        await refreshDrafts();
        setTarget({ kind: 'project', id: res.projectId });
        onToast(`新游戏《${finalName}》目录已创建并初始化 SOP！`);
      } else {
        onToast(res.error || '创建游戏目录失败', 'err');
      }
    } finally {
      setCreatingProject(false);
    }
  };

  const handleSyncToMarkdown = async () => {
    if (!currentProject) return;
    setSyncingDocs(true);
    try {
      const res = await window.gameHub.saveSopProjectBoard(currentProject.path, board, true);
      if (res.ok) {
        setSaveState('saved');
        onToast(`已同步写入 ${res.syncedDocs?.join('、')}`);
        await onRefreshProjects();
      } else {
        onToast(res.error || '同步写入失败', 'err');
      }
    } finally {
      setSyncingDocs(false);
    }
  };

  const handleQuickConnect = async (mode: 'new' | 'existing') => {
    if (!currentProject) return;
    setConnectingMode(mode);
    try {
      const res = await window.gameHub.connectProjectSop(currentProject.path, mode);
      if (res.ok) {
        const initStep = mode === 'existing' ? 6 : 1;
        const nextBoard = { ...board, currentStep: initStep };
        setBoard(nextBoard);
        await window.gameHub.saveSopProjectBoard(currentProject.path, nextBoard, true);
        loadedTargetKeyRef.current = targetKey;
        await onRefreshProjects();
        onToast(`已接入《${currentProject.name}》`);
      } else {
        onToast(res.error || '接入失败，已保留原文件', 'err');
      }
    } finally {
      setConnectingMode(null);
    }
  };

  const copyText = (key: string, text: string, label: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    onToast(label);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
  };

  const stepSpecs = useMemo(() => getStepSpecs(board.dimension), [board.dimension]);
  const allCheckIds = useMemo(() => stepSpecs.flatMap((s) => s.checks.map((c) => c.id)), [stepSpecs]);
  const doneCount = useMemo(
    () => allCheckIds.filter((id) => Boolean(board.checklist[id])).length,
    [allCheckIds, board.checklist]
  );
  const totalPercent = Math.round((doneCount / Math.max(1, allCheckIds.length)) * 100);
  const activeStepMeta = stepSpecs[Math.max(0, Math.min(6, board.currentStep - 1))];

  const selectedParadigm = useMemo(
    () =>
      dimensionParadigms.find((p) => p.id === board.paradigmId) ||
      dimensionParadigms[0] ||
      allParadigms[0] ||
      null,
    [dimensionParadigms, allParadigms, board.paradigmId]
  );
  const selectedPrimaryFont = useMemo(
    () => fonts.find((f) => f.id === board.fontPrimary) || cjkFonts[0] || null,
    [fonts, cjkFonts, board.fontPrimary]
  );
  const selectedAccentFont = useMemo(
    () => fonts.find((f) => f.id === board.fontAccent) || fonts[0] || null,
    [fonts, board.fontAccent]
  );

  const displayGameName =
    currentProject?.name || board.gameName?.trim() || (board.dimension === '2d' ? '未命名 2D 新游' : '未命名 3D 新游');
  const coverSrc = mediaUrl(currentProject?.coverPath);
  const is2d = board.dimension === '2d';

  const generatedLuaTheme = useMemo(() => {
    const primaryFile = selectedPrimaryFont?.fontPath?.split('/').pop() || 'ChillRoundM.ttf';
    const accentFile = selectedAccentFont?.fontPath?.split('/').pop() || 'BarlowCondensed-ExtraBold.ttf';
    if (is2d) {
      return [
        `-- 《${displayGameName}》2D 平面冻结 Design Token (scripts/ui_theme_2d.lua)`,
        `local THEME_2D = {`,
        `  paradigm   = "${selectedParadigm?.title || board.paradigmId}",`,
        `  designW    = ${board.orientation === 'portrait' ? 720 : 1280},`,
        `  designH    = ${board.orientation === 'portrait' ? 1280 : 720},`,
        `  renderMode = "${board.renderMode2d || 'hybrid'}",`,
        `  surface    = "${board.customColors.surface}",`,
        `  cardBg     = "${board.customColors.card}",`,
        `  primary    = "${board.customColors.primary}",`,
        `  accent     = "${board.customColors.accent}",`,
        `  nineSlice  = { left = 24, right = 24, top = 24, bottom = 24 },`,
        `  fontBody   = "${primaryFile}",`,
        `  fontAccent = "${accentFile}",`,
        `  orientation = "${board.orientation}",`,
        ...(board.orientation === 'portrait' ? [`  bottomThumbZonePct = 34,`] : []),
        `  safeTopRightCapsuleW = 196,`,
        `}`,
        `return THEME_2D`,
      ].join('\n');
    }
    return [
      `-- 《${displayGameName}》3D 冻结 Design Token (scripts/ui_theme.lua)`,
      `local THEME = {`,
      `  paradigm    = "${selectedParadigm?.title || board.paradigmId}",`,
      `  orientation = "${board.orientation}",`,
      ...(board.orientation === 'portrait' ? [`  designW     = 720,`, `  designH     = 1280,`, `  bottomThumbZonePct = 34,`] : []),
      `  surface     = "${board.customColors.surface}",`,
      `  cardBg      = "${board.customColors.card}",`,
      `  primary     = "${board.customColors.primary}",`,
      `  accent      = "${board.customColors.accent}",`,
      `  fontBody    = "${primaryFile}",`,
      `  fontAccent  = "${accentFile}",`,
      `  safeTopRightCapsuleW = 196,`,
      `}`,
      `return THEME`,
    ].join('\n');
  }, [displayGameName, is2d, selectedParadigm, selectedPrimaryFont, selectedAccentFont, board]);

  const stepAiPrompt = useMemo(() => {
    const pPath = currentProject?.path || `<请先创建或指定项目目录>`;
    const sopRoot = library?.rootPath || '<SOP根目录>';
    const dimLabel = is2d ? '2D 平面游戏' : '3D 立体游戏';
    const perspLabel = ALL_PERSPECTIVE_LABELS[board.perspective] || board.perspective;
    const orientLabel = board.orientation === 'portrait' ? '竖屏 9:16' : '横屏 16:9';
    const renderLabel = is2d
      ? `｜2D 渲染：${RENDER_MODES_2D.find((r) => r.id === (board.renderMode2d || 'hybrid'))?.label || '混合渲染'}`
      : '';
    const pendingItems = activeStepMeta.checks
      .filter((c) => !board.checklist[c.id])
      .map((c) => `- ${c.label}`);

    const header = [
      `使用 $taptap-maker-sop 从零开发游戏《${displayGameName}》（路径：${pPath}，SOP：${sopRoot}）。`,
      `当前步骤：第 ${activeStepMeta.step} 步 · ${activeStepMeta.title}｜路线：${dimLabel}（${perspLabel} · ${orientLabel}${renderLabel}）。`,
    ];

    if (board.currentStep === 1) {
      const refs = (board.inspiration?.referenceGames || [])
        .map((r) => `《${r.title}》(${r.boardLabel || '热榜'}${r.recText ? `·卖点:${r.recText}` : ''})`)
        .join('、');
      return [
        ...header,
        board.genre ? `题材方向：${board.genre}` : '',
        refs ? `风向标对标参考：${refs}` : '',
        board.inspiration?.marketHook ? `市场借势切入：${board.inspiration.marketHook}` : '',
        board.inspiration?.twist ? `差异化微创新：${board.inspiration.twist}` : '',
        board.coreLoop ? `初步核心循环：${board.coreLoop}` : '',
        board.outOfScope ? `首版砍范围（不做清单）：${board.outOfScope}` : '',
        board.inspiration?.riskNote ? `需规避风险：${board.inspiration.riskNote}` : '',
        `请先帮我把《${displayGameName}》的立项策划收口成：1) 一句话核心循环；2) 玩家首 30 秒体验动线；3) 首版 2 周可跑通的最小范围（明确砍掉哪些大坑）；随后带我进入第 2 步做原型验证。`,
      ]
        .filter(Boolean)
        .join('\n');
    }
    if (board.currentStep === 2) {
      return [
        ...header,
        board.coreLoop ? `核心循环：${board.coreLoop}` : '先帮我梳理 1 句话核心循环假设。',
        board.outOfScope ? `本版本不做：${board.outOfScope}` : '',
        `待完成项：`,
        ...(pendingItems.length > 0 ? pendingItems : ['- 复核原型核心操作与节奏']),
        is2d
          ? `按《2D平面与美术交互.md》先定虚拟逻辑分辨率与 4:3/16:9/20:9 安全区，用纯色块/占位图跑通 1 轮核心点击/拖拽/合成或战斗循环，确认好玩后再出正式美术。`
          : `按《3D场景与美术.md》先画平面动线图定眼高(1.6m)/台面(0.9m)/过道(≥2.2m)，再用白模跑通走位、镜头与交互，完成后带我本地预览。`,
      ]
        .filter(Boolean)
        .join('\n');
    }
    if (board.currentStep === 3) {
      return [
        ...header,
        board.playtestNotes ? `我的试玩观察：${board.playtestNotes}` : '',
        `帮我聚焦修顺原型最影响手感的 1~2 个问题，不提前堆砌正式美术与无关系统。`,
      ]
        .filter(Boolean)
        .join('\n');
    }
    if (board.currentStep === 4) {
      const portraitTip =
        board.orientation === 'portrait'
          ? '竖屏单手操作须把高频互动收敛在底部 34% 拇指黄金区并留 ≥28dp 手势条安全距，'
          : '';
      return [
        ...header,
        `已锁定视觉范式：${selectedParadigm?.title || board.paradigmId}；字体：${selectedPrimaryFont?.title || board.fontPrimary} + ${selectedAccentFont?.title || board.fontAccent}。`,
        `冻结色板：底 ${board.customColors.surface} / 卡片 ${board.customColors.card} / 主色 ${board.customColors.primary} / 强调 ${board.customColors.accent}。`,
        is2d
          ? `按《2D平面与美术交互.md》先产出 1 张 2D 风格锚点主画面与九宫格底板，把 Design Token 写入 scripts/ui_theme_2d.lua，${portraitTip}做出 1 段含真实 UI、核心精灵与音效的首局样板，并验证多比例无黑边与右上角胶囊零遮挡。`
          : `按《3D界面与交互.md》先产出 1 张 3D 风格锚点主场景图，把 Design Token 写入 scripts/ui_theme.lua，${portraitTip}做出 1 段含真实 UI、核心 3D 资产与物理音效的首局样板，并验证多比例与右上角胶囊零遮挡。`,
      ].join('\n');
    }
    if (board.currentStep === 5) {
      return [
        ...header,
        `请针对首局样板做多比例（4:3 / 16:9 / 20:9）与 60FPS 核验，输出截图供我验收拍板并冻结 ${is2d ? 'ui_theme_2d.lua' : 'ui_theme.lua'}。`,
      ].join('\n');
    }
    if (board.currentStep === 6) {
      const nextBatch = board.batches.find((b) => !b.done);
      return [
        ...header,
        nextBatch ? `本轮体验闭环任务：${nextBatch.title}` : '按当前剩余闭环继续推进。',
        `待落实工程防线：`,
        ...(pendingItems.length > 0 ? pendingItems : ['- 8 项防线均已自检通过']),
        `严格遵循《UrhoX工程防线.md》与《玩法与变现.md》：改前先读调用链、最小改动、不破坏老档、保证生产 LSP 0 警告。`,
      ].join('\n');
    }
    return [
      `使用 $taptap-maker-qa 对《${displayGameName}》（路径：${pPath}）执行发布前全量 QA 体检、老档直升评估与自动修复回归，HTML 报告输出到项目外目录。`,
      `随后使用 $mini-game-version-ops 备齐限长商店文案与 16:9 / 2.5:1 头图。`,
      `注意：未收到我明确“可以构建上传”的单独授权前，严禁自动构建或上传。`,
    ].join('\n');
  }, [
    currentProject?.path,
    displayGameName,
    library?.rootPath,
    is2d,
    board,
    activeStepMeta,
    selectedParadigm,
    selectedPrimaryFont,
    selectedAccentFont,
  ]);

  const toggleCheck = (id: string) => {
    updateBoard((prev) => ({
      ...prev,
      checklist: { ...prev.checklist, [id]: !prev.checklist[id] },
    }));
  };

  const toggleGate = (gateKey: 'gameplay' | 'verticalSlice' | 'releaseCandidate', approved: boolean) => {
    updateBoard((prev) => ({
      ...prev,
      gates: {
        ...prev.gates,
        [gateKey]: {
          approved,
          approvedAt: approved ? new Date().toISOString() : undefined,
        },
      },
    }));
    onToast(approved ? '已确认通过本门禁' : '已撤销门禁确认');
  };

  const handleSelectParadigm = (pid: string) => {
    const found = allParadigms.find((p) => p.id === pid);
    const tokens = found?.tokens || {};
    updateBoard((prev) => ({
      ...prev,
      paradigmId: pid,
      customColors: {
        surface: tokens.surface || prev.customColors.surface,
        card: tokens.card || prev.customColors.card,
        primary: tokens.primary || prev.customColors.primary,
        accent: tokens.accent || prev.customColors.accent,
      },
    }));
  };

  const addBatchTask = () => {
    const t = newBatchText.trim();
    if (!t) return;
    updateBoard((prev) => ({
      ...prev,
      batches: [...prev.batches, { id: `b-${Date.now()}`, title: t, done: false }],
    }));
    setNewBatchText('');
  };

  const primaryFontFamily = selectedPrimaryFont?.installed
    ? `"SopFont_${selectedPrimaryFont.family}", sans-serif`
    : undefined;
  const accentFontFamily = selectedAccentFont?.installed
    ? `"SopFont_${selectedAccentFont.family}", "SopFont_NotoSC-Bold", sans-serif`
    : undefined;

  const isLightPreviewSurface = useMemo(() => {
    const hex = (board.customColors.surface || '').replace('#', '');
    if (hex.length !== 6) return false;
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return (r * 299 + g * 587 + b * 114) / 1000 > 165;
  }, [board.customColors.surface]);

  return (
    <div className="space-y-3.5">
      {/* Slim Top Creation & Project Selector Strip */}
      <div className="glass-card rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0 flex-1 flex-wrap">
          <div
            className="w-8 h-8 rounded-lg overflow-hidden shrink-0 flex items-center justify-center border"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--bg-elevated)',
            }}
          >
            {coverSrc ? (
              <img src={coverSrc} alt={displayGameName} className="w-full h-full object-cover" />
            ) : is2d ? (
              <Layers className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
            ) : (
              <Box className="w-4 h-4" style={{ color: 'var(--accent-primary)' }} />
            )}
          </div>

          {/* Unified Target Switcher: New Drafts + Existing Projects */}
          <select
            value={targetKey}
            onChange={(e) => {
              const val = e.target.value;
              if (val === '__new_3d__') {
                handleStartNewBlankGame('3d');
                return;
              }
              if (val === '__new_2d__') {
                handleStartNewBlankGame('2d');
                return;
              }
              const [kind, ...rest] = val.split(':');
              const id = rest.join(':');
              if (kind === 'draft' || kind === 'project') {
                setTarget({ kind, id });
              }
            }}
            className="h-8 pl-2.5 pr-7 rounded-lg text-[13px] font-semibold border outline-none cursor-pointer max-w-[260px] truncate"
            style={{
              backgroundColor: 'var(--bg-surface-strong)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            <optgroup label="从零新建游戏">
              <option value="__new_3d__">+ 新建 3D 立体游戏...</option>
              <option value="__new_2d__">+ 新建 2D 平面游戏...</option>
            </optgroup>

            <optgroup label="新游立项草案（未建目录）">
              {target.kind === 'draft' && !drafts.some((d) => d.id === target.id) && (
                <option value={targetKey}>
                  [新草案] {displayGameName} ({is2d ? '2D' : '3D'})
                </option>
              )}
              {drafts.map((d) => (
                <option key={d.id} value={`draft:${d.id}`}>
                  {d.name} ({d.dimension === '2d' ? '2D 平面' : '3D 立体'})
                </option>
              ))}
            </optgroup>

            {activeProjects.length > 0 && (
              <optgroup label="本地游戏项目">
                {activeProjects.map((p) => (
                  <option key={p.id} value={`project:${p.id}`}>
                    {p.name} ({p.displayVersion})
                  </option>
                ))}
              </optgroup>
            )}
          </select>

          <button
            onClick={() => handleStartNewBlankGame(board.dimension)}
            title="开启一个全新的空白游戏企划"
            className="h-8 px-2.5 rounded-lg text-xs font-medium border inline-flex items-center gap-1 cursor-pointer hover:opacity-85"
            style={{
              backgroundColor: 'var(--bg-surface-strong)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)',
            }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新建游戏</span>
          </button>

          {/* Quiet inline progress summary */}
          <div
            className="hidden sm:flex items-center gap-2 pl-2 border-l"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div
              className="w-20 h-1.5 rounded-full overflow-hidden"
              style={{ backgroundColor: 'var(--bg-elevated)' }}
            >
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${totalPercent}%`, backgroundColor: 'var(--accent-primary)' }}
              />
            </div>
            <span className="text-[11.5px] tabular-nums font-medium" style={{ color: 'var(--text-muted)' }}>
              {doneCount}/{allCheckIds.length}
            </span>
          </div>

          {saveState === 'saving' && (
            <Loader2 className="w-3.5 h-3.5 animate-spin" style={{ color: 'var(--text-muted)' }} />
          )}
          {saveState === 'saved' && (
            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
              已保存
            </span>
          )}
        </div>

        {/* Minimal right toolbar */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {target.kind === 'draft' ? (
            <>
              {drafts.some((d) => d.id === target.id) && (
                <button
                  onClick={handleDeleteCurrentDraft}
                  title="删除当前新游草案"
                  className="w-8 h-8 rounded-lg border inline-flex items-center justify-center cursor-pointer hover:opacity-80"
                  style={{
                    backgroundColor: 'var(--bg-surface-strong)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-muted)',
                  }}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                onClick={handleOpenCreateDrawer}
                className="h-8 px-3 rounded-lg text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90"
                style={{ backgroundColor: '#2563EB' }}
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>创建本地游戏目录</span>
              </button>
            </>
          ) : currentProject ? (
            <>
              {!currentProject.sop.hasSop ? (
                <>
                  <button
                    disabled={connectingMode !== null}
                    onClick={() => handleQuickConnect('existing')}
                    className="h-8 px-2.5 rounded-lg text-xs font-medium border cursor-pointer hover:opacity-85 disabled:opacity-50"
                    style={{
                      backgroundColor: 'var(--bg-surface-strong)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {connectingMode === 'existing' ? '接入中...' : '老项目接入'}
                  </button>
                  <button
                    disabled={connectingMode !== null}
                    onClick={() => handleQuickConnect('new')}
                    className="h-8 px-3 rounded-lg text-xs font-medium text-white cursor-pointer hover:opacity-90 disabled:opacity-50"
                    style={{ backgroundColor: '#2563EB' }}
                  >
                    {connectingMode === 'new' ? '初始化中...' : '初始化 SOP'}
                  </button>
                </>
              ) : (
                <button
                  disabled={syncingDocs}
                  onClick={handleSyncToMarkdown}
                  title="同步写入项目 .sop/进度.md 与 .sop/设计决定.md"
                  className="h-8 px-2.5 rounded-lg text-xs font-medium border inline-flex items-center gap-1.5 cursor-pointer hover:opacity-85 disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-surface-strong)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {syncingDocs ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  <span>同步 .sop/</span>
                </button>
              )}

              <button
                onClick={() => window.gameHub.openFolder(currentProject.path)}
                title="打开项目文件夹"
                className="w-8 h-8 rounded-lg border inline-flex items-center justify-center cursor-pointer hover:opacity-80"
                style={{
                  backgroundColor: 'var(--bg-surface-strong)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <FolderOpen className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => window.gameHub.openEditor(currentProject.path)}
                title="在编辑器中打开"
                className="w-8 h-8 rounded-lg border inline-flex items-center justify-center cursor-pointer hover:opacity-80"
                style={{
                  backgroundColor: 'var(--bg-surface-strong)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Code2 className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => onSelectProjectDetail(currentProject.id)}
                title="查看项目详情页"
                className="h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 cursor-pointer hover:opacity-80"
                style={{
                  backgroundColor: 'var(--bg-surface-strong)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <span>详情</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </>
          ) : null}
        </div>
      </div>

      {/* Inline Create Local Project Drawer (Clean, zero modal popup clutter) */}
      {showCreateDrawer && target.kind === 'draft' && (
        <div
          className="glass-card rounded-2xl p-4 space-y-3 border"
          style={{ borderColor: 'var(--accent-primary)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-sm font-semibold">一键在本地创建新游戏目录并初始化 SOP</div>
              <div className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                将创建新文件夹、生成 <code className="font-mono">.sop/</code> 与{' '}
                <code className="font-mono">AGENTS.md</code>，并把当前 {is2d ? '2D 平面' : '3D 立体'} 配置完整写入，同时加入 GameHub「立项」列表。
              </div>
            </div>
            <button
              onClick={() => setShowCreateDrawer(false)}
              className="w-7 h-7 rounded-lg inline-flex items-center justify-center cursor-pointer hover:opacity-75"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-4 space-y-1">
              <label className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                游戏文件夹名称
              </label>
              <input
                type="text"
                value={createFolderName}
                onChange={(e) => setCreateFolderName(e.target.value)}
                placeholder="例：花屿茶屋2D 或 星际工坊3D"
                className="w-full h-8 px-3 rounded-lg text-xs border outline-none"
                style={{
                  backgroundColor: 'var(--bg-surface-strong)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <div className="md:col-span-5 space-y-1">
              <label className="text-[11px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                存放根目录
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={createParentDir}
                  onChange={(e) => setCreateParentDir(e.target.value)}
                  placeholder="选择你的游戏根目录，例如 D:\Games"
                  className="flex-1 h-8 px-3 rounded-lg text-xs font-mono border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface-strong)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
                <button
                  type="button"
                  onClick={handlePickParentDir}
                  className="h-8 px-2.5 rounded-lg text-xs font-medium border cursor-pointer hover:opacity-85 shrink-0"
                  style={{
                    backgroundColor: 'var(--bg-surface-strong)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  选择目录
                </button>
              </div>
            </div>

            <div className="md:col-span-3 flex items-center justify-end gap-2">
              <button
                onClick={() => setShowCreateDrawer(false)}
                className="h-8 px-3 rounded-lg text-xs font-medium border cursor-pointer hover:opacity-80"
                style={{
                  backgroundColor: 'var(--bg-surface-strong)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                取消
              </button>
              <button
                disabled={creatingProject}
                onClick={handleCreateRealProject}
                className="h-8 px-3.5 rounded-lg text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90 disabled:opacity-60"
                style={{ backgroundColor: '#2563EB' }}
              >
                {creatingProject ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderPlus className="w-3.5 h-3.5" />}
                <span>确认创建</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Split Workspace: Quiet Left Stepper + Single Clean Right Canvas */}
      <div className="glass-card rounded-[22px] overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[580px]">
        {/* Left Clean Stepper Column */}
        <aside
          className="lg:col-span-3 p-4 border-b lg:border-b-0 lg:border-r flex flex-col justify-between gap-4"
          style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)' }}
        >
          <div className="space-y-3">
            {/* 3D vs 2D Track Switcher (First-Class Citizen!) */}
            <div className="space-y-1.5">
              <div className="px-1 flex items-center justify-between">
                <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  开发路线
                </span>
                <button
                  onClick={() => onOpenDoc('docs/流程/总流程.md')}
                  className="text-[11px] cursor-pointer hover:underline"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  流程图
                </button>
              </div>
              <div
                className="grid grid-cols-2 p-1 rounded-xl border"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {(
                  [
                    { id: '3d', label: '3D 立体', icon: <Box className="w-3.5 h-3.5" /> },
                    { id: '2d', label: '2D 平面', icon: <Layers className="w-3.5 h-3.5" /> },
                  ] as const
                ).map((d) => {
                  const active = board.dimension === d.id;
                  return (
                    <button
                      key={d.id}
                      onClick={() => handleSwitchDimension(d.id)}
                      className="h-8 rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all"
                      style={
                        active
                          ? {
                              backgroundColor: 'var(--bg-surface-strong)',
                              color: 'var(--text-primary)',
                              boxShadow: 'var(--card-shadow)',
                              fontWeight: 600,
                            }
                          : { color: 'var(--text-muted)' }
                      }
                    >
                      {d.icon}
                      <span>{d.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 6 Steps List */}
            <div className="space-y-1 pt-1">
              {stepSpecs.map((s) => {
                const active = board.currentStep === s.step;
                const stepDone = s.checks.filter((c) => board.checklist[c.id]).length;
                const gateOk = s.gateKey ? board.gates[s.gateKey].approved : true;
                const completed = stepDone === s.checks.length && gateOk;

                return (
                  <button
                    key={s.step}
                    onClick={() => updateBoard((prev) => ({ ...prev, currentStep: s.step }))}
                    className="w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--bg-surface-strong)' : 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                      boxShadow: active ? 'var(--card-shadow)' : 'none',
                    }}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-5 h-5 rounded-full text-[11px] font-semibold flex items-center justify-center shrink-0 tabular-nums"
                        style={
                          completed
                            ? { backgroundColor: '#10B981', color: '#FFFFFF' }
                            : active
                            ? { backgroundColor: '#2563EB', color: '#FFFFFF' }
                            : {
                                backgroundColor: 'var(--bg-surface)',
                                color: 'var(--text-muted)',
                                border: '1px solid var(--border-strong)',
                              }
                        }
                      >
                        {completed ? <Check className="w-3 h-3 stroke-[3]" /> : s.step}
                      </span>
                      <div className="min-w-0">
                        <div className={`text-[13px] truncate ${active ? 'font-semibold' : 'font-medium'}`}>
                          {s.short}
                        </div>
                        {s.gateKey && (
                          <div
                            className="text-[10.5px]"
                            style={{ color: gateOk ? '#10B981' : 'var(--text-muted)' }}
                          >
                            {gateOk ? '已拍板' : '需你确认'}
                          </div>
                        )}
                      </div>
                    </div>
                    <span className="text-[11px] tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }}>
                      {stepDone}/{s.checks.length}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className="px-2 pt-3 border-t text-[11px] leading-relaxed"
            style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
          >
            {target.kind === 'draft'
              ? '当前为从零立项草案（自动保存），想好后随时点右上角「创建本地游戏目录」落盘开工。'
              : '已绑定本地项目，所有进度与冻结决策保存在该项目 .sop/ 目录中。'}
          </div>
        </aside>

        {/* Right Clean Single Canvas */}
        <section className="lg:col-span-9 p-6 sm:p-7 flex flex-col justify-between gap-6">
          {loadingBoard ? (
            <div className="py-20 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              正在读取配置...
            </div>
          ) : (
            <>
              <div className="space-y-6">
                {/* Clean Editorial Step Header */}
                <div className="flex items-start justify-between gap-4 flex-wrap">
                  <div className="space-y-1">
                    <h2 className="text-[20px] font-bold tracking-tight">
                      {activeStepMeta.step}. {activeStepMeta.title}
                    </h2>
                    <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {activeStepMeta.subtitle}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => setShowCoachCard((v) => !v)}
                      className="h-8 px-2.5 rounded-lg text-xs font-medium border inline-flex items-center gap-1 cursor-pointer hover:opacity-80"
                      style={{
                        backgroundColor: showCoachCard ? 'var(--accent-soft)' : 'var(--bg-surface-strong)',
                        borderColor: showCoachCard ? 'var(--accent-primary)' : 'var(--border-subtle)',
                        color: showCoachCard ? 'var(--accent-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>{showCoachCard ? '收起锦囊' : '新手锦囊'}</span>
                    </button>
                    <button
                      onClick={() => onOpenDoc(activeStepMeta.docRel)}
                      className="h-8 px-3 rounded-lg text-xs font-medium border inline-flex items-center gap-1 cursor-pointer hover:opacity-80"
                      style={{
                        backgroundColor: 'var(--bg-surface-strong)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <span>对应规范</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Beginner-Friendly Coaching & Pitfall Guard Card */}
                {showCoachCard && (
                  <div
                    className="rounded-2xl p-4 border space-y-2.5 text-xs"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <div className="font-semibold flex items-center gap-1.5 text-blue-600 dark:text-blue-400">
                          <Lightbulb className="w-3.5 h-3.5" />
                          <span>这一步为什么要做？</span>
                        </div>
                        <p className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                          {activeStepMeta.why}
                        </p>
                      </div>
                      <div className="space-y-1">
                        <div className="font-semibold flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                          <Check className="w-3.5 h-3.5" />
                          <span>本步完成后的交付物</span>
                        </div>
                        <p className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                          {activeStepMeta.output}
                        </p>
                      </div>
                    </div>

                    <div
                      className="pt-2.5 border-t grid grid-cols-1 md:grid-cols-2 gap-2"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      {activeStepMeta.pitfalls.map((pit, idx) => (
                        <div
                          key={idx}
                          className="flex items-start gap-1.5 text-[11.5px] leading-relaxed"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                          <span>
                            <strong className="text-amber-700 dark:text-amber-400">避坑：</strong>
                            {pit}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* ===== STEP 1: 找题材与立项构思（接通游戏风向标） ===== */}
                {board.currentStep === 1 && (
                  <div className="space-y-5 pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                    {/* Radar Reference Banner */}
                    <div
                      className="p-4 rounded-2xl border space-y-3"
                      style={{
                        backgroundColor: 'var(--bg-surface-strong)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                          <Compass className="w-4 h-4 text-orange-500" />
                          <span className="text-xs font-bold">TapTap 游戏风向标 · 题材对标来源</span>
                        </div>
                        <button
                          onClick={onOpenRadar}
                          className="h-7 px-3 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90"
                          style={{ background: 'linear-gradient(135deg, #F97316 0%, #EA580C 100%)' }}
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>去游戏风向标找爆款 / AI 构思</span>
                        </button>
                      </div>

                      {board.inspiration?.referenceGames && board.inspiration.referenceGames.length > 0 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {board.inspiration.referenceGames.map((ref) => (
                            <div
                              key={ref.appId}
                              className="p-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs"
                              style={{
                                backgroundColor: 'var(--bg-elevated)',
                                borderColor: 'var(--border-subtle)',
                              }}
                            >
                              <div className="min-w-0">
                                <div className="font-semibold truncate">《{ref.title}》</div>
                                <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                                  {ref.boardLabel || 'TapTap 热榜'}
                                  {ref.hits ? ` · 热度 ${fmtRadarHeat(ref.hits)}` : ''}
                                  {ref.score ? ` · 评分 ${ref.score}` : ''}
                                </div>
                              </div>
                              <button
                                onClick={() =>
                                  window.gameHub.openExternal(`https://www.taptap.cn/app/${ref.appId}`)
                                }
                                className="text-[11px] font-medium hover:underline cursor-pointer shrink-0"
                                style={{ color: 'var(--accent-primary)' }}
                              >
                                看商店
                              </button>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                          还没有绑定热榜参考游戏：推荐先点右上角进入「游戏风向标」，看看当前热门榜、聚光灯创意与 TapTap 制造榜有哪些飙升黑马，挑选 1~3 款对标后一键采纳回来。
                        </p>
                      )}
                    </div>

                    {/* Core Naming, Genre & Orientation Fields */}
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                      <div className="md:col-span-5 space-y-1">
                        <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                          新游戏名称（暂定名）
                        </label>
                        <input
                          type="text"
                          value={board.gameName || currentProject?.name || ''}
                          onChange={(e) => updateBoard((prev) => ({ ...prev, gameName: e.target.value }))}
                          placeholder={is2d ? '例：花屿茶屋 2D / 星穹秘境' : '例：星光烘焙屋 3D / 夜市铁板烧'}
                          className="w-full h-9 px-3.5 rounded-xl text-[13px] outline-none border"
                          style={{
                            backgroundColor: 'var(--bg-surface-strong)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </div>
                      <div className="md:col-span-4 space-y-1">
                        <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                          题材组合关键词
                        </label>
                        <input
                          type="text"
                          value={board.genre || ''}
                          onChange={(e) => updateBoard((prev) => ({ ...prev, genre: e.target.value }))}
                          placeholder={is2d ? '例：治愈模拟经营 + 轻量合成' : '例：第一人称开店 + 解压手工'}
                          className="w-full h-9 px-3.5 rounded-xl text-[13px] outline-none border"
                          style={{
                            backgroundColor: 'var(--bg-surface-strong)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </div>
                      <div className="md:col-span-3 space-y-1">
                        <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                          屏幕方向
                        </label>
                        <div
                          className="grid grid-cols-2 p-0.5 rounded-xl border h-9"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          {(
                            [
                              { id: 'landscape', label: '横屏 16:9' },
                              { id: 'portrait', label: '竖屏 9:16' },
                            ] as const
                          ).map((o) => {
                            const active = board.orientation === o.id;
                            return (
                              <button
                                key={o.id}
                                type="button"
                                onClick={() => handleSwitchOrientation(o.id)}
                                className="rounded-lg text-xs font-medium cursor-pointer transition-all"
                                style={{
                                  backgroundColor: active ? 'var(--bg-surface-strong)' : 'transparent',
                                  color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                                }}
                              >
                                {o.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Market Hook & Twist */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                          借势理由（为什么玩家看到就会想点进来？）
                        </label>
                        <textarea
                          rows={2}
                          value={board.inspiration?.marketHook || ''}
                          onChange={(e) =>
                            updateBoard((prev) => ({
                              ...prev,
                              inspiration: {
                                source: prev.inspiration?.source || 'manual',
                                ...prev.inspiration,
                                marketHook: e.target.value,
                              },
                            }))
                          }
                          placeholder="例：TapTap 制造里第一人称开店与解压整理类热度飙升，玩家天然对“亲手摆摊收钱”有强代入感..."
                          className="w-full rounded-xl px-3.5 py-2.5 text-[13px] outline-none resize-none border"
                          style={{
                            backgroundColor: 'var(--bg-surface-strong)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                          差异化微创新（和现有爆款最大的 1 个不同点）
                        </label>
                        <textarea
                          rows={2}
                          value={board.inspiration?.twist || ''}
                          onChange={(e) =>
                            updateBoard((prev) => ({
                              ...prev,
                              inspiration: {
                                source: prev.inspiration?.source || 'manual',
                                ...prev.inspiration,
                                twist: e.target.value,
                              },
                            }))
                          }
                          placeholder="例：把传统点菜单升级成“物理颠勺+奇葩顾客随机事件”，30 秒就有爆笑切片传播点..."
                          className="w-full rounded-xl px-3.5 py-2.5 text-[13px] outline-none resize-none border"
                          style={{
                            backgroundColor: 'var(--bg-surface-strong)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* ===== STEP 2: 核心循环 + 3D/2D 视角品类 + 原型边界 ===== */}
                {board.currentStep === 2 && (
                  <div className="space-y-5 pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>

                    {/* Perspective / Sub-genre + Orientation + Visual Ref */}
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                          {is2d ? '2D 品类' : '3D 视角'}
                        </span>
                        <div
                          className="inline-flex flex-wrap p-0.5 rounded-lg border"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          {(is2d ? PERSPECTIVES_2D : PERSPECTIVES_3D).map((p) => {
                            const active = board.perspective === p.id;
                            return (
                              <button
                                key={p.id}
                                onClick={() => updateBoard((prev) => ({ ...prev, perspective: p.id }))}
                                className="px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-all"
                                style={{
                                  backgroundColor: active ? 'var(--bg-surface-strong)' : 'transparent',
                                  color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                                  boxShadow: active ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                                }}
                              >
                                {p.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        <div
                          className="inline-flex p-0.5 rounded-lg border"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          {(
                            [
                              { id: 'landscape', label: '横屏' },
                              { id: 'portrait', label: '竖屏' },
                            ] as const
                          ).map((o) => {
                            const active = board.orientation === o.id;
                            return (
                              <button
                                key={o.id}
                                onClick={() => handleSwitchOrientation(o.id)}
                                className="px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer"
                                style={{
                                  backgroundColor: active ? 'var(--bg-surface-strong)' : 'transparent',
                                  color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                                }}
                              >
                                {o.label}
                              </button>
                            );
                          })}
                        </div>

                        <button
                          onClick={() =>
                            onOpenLightbox(
                              board.orientation === 'portrait'
                                ? {
                                    src: sopAssetUrl('samples/teahouse2d/portrait-safezone.svg') || '',
                                    title: '竖屏 3D / 2D 通用安全区与单手拇指热区规范',
                                  }
                                : is2d
                                ? {
                                    src: sopAssetUrl('samples/teahouse2d/layout-safezone-2d.svg') || '',
                                    title: '2D 平面多比例安全区与触控分区规范图',
                                  }
                                : {
                                    src: sopAssetUrl('samples/garage3d/floorplan-3d.svg') || '',
                                    title: '第一人称 3D 空间动线与射线交互标准图',
                                  }
                            )
                          }
                          className="h-7 px-2.5 rounded-lg text-xs font-medium border inline-flex items-center gap-1 cursor-pointer hover:opacity-80"
                          style={{
                            backgroundColor: 'var(--bg-surface-strong)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--accent-primary)',
                          }}
                        >
                          <Maximize2 className="w-3 h-3" />
                          <span>
                            {board.orientation === 'portrait'
                              ? '竖屏安全区参考'
                              : is2d
                              ? '2D 安全区参考'
                              : '3D 动线图参考'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* 2D Render Stack Selector */}
                    {is2d && (
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>
                          2D 渲染
                        </span>
                        <div
                          className="inline-flex flex-wrap p-0.5 rounded-lg border"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          {RENDER_MODES_2D.map((rm) => {
                            const active = (board.renderMode2d || 'hybrid') === rm.id;
                            return (
                              <button
                                key={rm.id}
                                onClick={() => updateBoard((prev) => ({ ...prev, renderMode2d: rm.id }))}
                                className="px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-all"
                                style={{
                                  backgroundColor: active ? 'var(--bg-surface-strong)' : 'transparent',
                                  color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                                }}
                              >
                                {rm.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                          一句话核心循环
                        </label>
                        <textarea
                          rows={2}
                          value={board.coreLoop}
                          onChange={(e) => updateBoard((prev) => ({ ...prev, coreLoop: e.target.value }))}
                          placeholder={
                            is2d
                              ? '玩家反复做什么核心 2D 操作（点击/拖拽/合成/出牌），获得什么即刻反馈与成长...'
                              : '玩家扮演谁，反复做什么核心 3D 动作，获得什么肉眼可见的场景成长...'
                          }
                          className="w-full rounded-xl px-3.5 py-2.5 text-[13px] outline-none resize-none border"
                          style={{
                            backgroundColor: 'var(--bg-surface-strong)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                          本版本明确不做（砍范围）
                        </label>
                        <textarea
                          rows={2}
                          value={board.outOfScope}
                          onChange={(e) => updateBoard((prev) => ({ ...prev, outOfScope: e.target.value }))}
                          placeholder="例：首版不做多人联机、不做复杂剧情支线，先把单局核心体验做透..."
                          className="w-full rounded-xl px-3.5 py-2.5 text-[13px] outline-none resize-none border"
                          style={{
                            backgroundColor: 'var(--bg-surface-strong)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-primary)',
                          }}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* ===== STEP 3 ===== */}
                {board.currentStep === 3 && (
                  <div className="space-y-2 pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                    <label className="text-xs font-medium block" style={{ color: 'var(--text-secondary)' }}>
                      {is2d ? '2D 色块原型试玩观察与取舍记录' : '3D 白模试玩观察与取舍记录'}
                    </label>
                    <textarea
                      rows={3}
                      value={board.playtestNotes}
                      onChange={(e) => updateBoard((prev) => ({ ...prev, playtestNotes: e.target.value }))}
                      placeholder={
                        is2d
                          ? '记录试玩时点击/拖拽是否跟手、节奏哪里拖沓、准备微调哪一项...'
                          : '记录试玩时哪里手感顺滑、哪里容易迷路或误触、准备微调哪一项...'
                      }
                      className="w-full rounded-xl px-3.5 py-2.5 text-[13px] outline-none resize-none border"
                      style={{
                        backgroundColor: 'var(--bg-surface-strong)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                )}

                {/* ===== STEP 4: 3D 或 2D 范式 4 选 1 + 字体与色板实时预览 ===== */}
                {board.currentStep === 4 && (
                  <div className="space-y-5 pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                            {is2d ? '选定 2D 平面 UI 视觉范式' : '选定 3D UI 视觉范式'}
                          </span>
                          <div
                            className="inline-flex p-0.5 rounded-lg border text-[11px]"
                            style={{
                              backgroundColor: 'var(--bg-elevated)',
                              borderColor: 'var(--border-subtle)',
                            }}
                          >
                            {(
                              [
                                { id: 'landscape', label: '横屏 16:9' },
                                { id: 'portrait', label: '竖屏 9:16' },
                              ] as const
                            ).map((o) => {
                              const active = board.orientation === o.id;
                              return (
                                <button
                                  key={o.id}
                                  onClick={() => handleSwitchOrientation(o.id)}
                                  className="px-2 py-0.5 rounded-md font-medium cursor-pointer transition-all"
                                  style={
                                    active
                                      ? {
                                          backgroundColor: 'var(--bg-surface-strong)',
                                          color: 'var(--text-primary)',
                                          boxShadow: '0 1px 2px rgba(0,0,0,0.08)',
                                        }
                                      : { color: 'var(--text-muted)' }
                                  }
                                >
                                  {o.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <button
                          onClick={() => onSwitchTab('library')}
                          className="text-xs cursor-pointer hover:underline"
                          style={{ color: 'var(--accent-primary)' }}
                        >
                          查看全部 {allParadigms.length} 套范式与试字 →
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {dimensionParadigms.map((p) => {
                          const selected = board.paradigmId === p.id;
                          const src = p.previewExists ? sopAssetUrl(p.previewPath) : null;
                          const isPortraitCard = (p.orientation || 'landscape') === 'portrait';
                          return (
                            <div
                              key={p.id}
                              onClick={() => handleSelectParadigm(p.id)}
                              className="group cursor-pointer space-y-1.5"
                            >
                              <div
                                className={`relative rounded-xl overflow-hidden bg-slate-900 transition-all ${
                                  isPortraitCard ? 'aspect-[9/16] max-h-[260px] mx-auto' : 'aspect-[16/9]'
                                }`}
                                style={{
                                  boxShadow: selected
                                    ? '0 0 0 2.5px var(--accent-primary)'
                                    : '0 0 0 1px var(--border-subtle)',
                                }}
                              >
                                {src && <img src={src} alt={p.title} className="w-full h-full object-cover" />}
                                {selected && (
                                  <span
                                    className="absolute top-1.5 left-1.5 w-5 h-5 rounded-full text-white flex items-center justify-center shadow"
                                    style={{ backgroundColor: '#2563EB' }}
                                  >
                                    <Check className="w-3 h-3 stroke-[3]" />
                                  </span>
                                )}
                                {src && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onOpenLightbox({ src, title: p.title, subtitle: p.tag });
                                    }}
                                    className="absolute bottom-1.5 right-1.5 w-6 h-6 rounded-md bg-black/55 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                                  >
                                    <Maximize2 className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                              <div className="text-xs font-medium truncate">
                                {p.title.replace(' HUD', '')}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
                      <div className="md:col-span-6 space-y-3">
                        <div className="grid grid-cols-2 gap-2.5">
                          <div className="space-y-1">
                            <label className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              主力中文字体
                            </label>
                            <select
                              value={board.fontPrimary}
                              onChange={(e) => updateBoard((prev) => ({ ...prev, fontPrimary: e.target.value }))}
                              className="w-full h-8 px-2.5 rounded-lg text-xs border outline-none cursor-pointer"
                              style={{
                                backgroundColor: 'var(--bg-surface-strong)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-primary)',
                              }}
                            >
                              {cjkFonts.map((f) => (
                                <option key={f.id} value={f.id}>
                                  {f.title}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="space-y-1">
                            <label className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              标题 / 数字字体
                            </label>
                            <select
                              value={board.fontAccent}
                              onChange={(e) => updateBoard((prev) => ({ ...prev, fontAccent: e.target.value }))}
                              className="w-full h-8 px-2.5 rounded-lg text-xs border outline-none cursor-pointer"
                              style={{
                                backgroundColor: 'var(--bg-surface-strong)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-primary)',
                              }}
                            >
                              {fonts.map((f) => (
                                <option key={f.id} value={f.id}>
                                  {f.title}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          {(
                            [
                              { k: 'surface', label: '面板' },
                              { k: 'card', label: '卡片' },
                              { k: 'primary', label: '主色' },
                              { k: 'accent', label: '强调' },
                            ] as const
                          ).map((c) => (
                            <label
                              key={c.k}
                              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-[11px] cursor-pointer"
                              style={{
                                backgroundColor: 'var(--bg-surface-strong)',
                                borderColor: 'var(--border-subtle)',
                              }}
                            >
                              <input
                                type="color"
                                value={board.customColors[c.k]}
                                onChange={(e) =>
                                  updateBoard((prev) => ({
                                    ...prev,
                                    customColors: {
                                      ...prev.customColors,
                                      [c.k]: e.target.value.toUpperCase(),
                                    },
                                  }))
                                }
                                className="w-4 h-4 rounded cursor-pointer border-0 bg-transparent"
                              />
                              <span style={{ color: 'var(--text-secondary)' }}>{c.label}</span>
                            </label>
                          ))}
                        </div>
                      </div>

                      {/* Clean Mini Preview adapting to light/dark surface */}
                      <div
                        className="md:col-span-6 rounded-xl p-4 flex flex-col justify-between gap-3 border"
                        style={{
                          background: `linear-gradient(145deg, ${board.customColors.surface}, ${board.customColors.card})`,
                          borderColor: isLightPreviewSurface ? 'rgba(15,23,42,0.14)' : 'rgba(255,255,255,0.12)',
                          color: isLightPreviewSurface ? '#1E293B' : '#F8FAFC',
                        }}
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold tracking-wide" style={{ fontFamily: accentFontFamily }}>
                            <span style={{ color: board.customColors.primary }}>金币</span> 12,840 · LV.12
                          </span>
                          <span className="text-[10px] opacity-60">右上胶囊留白</span>
                        </div>
                        <div className="text-base font-bold truncate" style={{ fontFamily: primaryFontFamily }}>
                          {displayGameName}
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-white"
                            style={{ backgroundColor: board.customColors.primary, fontFamily: primaryFontFamily }}
                          >
                            {is2d ? '开始 / 升级' : '交互 / 升级'}
                          </span>
                          <div className="flex items-center gap-2 text-[11px]">
                            <button
                              onClick={() =>
                                onOpenLightbox(
                                  board.orientation === 'portrait'
                                    ? {
                                        src: sopAssetUrl('samples/teahouse2d/portrait-safezone.svg') || '',
                                        title: '竖屏 3D / 2D 通用安全区与单手拇指热区规范',
                                      }
                                    : is2d
                                    ? {
                                        src: sopAssetUrl('samples/teahouse2d/nineslice-ui-kit.svg') || '',
                                        title: '2D 九宫格与分层切图规范',
                                      }
                                    : {
                                        src: sopAssetUrl('samples/garage3d/hud-safezone.svg') || '',
                                        title: '第一人称 3D 多比例安全区基线',
                                      }
                                )
                              }
                              className="opacity-80 hover:opacity-100 underline cursor-pointer"
                            >
                              {board.orientation === 'portrait' ? '竖屏安全区' : is2d ? '九宫格图' : '安全区图'}
                            </button>
                            <button
                              onClick={() =>
                                copyText('wb-lua', generatedLuaTheme, `已复制 ${is2d ? 'ui_theme_2d.lua' : 'ui_theme.lua'}`)
                              }
                              className="px-2 py-0.5 rounded-md inline-flex items-center gap-1 cursor-pointer"
                              style={{
                                backgroundColor: isLightPreviewSurface
                                  ? 'rgba(15,23,42,0.08)'
                                  : 'rgba(255,255,255,0.14)',
                              }}
                            >
                              {copiedKey === 'wb-lua' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                              <span>Lua Token</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* ===== STEP 5 ===== */}
                {board.currentStep === 5 && (
                  <div
                    className="pt-4 border-t grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <div>
                      <div className="text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                        路线与范式
                      </div>
                      <div className="font-semibold">
                        {is2d ? '2D 平面' : '3D 立体'} · {ALL_PERSPECTIVE_LABELS[board.perspective] || board.perspective}
                      </div>
                      <div className="mt-0.5 truncate" style={{ color: 'var(--text-secondary)' }}>
                        {selectedParadigm?.title.replace(' HUD', '')}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] mb-1" style={{ color: 'var(--text-muted)' }}>
                        冻结字体
                      </div>
                      <div className="font-semibold truncate">{selectedPrimaryFont?.title}</div>
                      <div className="mt-0.5 truncate" style={{ color: 'var(--text-secondary)' }}>
                        + {selectedAccentFont?.title}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] mb-1.5" style={{ color: 'var(--text-muted)' }}>
                        核心色板
                      </div>
                      <div className="flex items-center gap-1.5">
                        {Object.entries(board.customColors).map(([k, hex]) => (
                          <span
                            key={k}
                            title={hex}
                            className="w-5 h-5 rounded-md border border-black/15"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* ===== STEP 6 ===== */}
                {board.currentStep === 6 && (
                  <div className="space-y-3 pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                    {currentProject && (
                      <div
                        className="px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-2 flex-wrap text-xs"
                        style={{
                          backgroundColor: 'var(--bg-surface-strong)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <GitBranch className="w-3.5 h-3.5 text-blue-600" />
                          <span>
                            本地项目实况：分支 <strong className="font-mono">{currentProject.git.branch || 'main'}</strong>
                          </span>
                          <span>·</span>
                          <span
                            className="font-medium"
                            style={{
                              color: currentProject.git.dirtyCount > 0 ? '#E11D48' : '#059669',
                            }}
                          >
                            {currentProject.git.dirtyCount > 0
                              ? `${currentProject.git.dirtyCount} 项改动待提交`
                              : '工作区已全部提交'}
                          </span>
                          <span>· 累计 {currentProject.git.totalCommits} 次提交</span>
                        </div>
                        <button
                          onClick={() => onSelectProjectDetail(currentProject.id)}
                          className="text-xs font-medium cursor-pointer hover:underline"
                          style={{ color: 'var(--accent-primary)' }}
                        >
                          查看 Git 演进树 →
                        </button>
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                        体验闭环批次（逐批推进）
                      </span>
                      <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                        {board.batches.filter((b) => b.done).length}/{board.batches.length}
                      </span>
                    </div>

                    <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                      {board.batches.map((b) => (
                        <div key={b.id} className="py-2 flex items-center justify-between gap-2 group">
                          <button
                            onClick={() =>
                              updateBoard((prev) => ({
                                ...prev,
                                batches: prev.batches.map((x) => (x.id === b.id ? { ...x, done: !x.done } : x)),
                              }))
                            }
                            className="flex items-center gap-2.5 min-w-0 text-left flex-1 cursor-pointer"
                          >
                            <span
                              className="w-4 h-4 rounded-full flex items-center justify-center shrink-0 border"
                              style={{
                                backgroundColor: b.done ? '#10B981' : 'transparent',
                                borderColor: b.done ? '#10B981' : 'var(--border-strong)',
                                color: '#fff',
                              }}
                            >
                              {b.done && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                            </span>
                            <span className={`text-[13px] truncate ${b.done ? 'line-through opacity-50' : ''}`}>
                              {b.title}
                            </span>
                          </button>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              onClick={() =>
                                copyText(
                                  `batch-${b.id}`,
                                  `使用 $taptap-maker-sop 推进《${displayGameName}》（${currentProject?.path || '<项目路径>'}）本轮 ${is2d ? '2D 平面' : '3D'} 闭环：【${b.title}】。改前先读代码调用链，最小改动并落实工程防线，完成后本地预览核验。`,
                                  `已复制「${b.title}」执行指令`
                                )
                              }
                              className="h-6 px-2 rounded-md text-[11px] font-medium cursor-pointer opacity-75 hover:opacity-100"
                              style={{ color: 'var(--accent-primary)' }}
                            >
                              {copiedKey === `batch-${b.id}` ? '已复制' : '复制指令'}
                            </button>
                            <button
                              onClick={() =>
                                updateBoard((prev) => ({
                                  ...prev,
                                  batches: prev.batches.filter((x) => x.id !== b.id),
                                }))
                              }
                              className="w-6 h-6 rounded-md inline-flex items-center justify-center opacity-0 group-hover:opacity-60 hover:!opacity-100 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={newBatchText}
                        onChange={(e) => setNewBatchText(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && addBatchTask()}
                        placeholder="添加下一项可玩闭环..."
                        className="flex-1 h-8 px-3 rounded-lg text-xs border outline-none"
                        style={{
                          backgroundColor: 'var(--bg-surface-strong)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)',
                        }}
                      />
                      <button
                        onClick={addBatchTask}
                        className="h-8 px-3 rounded-lg text-xs font-medium border inline-flex items-center gap-1 cursor-pointer hover:opacity-85"
                        style={{
                          backgroundColor: 'var(--bg-surface-strong)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>添加</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* ===== STEP 7 ===== */}
                {board.currentStep === 7 && (
                  <div className="space-y-4 pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                    {currentProject && (
                      <div
                        className="p-3.5 rounded-xl border flex items-center justify-between gap-3 flex-wrap text-xs"
                        style={{
                          backgroundColor: 'var(--bg-surface-strong)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div className="flex items-center gap-2.5 flex-wrap">
                          {currentProject.versionMismatch ? (
                            <AlertTriangle className="w-4 h-4 text-rose-500" />
                          ) : (
                            <ShieldCheck className="w-4 h-4 text-emerald-500" />
                          )}
                          <span>
                            当前版本 <strong className="font-mono">{currentProject.displayVersion}</strong> ·{' '}
                            {currentProject.versionMismatch ? '检测到版本不一致，构建前请三处对齐' : '三处版本号已对齐'}
                          </span>
                          {currentProject.taptapStats && (
                            <span className="px-2 py-0.5 rounded-md bg-orange-500/12 text-orange-600 dark:text-orange-400 font-semibold">
                              TapTap 热度 {fmtRadarHeat(currentProject.taptapStats.heat)}
                              {currentProject.taptapStats.score ? ` · ${currentProject.taptapStats.score}分` : ''}
                            </span>
                          )}
                        </div>
                        <button
                          onClick={() => onSelectProjectDetail(currentProject.id)}
                          className="text-xs font-semibold cursor-pointer hover:underline"
                          style={{ color: 'var(--accent-primary)' }}
                        >
                          去详情页打卡 / 看玩家评价雷达 →
                        </button>
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {[
                        {
                          key: 'qa-run',
                          title: '发布前全量 QA',
                          sub: '$taptap-maker-qa',
                          desc: '静态审计、老档直升评估、自动修清并出 HTML 看板',
                          cmd: `使用 $taptap-maker-qa 对《${displayGameName}》（${currentProject?.path || '<项目路径>'}）执行发布前全量 QA 体检、老档直升评估与自动修复回归，输出 HTML 看板到项目外目录（未获明确授权前严禁构建上传）。`,
                        },
                        {
                          key: 'ops-run',
                          title: '商店文案与头图',
                          sub: '$mini-game-version-ops',
                          desc: '产齐限长运营文案与 16:9 / 2.5:1 宣传头图',
                          cmd: `使用 $mini-game-version-ops 为《${displayGameName}》（${currentProject?.path || '<项目路径>'}）准备本版本限长运营文案与 16:9 / 2.5:1 头图。`,
                        },
                        {
                          key: 'diag-run',
                          title: '线上数据诊断',
                          sub: '$game-diagnosis',
                          desc: '结合 GamePropel 留存与漏斗定位 1~3 个高优改动',
                          cmd: `使用 $game-diagnosis 结合 GamePropel 数据与《${displayGameName}》（${currentProject?.path || '<项目路径>'}）源码输出 ≤3 个优化点 HTML 诊断看板。`,
                        },
                      ].map((card) => (
                        <div
                          key={card.key}
                          className="p-3.5 rounded-xl border flex flex-col justify-between gap-3"
                          style={{
                            backgroundColor: 'var(--bg-surface-strong)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          <div>
                            <div className="text-[13px] font-semibold">{card.title}</div>
                            <div className="text-[11px] font-mono mt-0.5" style={{ color: 'var(--text-muted)' }}>
                              {card.sub}
                            </div>
                            <p className="text-xs mt-1.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                              {card.desc}
                            </p>
                          </div>
                          <button
                            onClick={() => copyText(card.key, card.cmd, `已复制 ${card.sub} 指令`)}
                            className="h-7 px-2.5 rounded-lg text-xs font-medium border inline-flex items-center justify-center gap-1 cursor-pointer hover:opacity-85"
                            style={{
                              backgroundColor: 'var(--bg-elevated)',
                              borderColor: 'var(--border-subtle)',
                            }}
                          >
                            {copiedKey === card.key ? (
                              <Check className="w-3 h-3 text-emerald-500" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>复制指令</span>
                          </button>
                        </div>
                      ))}
                    </div>

                    {library && library.reports.length > 0 && (
                      <div className="flex items-center gap-2 flex-wrap text-xs pt-1">
                        <FileBarChart2 className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                        <span style={{ color: 'var(--text-muted)' }}>近期看板：</span>
                        {library.reports.slice(0, 3).map((r) => (
                          <button
                            key={r.id}
                            onClick={() => window.gameHub.openFolder(r.absPath)}
                            className="px-2 py-0.5 rounded-md border text-[11px] inline-flex items-center gap-1 cursor-pointer hover:opacity-80"
                            style={{
                              backgroundColor: 'var(--bg-surface-strong)',
                              borderColor: 'var(--border-subtle)',
                            }}
                          >
                            <FileBarChart2 className="w-3 h-3" style={{ color: 'var(--text-muted)' }} />
                            <span>{r.title}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* ===== CLEAN APPLE-REMINDERS STYLE CHECKLIST ===== */}
                <div className="space-y-1.5 pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <div className="flex items-center justify-between pb-1">
                    <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                      {board.currentStep === 6
                        ? is2d
                          ? '2D 平面与上线防线（8 项）'
                          : 'UrhoX 3D 与上线防线（8 项）'
                        : '本步检查清单'}
                    </span>
                    <span className="text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                      {activeStepMeta.checks.filter((c) => board.checklist[c.id]).length} /{' '}
                      {activeStepMeta.checks.length}
                    </span>
                  </div>

                  <div
                    className={`grid grid-cols-1 ${
                      board.currentStep === 6 ? 'md:grid-cols-2 gap-x-5' : ''
                    } gap-y-0.5`}
                  >
                    {activeStepMeta.checks.map((c) => {
                      const checked = Boolean(board.checklist[c.id]);
                      return (
                        <button
                          key={c.id}
                          onClick={() => toggleCheck(c.id)}
                          className="w-full text-left px-2 py-2 rounded-lg flex items-start gap-2.5 cursor-pointer transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                        >
                          <span
                            className="mt-0.5 w-4 h-4 rounded-full flex items-center justify-center shrink-0 border transition-colors"
                            style={{
                              backgroundColor: checked ? '#10B981' : 'transparent',
                              borderColor: checked ? '#10B981' : 'var(--border-strong)',
                              color: '#fff',
                            }}
                          >
                            {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                          </span>
                          <span
                            className={`text-[13px] leading-snug transition-opacity ${
                              checked ? 'line-through opacity-45' : ''
                            }`}
                          >
                            {c.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* ===== OPTIONAL COLLAPSIBLE PROMPT PREVIEW ===== */}
                {showPromptPreview && (
                  <pre
                    className="p-3.5 rounded-xl text-xs leading-relaxed whitespace-pre-wrap break-words font-mono border select-text"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {stepAiPrompt}
                  </pre>
                )}
              </div>

              {/* ===== CLEAN BOTTOM ACTION DOCK ===== */}
              <div
                className="pt-4 border-t flex items-center justify-between gap-3 flex-wrap"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-center gap-1.5">
                  <button
                    disabled={board.currentStep <= 1}
                    onClick={() =>
                      updateBoard((prev) => ({ ...prev, currentStep: Math.max(1, prev.currentStep - 1) }))
                    }
                    className="h-8 px-2.5 rounded-lg text-xs font-medium border inline-flex items-center gap-1 cursor-pointer disabled:opacity-35"
                    style={{
                      backgroundColor: 'var(--bg-surface-strong)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>上一步</span>
                  </button>
                  <button
                    disabled={board.currentStep >= 7}
                    onClick={() =>
                      updateBoard((prev) => ({ ...prev, currentStep: Math.min(7, prev.currentStep + 1) }))
                    }
                    className="h-8 px-2.5 rounded-lg text-xs font-medium border inline-flex items-center gap-1 cursor-pointer disabled:opacity-35"
                    style={{
                      backgroundColor: 'var(--bg-surface-strong)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <span>下一步</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    onClick={() => setShowPromptPreview((v) => !v)}
                    className="h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer hover:opacity-80"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <span>{showPromptPreview ? '隐藏指令' : '预览指令'}</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform ${showPromptPreview ? 'rotate-180' : ''}`}
                    />
                  </button>

                  <button
                    onClick={() =>
                      copyText(
                        `step-ai-${board.currentStep}`,
                        stepAiPrompt,
                        `已复制第 ${board.currentStep} 步 AI 执行指令`
                      )
                    }
                    className="h-8 px-3.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 cursor-pointer hover:opacity-85"
                    style={{
                      backgroundColor: 'var(--bg-surface-strong)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {copiedKey === `step-ai-${board.currentStep}` ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Bot className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
                    )}
                    <span>{copiedKey === `step-ai-${board.currentStep}` ? '已复制给 AI' : '复制本步 AI 指令'}</span>
                  </button>

                  {activeStepMeta.gateKey && (
                    <button
                      onClick={() =>
                        toggleGate(
                          activeStepMeta.gateKey!,
                          !board.gates[activeStepMeta.gateKey!].approved
                        )
                      }
                      className="h-8 px-4 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-opacity hover:opacity-90"
                      style={
                        board.gates[activeStepMeta.gateKey].approved
                          ? {
                              backgroundColor: 'var(--pill-ok-bg)',
                              color: 'var(--pill-ok-text)',
                              border: '1px solid var(--pill-ok-border)',
                            }
                          : {
                              backgroundColor: '#2563EB',
                              color: '#FFFFFF',
                            }
                      }
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>
                        {board.gates[activeStepMeta.gateKey].approved
                          ? `已确认（${formatShortDate(board.gates[activeStepMeta.gateKey].approvedAt).slice(0, 5)}）`
                          : '确认通过本门禁'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
};
