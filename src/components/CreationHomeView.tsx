import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Bot,
  Box,
  CheckCircle2,
  Compass,
  Flame,
  FolderPlus,
  Gamepad2,
  Layers,
  LayoutGrid,
  Lightbulb,
  Loader2,
  Palette,
  Plus,
  RefreshCw,
  Rocket,
  Sparkles,
  TrendingUp,
  Wand2,
} from 'lucide-react';
import { LIFECYCLE_STAGES, STAGE_INDEX_MAP } from '../constants';
import {
  computeRisingMovers,
  computeTagInsights,
  fmtMonthDayTime,
  fmtRadarHeat,
  mergeRadarBoards,
} from '../radarAnalytics';
import {
  ProjectCardData,
  QuickFilterId,
  RadarCacheData,
  SopDraftSummary,
  SopLibraryData,
} from '../types';
import { formatShortDate, mediaUrl } from '../utils';

interface CreationHomeViewProps {
  projects: ProjectCardData[];
  globalNoteCount: number;
  onNavigateView: (view: QuickFilterId) => void;
  onOpenSopWithTarget: (opts: {
    draftId?: string | null;
    projectId?: string | null;
    step?: number | null;
    tab?: 'home' | 'library' | 'samples' | 'manual' | 'start';
  }) => void;
  onSelectProjectDetail: (id: string) => void;
  onAddRoot: () => Promise<void>;
}

const SEVEN_STEPS: {
  step: number;
  short: string;
  desc: string;
  badge: string;
  color: string;
}[] = [
  {
    step: 1,
    short: '找题材定方向',
    desc: '看 TapTap 热度榜与聚光灯黑马，借势构思差异化新点子',
    badge: '风向标',
    color: '#F97316',
  },
  {
    step: 2,
    short: '核心循环原型',
    desc: '先用白模或 2D 色块跑通核心手感，不提前浪费时间精绘',
    badge: '先好玩',
    color: '#2563EB',
  },
  {
    step: 3,
    short: '玩法试玩拍板',
    desc: '自己玩顺手、首分钟能懂爽点后再投入美术（门禁①）',
    badge: '门禁①',
    color: '#4F46E5',
  },
  {
    step: 4,
    short: '视觉与首局样板',
    desc: '挑 1 套 3D/2D UI 范式与商用字体，做出 1 段真画风样板',
    badge: '定基线',
    color: '#7C3AED',
  },
  {
    step: 5,
    short: '样板验收冻结',
    desc: '多比例与 60FPS 核验通过，冻结 Token 与规范（门禁②）',
    badge: '门禁②',
    color: '#0D9488',
  },
  {
    step: 6,
    short: '闭环开发防线',
    desc: '按体验闭环小步交付，落实防卡死、老档迁移与 OPT 广告',
    badge: '工程稳',
    color: '#0284C7',
  },
  {
    step: 7,
    short: 'QA 发版复盘',
    desc: '全量 QA 体检、头图文案、授权上传，上线看玩家评价迭代',
    badge: '门禁③',
    color: '#059669',
  },
];

const EMPTY_RADAR: RadarCacheData = {
  fetchedAt: null,
  boards: { hot: [], new: [], game_jam: [] },
  calendar: null,
  history: { hot: [], new: [], game_jam: [] },
  savedIdeas: [],
};

export const CreationHomeView: React.FC<CreationHomeViewProps> = ({
  projects,
  globalNoteCount,
  onNavigateView,
  onOpenSopWithTarget,
  onSelectProjectDetail,
  onAddRoot,
}) => {
  const [drafts, setDrafts] = useState<SopDraftSummary[]>([]);
  const [radar, setRadar] = useState<RadarCacheData>(EMPTY_RADAR);
  const [library, setLibrary] = useState<SopLibraryData | null>(null);
  const [fetchingRadar, setFetchingRadar] = useState(false);
  const [activeHoverStep, setActiveHoverStep] = useState<number>(1);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      window.gameHub.listSopDrafts().catch(() => []),
      window.gameHub.getCachedRadar().catch(() => EMPTY_RADAR),
      window.gameHub.getSopLibrary().catch(() => null),
    ]).then(([dList, rCache, lib]) => {
      if (!mounted) return;
      setDrafts(dList);
      setRadar(rCache);
      setLibrary(lib);
      if (dList.length > 0 && dList[0].currentStep >= 1 && dList[0].currentStep <= 7) {
        setActiveHoverStep(dList[0].currentStep);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  const activeProjects = useMemo(() => projects.filter((p) => !p.archived), [projects]);
  const mergedRadar = useMemo(() => mergeRadarBoards(radar.boards), [radar.boards]);
  const topMovers = useMemo(
    () => computeRisingMovers(radar, 'day', { limit: 4 }),
    [radar]
  );
  const topGenres = useMemo(
    () => computeTagInsights(mergedRadar).slice(0, 6),
    [mergedRadar]
  );

  const primaryDraft = drafts[0] || null;
  const primaryProject = activeProjects[0] || null;

  const installedSkillCount = useMemo(() => {
    if (!library?.bundledSkills) return 0;
    return library.bundledSkills.filter((sk) =>
      Object.values(sk.installedTargets || {}).some((st) => st === 'installed')
    ).length;
  }, [library]);

  const handleQuickFetchRadar = async () => {
    if (fetchingRadar) return;
    setFetchingRadar(true);
    try {
      const res = await window.gameHub.fetchRadar({ force: true });
      if (res.data) setRadar(res.data);
    } finally {
      setFetchingRadar(false);
    }
  };

  const handleStepClick = (step: number) => {
    if (step === 1) {
      onNavigateView('radar');
      return;
    }
    if (primaryDraft) {
      onOpenSopWithTarget({ draftId: primaryDraft.id, step, tab: 'home' });
    } else if (primaryProject) {
      onOpenSopWithTarget({ projectId: primaryProject.id, step, tab: 'home' });
    } else {
      onOpenSopWithTarget({ step, tab: 'home' });
    }
  };

  const hoveredStepMeta = SEVEN_STEPS[activeHoverStep - 1] || SEVEN_STEPS[0];

  return (
    <div className="max-w-[1340px] mx-auto px-6 py-5 space-y-5">
      {/* 1. Hero Creation Journey Card (7-Step Visual Roadmap) */}
      <section className="glass-card rounded-[24px] p-6 space-y-5 relative overflow-hidden">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="space-y-1.5 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <Sparkles className="w-3.5 h-3.5" />
              <span>独立游戏从零到上线 · 7 步实战陪跑</span>
            </div>
            <h2 className="text-[22px] sm:text-[24px] font-bold tracking-tight">
              一步步做出属于你自己的游戏
            </h2>
            <p className="text-[13px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              不用一上来就对着空文件夹发呆：先去「游戏风向标」看 TapTap 实时热榜找爆款题材，再跟着 7 步创作向导把原型、视觉、开发、QA 与发版逐关打通。
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap shrink-0">
            <button
              onClick={() => onNavigateView('radar')}
              className="h-10 px-4 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-2 cursor-pointer shadow-sm hover:opacity-92 transition-opacity"
              style={{
                background: 'linear-gradient(135deg, #F97316 0%, #EA580C 100%)',
              }}
            >
              <Compass className="w-4 h-4" />
              <span>第 1 步：去风向标找题材</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() =>
                primaryDraft
                  ? onOpenSopWithTarget({
                      draftId: primaryDraft.id,
                      step: primaryDraft.currentStep,
                      tab: 'home',
                    })
                  : onOpenSopWithTarget({ step: 1, tab: 'home' })
              }
              className="h-10 px-4 rounded-xl text-xs font-semibold border inline-flex items-center gap-2 cursor-pointer hover:border-blue-400 transition-colors"
              style={{
                backgroundColor: 'var(--bg-surface-strong)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <Rocket className="w-4 h-4 text-blue-600" />
              <span>
                {primaryDraft
                  ? `继续推进《${primaryDraft.name}》· 第 ${primaryDraft.currentStep} 步`
                  : '已有想法？直接新建游戏'}
              </span>
            </button>
          </div>
        </div>

        {/* 7-Step Horizontal Interactive Stepper */}
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            {SEVEN_STEPS.map((st) => {
              const isFocus = activeHoverStep === st.step;
              return (
                <button
                  key={st.step}
                  onMouseEnter={() => setActiveHoverStep(st.step)}
                  onClick={() => handleStepClick(st.step)}
                  className="p-3 rounded-2xl border text-left transition-all cursor-pointer group flex flex-col justify-between gap-2"
                  style={{
                    backgroundColor: isFocus ? 'var(--bg-surface-strong)' : 'var(--bg-elevated)',
                    borderColor: isFocus ? st.color : 'var(--border-subtle)',
                    boxShadow: isFocus ? 'var(--card-shadow)' : 'none',
                  }}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className="w-6 h-6 rounded-full text-[11px] font-bold text-white flex items-center justify-center shrink-0 tabular-nums"
                      style={{ backgroundColor: st.color }}
                    >
                      {st.step}
                    </span>
                    <span
                      className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      {st.badge}
                    </span>
                  </div>
                  <div className="text-[12.5px] font-bold leading-snug group-hover:text-blue-600 transition-colors">
                    {st.short}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Focused Step One-Line Guide */}
          <div
            className="px-4 py-2.5 rounded-xl border flex items-center justify-between gap-3 flex-wrap text-xs"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="px-2 py-0.5 rounded-md text-[11px] font-bold text-white shrink-0"
                style={{ backgroundColor: hoveredStepMeta.color }}
              >
                第 {hoveredStepMeta.step} 步
              </span>
              <span className="font-semibold shrink-0">{hoveredStepMeta.short}：</span>
              <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                {hoveredStepMeta.desc}
              </span>
            </div>
            <button
              onClick={() => handleStepClick(hoveredStepMeta.step)}
              className="text-blue-600 dark:text-blue-400 font-semibold inline-flex items-center gap-1 cursor-pointer hover:underline shrink-0"
            >
              <span>进入这一步</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* 2. Middle Split: Active Creations (Drafts & Projects) + Market Radar Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left 7 Cols: My Ongoing Creations (Drafts + Active Projects + Beginner Empty State) */}
        <section className="lg:col-span-7 glass-card rounded-2xl p-5 space-y-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Rocket className="w-4 h-4 text-blue-600" />
                <h3 className="text-[15px] font-bold">我的创作进行时</h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => onOpenSopWithTarget({ step: 1, tab: 'home' })}
                  className="h-7 px-2.5 rounded-lg text-xs font-medium border inline-flex items-center gap-1 cursor-pointer hover:border-blue-400"
                  style={{
                    backgroundColor: 'var(--bg-surface-strong)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>新建企划</span>
                </button>
                <button
                  onClick={() => onNavigateView('all')}
                  className="text-xs font-medium hover:underline cursor-pointer"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  全部游戏库 ({activeProjects.length}) →
                </button>
              </div>
            </div>

            {/* Ongoing Drafts */}
            {drafts.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  正在孵化的新游草案（尚未落盘目录）
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {drafts.slice(0, 4).map((d) => {
                    const pct = Math.min(100, Math.round((d.doneChecks / Math.max(1, d.totalChecks)) * 100));
                    return (
                      <button
                        key={d.id}
                        onClick={() =>
                          onOpenSopWithTarget({ draftId: d.id, step: d.currentStep, tab: 'home' })
                        }
                        className="p-3.5 rounded-xl border text-left transition-all cursor-pointer hover:border-blue-400 space-y-2"
                        style={{
                          backgroundColor: 'var(--bg-surface-strong)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[13.5px] font-bold truncate">{d.name}</div>
                            <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                              {d.genre || (d.dimension === '2d' ? '2D 平面新游' : '3D 立体新游')}
                            </div>
                          </div>
                          <span
                            className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold shrink-0"
                            style={{
                              backgroundColor:
                                d.dimension === '2d' ? 'rgba(16,185,129,0.12)' : 'rgba(37,99,235,0.12)',
                              color: d.dimension === '2d' ? '#059669' : '#2563EB',
                            }}
                          >
                            第 {d.currentStep}/7 步
                          </span>
                        </div>

                        <div className="space-y-1">
                          <div
                            className="h-1.5 rounded-full overflow-hidden"
                            style={{ backgroundColor: 'var(--bg-elevated)' }}
                          >
                            <div
                              className="h-full rounded-full"
                              style={{ width: `${Math.max(6, pct)}%`, backgroundColor: '#2563EB' }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                            <span>
                              {d.dimension === '2d' ? '2D 平面' : '3D 立体'} · 清单 {d.doneChecks}/{d.totalChecks}
                            </span>
                            <span>{formatShortDate(d.updatedAt)}</span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Active Local Projects */}
            {activeProjects.length > 0 ? (
              <div className="space-y-2">
                <div className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                  最近活跃的本地游戏项目
                </div>
                <div className="space-y-2">
                  {activeProjects.slice(0, 4).map((p) => {
                    const thumb = mediaUrl(p.coverPath);
                    const stageMeta = LIFECYCLE_STAGES[STAGE_INDEX_MAP[p.stage]];
                    return (
                      <div
                        key={p.id}
                        className="p-2.5 rounded-xl border flex items-center justify-between gap-3"
                        style={{
                          backgroundColor: 'var(--bg-surface-strong)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <button
                          onClick={() => onSelectProjectDetail(p.id)}
                          className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer group"
                        >
                          <div
                            className="w-10 h-10 rounded-xl overflow-hidden shrink-0 border flex items-center justify-center"
                            style={{
                              borderColor: 'var(--border-subtle)',
                              backgroundColor: 'var(--bg-elevated)',
                            }}
                          >
                            {thumb ? (
                              <img src={thumb} alt={p.name} className="w-full h-full object-cover" />
                            ) : (
                              <Gamepad2 className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-[13.5px] font-bold truncate group-hover:text-blue-600 transition-colors">
                                {p.name}
                              </span>
                              <span
                                className="px-1.5 py-0.5 rounded text-[10px] font-semibold shrink-0"
                                style={{
                                  backgroundColor: stageMeta.bgSoft,
                                  color: stageMeta.textColor,
                                }}
                              >
                                {stageMeta.label}
                              </span>
                            </div>
                            <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                              {p.displayVersion || '开发版'}
                              {p.git.dirtyCount > 0 ? ` · ${p.git.dirtyCount} 项未提交` : ' · 工作区干净'}
                              {p.taptapStats ? ` · TapTap 热度 ${fmtRadarHeat(p.taptapStats.heat)}` : ''}
                            </div>
                          </div>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => onOpenSopWithTarget({ projectId: p.id, tab: 'home' })}
                            className="h-7 px-2.5 rounded-lg text-[11px] font-semibold border cursor-pointer hover:border-blue-400 hover:text-blue-600"
                            style={{
                              backgroundColor: 'var(--bg-elevated)',
                              borderColor: 'var(--border-subtle)',
                            }}
                          >
                            7步推进
                          </button>
                          <button
                            onClick={() => onSelectProjectDetail(p.id)}
                            className="h-7 px-2.5 rounded-lg text-[11px] font-medium border cursor-pointer hover:opacity-80"
                            style={{
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            详情
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              /* Friendly First-Time Beginner Kickstart Card */
              <div
                className="p-4 rounded-2xl border space-y-3"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div className="text-sm font-bold">第一次用 GameHub 做游戏？3 步轻松起飞：</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <button
                    onClick={() => onNavigateView('radar')}
                    className="p-3 rounded-xl border text-left cursor-pointer hover:border-orange-400 space-y-1"
                    style={{
                      backgroundColor: 'var(--bg-surface-strong)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="font-bold text-orange-600">① 刷风向标选点子</div>
                    <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      看看 TapTap 聚光灯和制造榜现在什么最火，挑 1 个小而美的题材。
                    </p>
                  </button>
                  <button
                    onClick={() => onOpenSopWithTarget({ tab: 'start' })}
                    className="p-3 rounded-xl border text-left cursor-pointer hover:border-blue-400 space-y-1"
                    style={{
                      backgroundColor: 'var(--bg-surface-strong)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="font-bold text-blue-600">② 一键装好 AI 技能</div>
                    <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      把 4 套开发/QA 技能装进你的 AI 助手，防踩坑效率翻倍。
                    </p>
                  </button>
                  <button
                    onClick={onAddRoot}
                    className="p-3 rounded-xl border text-left cursor-pointer hover:border-emerald-400 space-y-1"
                    style={{
                      backgroundColor: 'var(--bg-surface-strong)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="font-bold text-emerald-600">③ 选个目录落盘开做</div>
                    <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      关联已有游戏目录，或在向导里一键新建首个游戏项目。
                    </p>
                  </button>
                </div>
              </div>
            )}
          </div>

          {activeProjects.length === 0 && (
            <div className="pt-2 flex items-center justify-end">
              <button
                onClick={onAddRoot}
                className="h-8 px-3 rounded-xl text-xs font-medium border inline-flex items-center gap-1.5 cursor-pointer hover:border-blue-400"
                style={{
                  backgroundColor: 'var(--bg-surface-strong)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <FolderPlus className="w-3.5 h-3.5 text-blue-600" />
                <span>导入已有本地游戏目录</span>
              </button>
            </div>
          )}
        </section>

        {/* Right 5 Cols: Today's Game Radar Snapshot Preview */}
        <section className="lg:col-span-5 glass-card rounded-2xl p-5 space-y-4 flex flex-col justify-between">
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Flame className="w-4 h-4 text-orange-500" />
                <h3 className="text-[15px] font-bold">今日游戏风向标速览</h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  disabled={fetchingRadar}
                  onClick={handleQuickFetchRadar}
                  title="立即刷新 TapTap 风向标"
                  className="w-7 h-7 rounded-lg border inline-flex items-center justify-center cursor-pointer hover:border-orange-400 disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-surface-strong)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {fetchingRadar ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-orange-500" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  onClick={() => onNavigateView('radar')}
                  className="text-xs font-semibold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
                >
                  完整榜单 →
                </button>
              </div>
            </div>

            {mergedRadar.length === 0 ? (
              <div
                className="p-6 rounded-2xl border border-dashed text-center space-y-3"
                style={{ borderColor: 'var(--border-strong)' }}
              >
                <Compass className="w-8 h-8 mx-auto text-orange-500 opacity-85" />
                <div className="text-xs font-semibold">尚未同步今日 TapTap 热度榜</div>
                <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  免登录一键拉取热门榜、新品榜、聚光灯榜与今日上新，帮你发现最新流行题材与黑马玩法。
                </p>
                <button
                  disabled={fetchingRadar}
                  onClick={handleQuickFetchRadar}
                  className="h-8 px-4 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  style={{ backgroundColor: '#EA580C' }}
                >
                  {fetchingRadar ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>{fetchingRadar ? '拉取中...' : '立即拉取今日风向标'}</span>
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  <span>同步于 {fmtMonthDayTime(radar.fetchedAt)}</span>
                  <span>
                    在榜 {mergedRadar.length} 款 · 今日上新 {radar.calendar?.items.length || 0} 款
                  </span>
                </div>

                {/* Top Hot Genre Chips */}
                {topGenres.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {topGenres.map((t) => (
                      <button
                        key={t.tag}
                        onClick={() => onNavigateView('radar')}
                        className="px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer hover:border-orange-400 transition-colors"
                        style={{
                          backgroundColor: 'var(--bg-surface-strong)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <span className="font-semibold">{t.tag}</span>
                        <span className="ml-1 opacity-60">{t.count}</span>
                      </button>
                    ))}
                  </div>
                )}

                {/* Top 4 Movers / Dark Horses */}
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold flex items-center gap-1" style={{ color: 'var(--text-muted)' }}>
                    <TrendingUp className="w-3 h-3 text-rose-500" />
                    <span>{topMovers.hasRealDelta ? '今日飙升黑马' : '独立创作高潜力参考'}</span>
                  </div>
                  {topMovers.items.map(({ game, reason }) => (
                    <button
                      key={game.id}
                      onClick={() => onNavigateView('radar')}
                      className="w-full p-2.5 rounded-xl border text-left flex items-center justify-between gap-2.5 cursor-pointer hover:border-orange-400 transition-colors"
                      style={{
                        backgroundColor: 'var(--bg-surface-strong)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold truncate">{game.title}</span>
                          <span
                            className="px-1.5 py-0.2 rounded text-[9.5px] font-semibold shrink-0"
                            style={{
                              backgroundColor: 'var(--pill-warn-bg)',
                              color: 'var(--pill-warn-text)',
                            }}
                          >
                            {reason}
                          </span>
                        </div>
                        <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                          {game.recText || game.tags.slice(0, 3).join(' / ')}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-xs font-bold tabular-nums">{fmtRadarHeat(game.hits)}</div>
                        <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                          {game.score ? `${game.score}分` : '热度'}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <button
            onClick={() => onNavigateView('radar')}
            className="w-full h-9 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer hover:border-blue-400 hover:text-blue-600 transition-colors"
            style={{
              backgroundColor: 'var(--bg-surface-strong)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <Wand2 className="w-3.5 h-3.5 text-indigo-600" />
            <span>
              打开风向标构思我的新游戏
              {radar.savedIdeas.length > 0 ? `（已有 ${radar.savedIdeas.length} 个提案）` : ''}
            </span>
          </button>
        </section>
      </div>

      {/* 3. Bottom Creator Toolbox Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          {
            title: '3D / 2D UI 范式与字体',
            desc: `${library?.resources.filter((r) => r.kind === 'paradigm').length || 16} 套纯中文实图范式 + ${
              library?.fontInstalledCount || 0
            }/${library?.fontTotalCount || 8} 款商用字体`,
            icon: <Palette className="w-4 h-4 text-violet-600" />,
            action: () => onOpenSopWithTarget({ tab: 'library' }),
          },
          {
            title: 'AI 协作技能套件',
            desc: `已安装 ${installedSkillCount}/${library?.bundledSkills.length || 4} 套（开发 SOP / QA / 运营 / 诊断）`,
            icon: <Bot className="w-4 h-4 text-blue-600" />,
            action: () => onOpenSopWithTarget({ tab: 'start' }),
          },
          {
            title: '灵感随手记 & 全局待办',
            desc: `已收藏 ${globalNoteCount} 条灵感点子，随时一键转入项目待办`,
            icon: <Lightbulb className="w-4 h-4 text-amber-500" />,
            action: () => onNavigateView('board'),
          },
          {
            title: '全部本地游戏库',
            desc: `共 ${activeProjects.length} 款活跃项目 · Git 演进树、构建打卡与评价雷达`,
            icon: <LayoutGrid className="w-4 h-4 text-emerald-600" />,
            action: () => onNavigateView('all'),
          },
        ].map((card) => (
          <button
            key={card.title}
            onClick={card.action}
            className="glass-card-interactive rounded-2xl p-4 text-left cursor-pointer flex items-start gap-3"
          >
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border"
              style={{
                backgroundColor: 'var(--bg-surface-strong)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {card.icon}
            </div>
            <div className="min-w-0">
              <div className="text-[13px] font-bold truncate">{card.title}</div>
              <div className="text-[11.5px] mt-0.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {card.desc}
              </div>
            </div>
          </button>
        ))}
      </section>
    </div>
  );
};
