import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Bookmark,
  Bot,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Copy,
  ExternalLink,
  Flame,
  Gamepad2,
  Layers,
  Lightbulb,
  Loader2,
  Plus,
  Radar,
  RefreshCw,
  Rocket,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  TrendingUp,
  Wand2,
  X,
} from 'lucide-react';
import {
  MAKER_TAG,
  RADAR_BOARDS,
  RADAR_BOARD_LABEL_MAP,
  RADAR_PERIOD_LABELS,
  buildDraftBoardFromIdea,
  buildDraftBoardFromReferenceGame,
  buildExternalIdeaPrompt,
  buildTrendSummaryText,
  computeMomentum,
  computeRisingMovers,
  computeTagInsights,
  computeTagPairs,
  fmtClock,
  fmtMonthDayTime,
  fmtRadarHeat,
  getCompetitorDimMeta,
  getSaturationMeta,
  mergeRadarBoards,
  radarGameToRef,
} from '../radarAnalytics';
import {
  AiReasoningEffort,
  AppSettings,
  RadarBoardKey,
  RadarBrainstormProgress,
  RadarCacheData,
  RadarCalendarItem,
  RadarCompetitorItem,
  RadarFetchProgress,
  RadarGameItem,
  RadarPeriodId,
  RadarSaturationCheck,
  RadarThemeIdea,
  SopGameDimension,
  SopInspirationRef,
  SopProjectBoard,
} from '../types';

type RadarTabId = 'insights' | 'hot' | 'new' | 'game_jam' | 'maker' | 'today' | 'ideas';

interface GameRadarViewProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onOpenSettings: () => void;
  onStartDraftFromBoard: (board: SopProjectBoard) => Promise<void>;
  onSaveGlobalIdeaNote: (text: string) => Promise<void>;
}

const SparklineSvg: React.FC<{ series: number[]; up: boolean; width?: number; height?: number }> = ({
  series,
  up,
  width = 58,
  height = 18,
}) => {
  if (!series || series.length < 2) {
    return (
      <span className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
        —
      </span>
    );
  }
  const pad = 2;
  const min = Math.min(...series);
  const max = Math.max(...series);
  const span = max - min || 1;
  const pts = series.map((v, i) => {
    const x = pad + (i * (width - pad * 2)) / (series.length - 1);
    const y = height - pad - ((v - min) / span) * (height - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const stroke = up ? '#EF4444' : '#10B981';
  const fill = up ? 'rgba(239,68,68,0.14)' : 'rgba(16,185,129,0.14)';
  const area = `${pad.toFixed(1)},${(height - pad).toFixed(1)} ${pts.join(' ')} ${(width - pad).toFixed(1)},${(height - pad).toFixed(1)}`;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="shrink-0">
      <polygon points={area} fill={fill} />
      <polyline
        points={pts.join(' ')}
        fill="none"
        stroke={stroke}
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};

const GameIcon: React.FC<{ src?: string; size?: number; alt?: string }> = ({
  src,
  size = 40,
  alt = '',
}) => {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div
        className="rounded-xl shrink-0 flex items-center justify-center border"
        style={{
          width: size,
          height: size,
          backgroundColor: 'var(--bg-elevated)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-muted)',
        }}
      >
        <Gamepad2 style={{ width: size * 0.45, height: size * 0.45 }} />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      onError={() => setFailed(true)}
      className="rounded-xl shrink-0 object-cover border"
      style={{
        width: size,
        height: size,
        borderColor: 'var(--border-subtle)',
        backgroundColor: 'var(--bg-elevated)',
      }}
    />
  );
};

const EMPTY_CACHE: RadarCacheData = {
  fetchedAt: null,
  boards: { hot: [], new: [], game_jam: [] },
  calendar: null,
  history: { hot: [], new: [], game_jam: [] },
  savedIdeas: [],
};

export const GameRadarView: React.FC<GameRadarViewProps> = ({
  settings,
  onUpdateSettings,
  onOpenSettings,
  onStartDraftFromBoard,
  onSaveGlobalIdeaNote,
}) => {
  const [cache, setCache] = useState<RadarCacheData>(EMPTY_CACHE);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<RadarFetchProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; tone?: 'ok' | 'warn' } | null>(null);

  const [activeTab, setActiveTab] = useState<RadarTabId>('insights');
  const [period, setPeriod] = useState<RadarPeriodId>('day');
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [onlyMiniApp, setOnlyMiniApp] = useState(false);
  const [insightScope, setInsightScope] = useState<'all' | 'maker' | 'game_jam' | 'miniapp'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Calendar filters & pagination
  const [calTypeFilter, setCalTypeFilter] = useState<'all' | 'launch' | 'test' | 'reserve'>('all');
  const [calSourceFilter, setCalSourceFilter] = useState<'all' | 'maker' | 'other'>('all');
  const [showAllCalendar, setShowAllCalendar] = useState(false);

  // Expanded game detail & double-click adoption lock
  const [expandedGameId, setExpandedGameId] = useState<string | null>(null);
  const [adoptingKey, setAdoptingKey] = useState<string | null>(null);

  // Ideation Workshop (Inspiration Basket + Dual-Track Prompt/AI Brainstorm)
  const [workshopOpen, setWorkshopOpen] = useState(false);
  const [basket, setBasket] = useState<SopInspirationRef[]>([]);
  const [focusTags, setFocusTags] = useState<string[]>([]);
  const [dimPref, setDimPref] = useState<'auto' | '2d' | '3d'>('auto');
  const [orientPref, setOrientPref] = useState<'auto' | 'landscape' | 'portrait'>('auto');
  const [scopePref, setScopePref] = useState<'2weeks' | '1month'>('2weeks');
  const [effortPref, setEffortPref] = useState<AiReasoningEffort>(
    settings.ai?.reasoningEffort || 'low'
  );
  const [userHint, setUserHint] = useState('');
  const [autoCheckTapTap, setAutoCheckTapTap] = useState(true);
  const [autoExcludeSaturated, setAutoExcludeSaturated] = useState(true);
  const [excludeTopics, setExcludeTopics] = useState<string[]>([]);
  const [brainstorming, setBrainstorming] = useState(false);
  const [brainstormProgress, setBrainstormProgress] = useState<RadarBrainstormProgress | null>(null);
  const [brainstormError, setBrainstormError] = useState<string | null>(null);
  const [latestIdeas, setLatestIdeas] = useState<RadarThemeIdea[]>([]);
  const [excludedIdeas, setExcludedIdeas] = useState<RadarThemeIdea[]>([]);
  const [showExcludedDrawer, setShowExcludedDrawer] = useState(false);
  const [expandedIdeaCompIds, setExpandedIdeaCompIds] = useState<Record<string, boolean>>({});
  const [checkingIdeaId, setCheckingIdeaId] = useState<string | null>(null);
  const [showPromptPreview, setShowPromptPreview] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  // Instant TapTap Full-Site Topic Saturation Checker
  const [quickCheckOpen, setQuickCheckOpen] = useState(false);
  const [quickCheckInput, setQuickCheckInput] = useState('');
  const [quickCheckDim, setQuickCheckDim] = useState<SopGameDimension>('3d');
  const [quickChecking, setQuickChecking] = useState(false);
  const [quickCheckResult, setQuickCheckResult] = useState<RadarSaturationCheck | null>(null);
  const [quickCheckError, setQuickCheckError] = useState<string | null>(null);

  const showToast = (text: string, tone: 'ok' | 'warn' = 'ok') => {
    setToast({ text, tone });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3200);
  };

  const handleFetch = async (force = false) => {
    if (loading) return;
    setLoading(true);
    setErrorMsg(null);
    setProgress({ phase: 'hot', current: 0, total: 150, label: '正在连接 TapTap 公开热度榜...' });
    try {
      const res = await window.gameHub.fetchRadar({ force });
      if (res.data) {
        setCache(res.data);
      }
      if (!res.ok && res.error) {
        setErrorMsg(res.error);
      } else if (res.rateLimited && res.error) {
        setErrorMsg(res.error);
      } else if (force && res.skipped) {
        showToast('刚刚已同步过最新榜单，请间隔 15 秒后再刷新以保护 IP', 'warn');
      } else if (force && !res.skipped) {
        showToast('已刷新 TapTap 三榜与今日上新日历，并记录本轮热度快照');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || '拉取风向标失败');
    } finally {
      setLoading(false);
      setProgress(null);
    }
  };

  useEffect(() => {
    let mounted = true;
    const unsub = window.gameHub.onRadarProgress((p) => {
      if (mounted) setProgress(p);
    });
    const unsubBrainstorm = window.gameHub.onRadarBrainstormProgress((p) => {
      if (mounted) setBrainstormProgress(p);
    });
    window.gameHub.getCachedRadar().then((cached) => {
      if (!mounted) return;
      setCache(cached);
      const hasData =
        cached.boards.hot.length > 0 ||
        cached.boards.new.length > 0 ||
        cached.boards.game_jam.length > 0;
      const ageMs = cached.fetchedAt ? Date.now() - new Date(cached.fetchedAt).getTime() : Infinity;
      // On-demand refresh if no cache yet or stale (>= 20 min)
      if (!hasData || ageMs >= 20 * 60 * 1000) {
        handleFetch(false);
      }
    });
    return () => {
      mounted = false;
      unsub();
      unsubBrainstorm();
    };
  }, []);

  const mergedAll = useMemo(() => mergeRadarBoards(cache.boards), [cache.boards]);
  const makerList = useMemo(
    () => mergedAll.filter((g) => g.isMaker).sort((a, b) => b.hits - a.hits),
    [mergedAll]
  );
  const miniAppCount = useMemo(() => mergedAll.filter((g) => g.isMiniApp).length, [mergedAll]);

  const scopedInsightItems = useMemo(() => {
    if (insightScope === 'maker') return makerList;
    if (insightScope === 'game_jam') {
      return (cache.boards.game_jam || []).map((g) => ({ ...g, boards: ['game_jam' as RadarBoardKey] }));
    }
    if (insightScope === 'miniapp') return mergedAll.filter((g) => g.isMiniApp);
    return mergedAll;
  }, [insightScope, makerList, cache.boards.game_jam, mergedAll]);

  const tagInsights = useMemo(
    () => computeTagInsights(scopedInsightItems).slice(0, 12),
    [scopedInsightItems]
  );
  const tagPairs = useMemo(() => computeTagPairs(scopedInsightItems, 8), [scopedInsightItems]);

  const risingData = useMemo(
    () =>
      computeRisingMovers(cache, period, {
        tag: selectedTag || undefined,
        onlyMiniApp,
        onlyMaker: insightScope === 'maker',
        limit: 8,
      }),
    [cache, period, selectedTag, onlyMiniApp, insightScope]
  );

  // Popular filter chips across all boards
  const filterTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const g of mergedAll) {
      for (const t of g.tags) {
        if (t) counts.set(t, (counts.get(t) || 0) + 1);
      }
    }
    const allSorted = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([t]) => t);
    const priority = [MAKER_TAG, '模拟经营', '休闲', '放置', '策略', '角色扮演', '动作', '沙盒', '塔防', '卡牌', '肉鸽'];
    const head = priority.filter((t) => counts.has(t));
    const rest = allSorted.filter((t) => !head.includes(t)).slice(0, 10);
    return ['', ...head, ...rest];
  }, [mergedAll]);

  const activeBoardRows = useMemo(() => {
    let source: RadarGameItem[] = [];
    if (activeTab === 'hot' || activeTab === 'new' || activeTab === 'game_jam') {
      source = cache.boards[activeTab] || [];
    } else if (activeTab === 'maker') {
      source = makerList.map((g, idx) => ({ ...g, rank: idx + 1 }));
    }
    const q = searchQuery.trim().toLowerCase();
    return source.filter((g) => {
      if (selectedTag && !g.tags.includes(selectedTag)) return false;
      if (onlyMiniApp && !g.isMiniApp) return false;
      if (q) {
        const hay = `${g.title} ${g.id} ${g.tags.join(' ')} ${g.recText || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activeTab, cache.boards, makerList, selectedTag, onlyMiniApp, searchQuery]);

  const insightSearchRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || activeTab !== 'insights') return [];
    return mergedAll
      .filter((g) => {
        if (onlyMiniApp && !g.isMiniApp) return false;
        const hay = `${g.title} ${g.id} ${g.tags.join(' ')} ${g.recText || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => b.hits - a.hits)
      .slice(0, 20);
  }, [activeTab, mergedAll, searchQuery, onlyMiniApp]);

  const calendarFiltered = useMemo(() => {
    const items = cache.calendar?.items || [];
    const isTest = (t: string) => t.includes('测试');
    const q = searchQuery.trim().toLowerCase();
    return items
      .filter((it) => {
        if (calTypeFilter === 'launch' && it.type !== '首发') return false;
        if (calTypeFilter === 'test' && !isTest(it.type)) return false;
        if (calTypeFilter === 'reserve' && it.type !== '新游预约') return false;
        if (calSourceFilter === 'maker' && !it.isMaker) return false;
        if (calSourceFilter === 'other' && it.isMaker) return false;
        if (q) {
          const hay = `${it.title} ${it.id} ${it.tags.join(' ')} ${it.devs.join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const rankOf = (t: string) => (t === '首发' ? 0 : isTest(t) ? 1 : 2);
        return rankOf(a.type) - rankOf(b.type) || b.reserve - a.reserve;
      });
  }, [cache.calendar, calTypeFilter, calSourceFilter, searchQuery]);

  const calCounts = useMemo(() => {
    const items = cache.calendar?.items || [];
    const isTest = (t: string) => t.includes('测试');
    const maker = items.filter((x) => x.isMaker).length;
    return {
      all: items.length,
      launch: items.filter((x) => x.type === '首发').length,
      test: items.filter((x) => isTest(x.type)).length,
      reserve: items.filter((x) => x.type === '新游预约').length,
      maker,
      other: items.length - maker,
    };
  }, [cache.calendar]);

  const toggleInBasket = (game: RadarGameItem) => {
    setBasket((prev) => {
      if (prev.some((x) => x.appId === game.id)) {
        return prev.filter((x) => x.appId !== game.id);
      }
      if (prev.length >= 5) {
        showToast('灵感篮最多同时放 5 款对标游戏，先移除 1 款再加吧', 'warn');
        return prev;
      }
      showToast(`已将《${game.title}》加入灵感篮`);
      return [...prev, radarGameToRef(game)];
    });
  };

  const addCalItemToBasket = (item: RadarCalendarItem) => {
    setBasket((prev) => {
      if (prev.some((x) => x.appId === item.id)) {
        return prev.filter((x) => x.appId !== item.id);
      }
      if (prev.length >= 5) {
        showToast('灵感篮最多同时放 5 款对标游戏', 'warn');
        return prev;
      }
      showToast(`已将今日${item.type}《${item.title}》加入灵感篮`);
      return [
        ...prev,
        {
          appId: item.id,
          title: item.title,
          icon: item.icon,
          boardLabel: `今日${item.type}`,
          hits: item.reserve,
          score: item.score,
          tags: item.tags.slice(0, 5),
        },
      ];
    });
  };

  const openWorkshopWithFormula = (tags: string[], sampleGames: RadarGameItem[]) => {
    setFocusTags(tags);
    const refs = sampleGames.slice(0, 3).map(radarGameToRef);
    setBasket(refs);
    setWorkshopOpen(true);
    showToast(`已载入「${tags.join(' + ')}」公式与 ${refs.length} 款代表作，随时开脑洞！`);
  };

  const brainstormRequestPayload = useMemo(
    () => ({
      references: basket,
      focusTags,
      trendSummary: buildTrendSummaryText(cache),
      dimensionPref: dimPref,
      orientationPref: orientPref,
      scopePref,
      userIdeaHint: userHint.trim() || undefined,
      reasoningEffort: effortPref,
      autoCheckTapTap,
      autoExcludeSaturated: autoCheckTapTap && autoExcludeSaturated,
      excludeTopics: excludeTopics.length > 0 ? excludeTopics : undefined,
    }),
    [
      basket,
      focusTags,
      cache,
      dimPref,
      orientPref,
      scopePref,
      userHint,
      effortPref,
      autoCheckTapTap,
      autoExcludeSaturated,
      excludeTopics,
    ]
  );

  const externalPromptText = useMemo(
    () => buildExternalIdeaPrompt(brainstormRequestPayload, cache),
    [brainstormRequestPayload, cache]
  );

  const aiConfigured = Boolean(
    settings.ai?.baseUrl?.trim() &&
      settings.ai?.model?.trim() &&
      (settings.ai?.apiKey?.trim() ||
        /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(settings.ai?.baseUrl?.trim() || ''))
  );

  const handleCopyExternalPrompt = () => {
    navigator.clipboard?.writeText(externalPromptText);
    setCopiedPrompt(true);
    showToast('已复制题材策划提示词！可直接粘贴给 Antigravity / Cursor / Claude');
    setTimeout(() => setCopiedPrompt(false), 1800);
  };

  const handleRunAiBrainstorm = async (overrideExcludeTopics?: string[]) => {
    if (brainstorming) return;
    setBrainstorming(true);
    setBrainstormError(null);
    setBrainstormProgress({
      stage: 'generating',
      message: 'AI 正在结合热榜风向构思新题材...',
    });
    try {
      const payload = overrideExcludeTopics
        ? {
            ...brainstormRequestPayload,
            excludeTopics: overrideExcludeTopics.length > 0 ? overrideExcludeTopics : undefined,
          }
        : brainstormRequestPayload;
      const res = await window.gameHub.brainstormRadarIdeas(payload);
      if (res.ok && res.ideas && res.ideas.length > 0) {
        setLatestIdeas(res.ideas);
        setExcludedIdeas(res.excludedIdeas || []);
        setShowExcludedDrawer(false);
        const updatedCache = await window.gameHub.getCachedRadar();
        setCache(updatedCache);
        const blockedNum = res.excludedIdeas?.length || 0;
        const regenNum = res.regeneratedCount || 0;
        const extraHint =
          blockedNum > 0
            ? `，已自动拦截 ${blockedNum} 个撞车红海${regenNum > 0 ? `并补构思 ${regenNum} 个蓝海/跨维新题` : ''}`
            : '';
        showToast(
          `AI 已为你构思 ${res.ideas.length} 个新游戏题材${extraHint}${
            res.durationMs ? `（${(res.durationMs / 1000).toFixed(1)}s）` : ''
          }`
        );
      } else {
        setBrainstormError(res.error || 'AI 构思失败');
      }
    } finally {
      setBrainstorming(false);
      setBrainstormProgress(null);
    }
  };

  const extractIdeaKeywords = (idea: RadarThemeIdea): string[] => {
    if (idea.searchKeywords && idea.searchKeywords.length > 0) {
      return idea.searchKeywords.slice(0, 2);
    }
    // For legacy saved ideas without AI-generated searchKeywords, extract the cleanest core subject
    const rawParts = idea.title
      .replace(/[《》「」【】]/g, ' ')
      .split(/[：:·\-—！!？?\s]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2 && s.length <= 10);
    // Prefer the most descriptive 3~6 char phrase over short exclamations like "手别抖"
    const primary =
      rawParts.find((p) => p.length >= 4 && !/^[a-z0-9]/i.test(p)) ||
      rawParts.find((p) => p.length >= 3) ||
      rawParts[0] ||
      idea.title.slice(0, 6);
    const cleaned = primary
      .replace(/(拆迁队|大作战|大冒险|总动员|模拟器|小游戏|阿姨|师傅|老板|人生)$/g, '')
      .trim();
    const out: string[] = [];
    if (cleaned.length >= 2) out.push(cleaned.slice(0, 5));
    if (primary.length >= 2 && !out.includes(primary) && out.length < 2) {
      out.push(primary.slice(0, 5));
    }
    return out.length > 0 ? out.slice(0, 2) : [idea.title.slice(0, 4)];
  };

  const openQuickCheckWithIdea = (idea: RadarThemeIdea) => {
    const kws = extractIdeaKeywords(idea);
    setQuickCheckInput(kws.join(', '));
    setQuickCheckDim(idea.dimension);
    setQuickCheckOpen(true);
    setWorkshopOpen(true);
    setQuickCheckResult(null);
    setQuickCheckError(null);
    showToast(`已将《${idea.title}》的查重词带入查重雷达，可微调关键词后复核`);
  };

  const handleRecheckIdea = async (idea: RadarThemeIdea) => {
    if (checkingIdeaId) return;
    setCheckingIdeaId(idea.id);
    try {
      const keywords = extractIdeaKeywords(idea);
      const res = await window.gameHub.checkRadarTopicSaturation({
        keywords,
        targetDimension: idea.dimension,
        ideaId: idea.id,
      });
      if (res.ok && res.check) {
        const sat = res.check;
        setLatestIdeas((prev) => prev.map((it) => (it.id === idea.id ? { ...it, saturation: sat } : it)));
        setCache((prev) => ({
          ...prev,
          savedIdeas: prev.savedIdeas.map((it) => (it.id === idea.id ? { ...it, saturation: sat } : it)),
        }));
        if (sat.competitors.length > 0) {
          setExpandedIdeaCompIds((prev) => ({ ...prev, [idea.id]: true }));
        }
        const meta = getSaturationMeta(sat.verdict, idea.dimension);
        showToast(
          `《${idea.title}》查重结果：${meta.shortLabel}（查出 ${sat.totalMatched} 款相近游戏）`,
          sat.verdict === 'red_ocean' ? 'warn' : 'ok'
        );
      } else {
        showToast(res.error || 'TapTap 全站查重失败，请稍后重试', 'warn');
      }
    } finally {
      setCheckingIdeaId(null);
    }
  };

  const handleExcludeIdeaAndRegenerate = async (idea: RadarThemeIdea) => {
    const label = `${idea.title}${
      idea.searchKeywords && idea.searchKeywords.length > 0 ? `(${idea.searchKeywords[0]})` : ''
    }`;
    const nextExcludes = Array.from(new Set([...excludeTopics, label])).slice(-12);
    setExcludeTopics(nextExcludes);
    setWorkshopOpen(true);
    if (aiConfigured && !brainstorming) {
      showToast(`已将《${idea.title}》加入排除清单，正在为你重新构思蓝海新题...`);
      await handleRunAiBrainstorm(nextExcludes);
    } else {
      showToast(`已将《${idea.title}》加入排除清单，已自动同步到免 Key 提示词与下次 AI 构思`);
    }
  };

  const handleRunQuickTopicCheck = async () => {
    const raw = quickCheckInput.trim();
    if (!raw || quickChecking) return;
    const keywords = raw
      .split(/[,，、/|；;\s]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2)
      .slice(0, 2);
    if (keywords.length === 0) {
      setQuickCheckError('请至少输入 2 个字的题材关键词（如：食堂打饭、地铁安检、古籍修复）');
      return;
    }
    setQuickChecking(true);
    setQuickCheckError(null);
    try {
      const res = await window.gameHub.checkRadarTopicSaturation({
        keywords,
        targetDimension: quickCheckDim,
      });
      if (res.ok && res.check) {
        setQuickCheckResult(res.check);
      } else {
        setQuickCheckError(res.error || 'TapTap 全站查重失败');
      }
    } finally {
      setQuickChecking(false);
    }
  };

  const handleDeleteSavedIdea = async (ideaId: string) => {
    const next = await window.gameHub.deleteRadarIdea(ideaId);
    setCache((prev) => ({ ...prev, savedIdeas: next }));
    setLatestIdeas((prev) => prev.filter((i) => i.id !== ideaId));
    showToast('已移除该题材提案');
  };

  const handleAdoptIdea = async (idea: RadarThemeIdea) => {
    if (adoptingKey) return;
    setAdoptingKey(`idea:${idea.id}`);
    try {
      const draftBoard = buildDraftBoardFromIdea(idea);
      await onStartDraftFromBoard(draftBoard);
    } finally {
      setAdoptingKey(null);
    }
  };

  const handleStartFromGame = async (game: RadarGameItem) => {
    if (adoptingKey) return;
    setAdoptingKey(`game:${game.id}`);
    try {
      const draftBoard = buildDraftBoardFromReferenceGame(game, basket);
      await onStartDraftFromBoard(draftBoard);
    } finally {
      setAdoptingKey(null);
    }
  };

  const handleSaveGameToGlobalNotes = async (game: RadarGameItem) => {
    const noteText = `【风向标对标】《${game.title}》（${RADAR_BOARD_LABEL_MAP[game.board]} #${game.rank}，热度 ${fmtRadarHeat(
      game.hits
    )}${game.score ? `，评分 ${game.score}` : ''}）· 标签：${game.tags.slice(0, 4).join('/')}${
      game.recText ? ` · 卖点：${game.recText}` : ''
    }`;
    await onSaveGlobalIdeaNote(noteText);
    showToast(`已将《${game.title}》存入全局灵感箱`);
  };

  const snapshotCount = Math.max(
    cache.history.hot?.length || 0,
    cache.history.new?.length || 0,
    cache.history.game_jam?.length || 0
  );

  const tabs: { id: RadarTabId; label: string; badge?: number | string }[] = [
    { id: 'insights', label: '题材洞察 & 飙升' },
    { id: 'hot', label: '热门榜', badge: cache.boards.hot.length || undefined },
    { id: 'new', label: '新品榜', badge: cache.boards.new.length || undefined },
    { id: 'game_jam', label: '聚光灯创意', badge: cache.boards.game_jam.length || undefined },
    { id: 'maker', label: 'TapTap 制造', badge: makerList.length || undefined },
    { id: 'today', label: '今日上新', badge: calCounts.all || undefined },
    { id: 'ideas', label: '我的题材库', badge: cache.savedIdeas.length || undefined },
  ];

  const renderCompetitorList = (competitors: RadarCompetitorItem[], compact = false) => {
    if (!competitors || competitors.length === 0) return null;
    return (
      <div className="space-y-1.5">
        {competitors.map((c) => {
          const dimMeta = getCompetitorDimMeta(c.detectedDimension);
          return (
            <div
              key={c.id}
              className={`rounded-lg border flex items-center gap-2.5 ${compact ? 'px-2 py-1.5' : 'px-2.5 py-2'}`}
              style={{
                backgroundColor: 'var(--bg-surface-strong)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <GameIcon src={c.icon} size={compact ? 28 : 34} alt={c.title} />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-semibold truncate max-w-[180px]">{c.title}</span>
                  <span
                    className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                    style={{ backgroundColor: dimMeta.bg, color: dimMeta.text }}
                    title={c.dimensionEvidence || '未在标题/标签/简介中明确标注 2D 或 3D'}
                  >
                    {dimMeta.label}
                  </span>
                  {c.isMaker && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                      TapTap制造
                    </span>
                  )}
                  {c.isMiniApp && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-500/12 text-blue-700 dark:text-blue-300">
                      即玩
                    </span>
                  )}
                </div>
                <div className="text-[10.5px] truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  热度 {fmtRadarHeat(c.hits)}
                  {c.fans > 0 ? ` · 粉丝 ${fmtRadarHeat(c.fans)}` : ''}
                  {c.score ? ` · 评分 ${c.score}` : ''}
                  {c.dimensionEvidence ? ` · ${c.dimensionEvidence}` : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => window.gameHub.openExternal(c.storeUrl)}
                title="打开 TapTap 商店页查看真实画面与维度"
                className="h-6 px-2 rounded-md border text-[10.5px] font-medium inline-flex items-center gap-1 cursor-pointer shrink-0 hover:border-blue-400"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <ExternalLink className="w-3 h-3" />
                <span>查看</span>
              </button>
            </div>
          );
        })}
      </div>
    );
  };

  const renderIdeaCard = (idea: RadarThemeIdea) => {
    const is2d = idea.dimension === '2d';
    const orientLabel = idea.orientation === 'portrait' ? '竖屏 9:16' : '横屏 16:9';
    const sat = idea.saturation;
    const satMeta = getSaturationMeta(sat?.verdict, idea.dimension);
    const compsOpen = Boolean(expandedIdeaCompIds[idea.id]);
    const isCheckingThis = checkingIdeaId === idea.id;
    const targetDimText = is2d ? '2D' : '3D';
    const otherDimText = is2d ? '3D' : '2D';

    return (
      <div
        key={idea.id}
        className="glass-card rounded-2xl p-4 flex flex-col justify-between gap-3.5 border"
        style={{
          borderColor:
            sat?.verdict === 'red_ocean'
              ? 'rgba(239,68,68,0.4)'
              : sat?.verdict === 'dimension_gap'
              ? 'rgba(124,58,237,0.38)'
              : sat?.verdict === 'blue_ocean'
              ? 'rgba(16,185,129,0.35)'
              : 'var(--border-subtle)',
        }}
      >
        <div className="space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-[15px] font-bold tracking-tight">{idea.title}</h4>
                <span
                  className="px-2 py-0.5 rounded-md text-[10.5px] font-semibold"
                  style={{
                    backgroundColor: is2d ? 'rgba(16,185,129,0.12)' : 'rgba(37,99,235,0.12)',
                    color: is2d ? '#059669' : '#2563EB',
                  }}
                >
                  {is2d ? '2D 平面' : '3D 立体'} · {orientLabel}
                </span>
              </div>
              {idea.tagline && (
                <p className="text-xs mt-1 font-medium" style={{ color: 'var(--accent-primary)' }}>
                  “{idea.tagline}”
                </p>
              )}
            </div>
            <button
              onClick={() => handleDeleteSavedIdea(idea.id)}
              title="删除该提案"
              className="w-7 h-7 rounded-lg inline-flex items-center justify-center opacity-50 hover:opacity-100 cursor-pointer shrink-0"
              style={{ color: 'var(--text-muted)' }}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* TapTap Full-Site Saturation & 2D/3D Gap Report Banner */}
          {sat && sat.verdict !== 'unchecked' ? (
            <div
              className="rounded-xl p-2.5 border space-y-2"
              style={{
                backgroundColor: satMeta.bg,
                borderColor: satMeta.border,
              }}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 text-[11.5px] font-bold" style={{ color: satMeta.text }}>
                  {sat.verdict === 'red_ocean' ? (
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{satMeta.label}</span>
                </div>
                <div className="flex items-center gap-1.5 text-[10.5px] flex-wrap" style={{ color: 'var(--text-secondary)' }}>
                  <span>
                    同维{targetDimText}: <strong>{sat.sameDimCount}</strong>
                  </span>
                  <span>·</span>
                  <span>
                    异维{otherDimText}: <strong>{sat.otherDimCount}</strong>
                  </span>
                  {sat.unknownDimCount > 0 && (
                    <>
                      <span>·</span>
                      <span>
                        未标: <strong>{sat.unknownDimCount}</strong>
                      </span>
                    </>
                  )}
                  {sat.makerCount > 0 && (
                    <>
                      <span>·</span>
                      <span>
                        制造: <strong>{sat.makerCount}</strong>
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {sat.summary}
                {sat.keywords.length > 0 && (
                  <span className="ml-1 text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                    （查重词：{sat.keywords.join(' / ')}
                    <button
                      type="button"
                      onClick={() => openQuickCheckWithIdea(idea)}
                      className="ml-1 text-violet-600 dark:text-violet-400 hover:underline cursor-pointer font-medium"
                    >
                      换词查
                    </button>
                    ）
                  </span>
                )}
              </div>

              {sat.competitors.length > 0 && (
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedIdeaCompIds((prev) => ({ ...prev, [idea.id]: !prev[idea.id] }))
                    }
                    className="text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer hover:underline"
                    style={{ color: satMeta.text }}
                  >
                    {compsOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    <span>
                      {compsOpen
                        ? '收起 TapTap 竞品列表'
                        : `展开查看 TapTap 搜出的 ${sat.competitors.length} 款相近竞品（含 2D/3D 识别）`}
                    </span>
                  </button>
                  {compsOpen && renderCompetitorList(sat.competitors, true)}
                </div>
              )}
            </div>
          ) : (
            <div
              className="rounded-xl px-2.5 py-2 border flex items-center justify-between gap-2 text-[11px]"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              <span>尚未核查 TapTap 全站同款与 2D/3D 竞争情况</span>
              <button
                type="button"
                disabled={checkingIdeaId !== null}
                onClick={() => handleRecheckIdea(idea)}
                className="font-semibold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                {isCheckingThis ? <Loader2 className="w-3 h-3 animate-spin" /> : <Radar className="w-3 h-3" />}
                <span>{isCheckingThis ? '查重中...' : '1 秒全站查重'}</span>
              </button>
            </div>
          )}

          {idea.genreTags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {idea.genreTags.map((t) => (
                <span
                  key={t}
                  className="px-2 py-0.5 rounded-md text-[10.5px] font-medium border"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  {t}
                </span>
              ))}
            </div>
          )}

          <div className="space-y-1.5 text-xs leading-relaxed">
            <div
              className="p-2.5 rounded-xl border"
              style={{
                backgroundColor: 'var(--bg-surface-strong)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <span className="font-semibold text-[11px] block mb-0.5" style={{ color: 'var(--text-primary)' }}>
                核心玩法循环
              </span>
              <span style={{ color: 'var(--text-secondary)' }}>{idea.coreLoop}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {idea.marketHook && (
                <div
                  className="p-2 rounded-xl border"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <span className="font-semibold text-[10.5px] block mb-0.5 text-orange-600 dark:text-orange-400">
                    借势风向
                  </span>
                  <span className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                    {idea.marketHook}
                  </span>
                </div>
              )}
              {idea.twist && (
                <div
                  className="p-2 rounded-xl border"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <span className="font-semibold text-[10.5px] block mb-0.5 text-indigo-600 dark:text-indigo-400">
                    差异化微创新
                  </span>
                  <span className="text-[11.5px]" style={{ color: 'var(--text-secondary)' }}>
                    {idea.twist}
                  </span>
                </div>
              )}
            </div>

            {idea.outOfScope && (
              <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                <strong style={{ color: 'var(--text-secondary)' }}>首版砍范围：</strong>
                {idea.outOfScope}
              </div>
            )}
            {idea.riskNote && (
              <div className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                <strong className="text-amber-600 dark:text-amber-400">避坑提醒：</strong>
                {idea.riskNote}
              </div>
            )}
          </div>
        </div>

        <div
          className="pt-2.5 border-t flex items-center justify-between gap-2 flex-wrap"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="text-[10.5px] truncate max-w-[220px]" style={{ color: 'var(--text-muted)' }}>
            {idea.inspiredBy.length > 0
              ? `参考：${idea.inspiredBy.map((x) => `《${x.title}》`).join('、')}`
              : fmtMonthDayTime(idea.createdAt)}
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              disabled={checkingIdeaId !== null}
              onClick={() => handleRecheckIdea(idea)}
              title="立即联网检索 TapTap 全站竞品并识别 2D/3D 维度"
              className="h-7 px-2 rounded-lg text-[11px] font-medium border inline-flex items-center gap-1 cursor-pointer hover:border-blue-400 disabled:opacity-50"
              style={{
                backgroundColor: 'var(--bg-surface-strong)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              {isCheckingThis ? <Loader2 className="w-3 h-3 animate-spin" /> : <Radar className="w-3 h-3" />}
              <span>{sat && sat.verdict !== 'unchecked' ? '重查' : '查重'}</span>
            </button>
            {(sat?.verdict === 'red_ocean' || sat?.verdict === 'moderate') && (
              <button
                type="button"
                disabled={brainstorming}
                onClick={() => handleExcludeIdeaAndRegenerate(idea)}
                title="把该题材加入排除清单，并换一批蓝海/跨维新点子"
                className="h-7 px-2 rounded-lg text-[11px] font-medium border inline-flex items-center gap-1 cursor-pointer hover:border-rose-400 text-rose-600 dark:text-rose-400 disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--bg-surface-strong)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <Ban className="w-3 h-3" />
                <span>避开换新题</span>
              </button>
            )}
            <button
              onClick={async () => {
                await onSaveGlobalIdeaNote(
                  `【新题材提案】《${idea.title}》（${idea.genreTags.join('/')}）— ${idea.coreLoop}`
                );
                showToast(`已将《${idea.title}》收藏到全局灵感箱`);
              }}
              className="h-7 px-2.5 rounded-lg text-[11.5px] font-medium border inline-flex items-center gap-1 cursor-pointer hover:opacity-85"
              style={{
                backgroundColor: 'var(--bg-surface-strong)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              <Bookmark className="w-3 h-3" />
              <span>存灵感</span>
            </button>
            <button
              disabled={adoptingKey !== null}
              onClick={() => handleAdoptIdea(idea)}
              className="h-7 px-3 rounded-lg text-[11.5px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer hover:opacity-90 disabled:opacity-60"
              style={{ backgroundColor: '#2563EB' }}
            >
              {adoptingKey === `idea:${idea.id}` ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Rocket className="w-3 h-3" />
              )}
              <span>{adoptingKey === `idea:${idea.id}` ? '创建草案中...' : '采纳并开始做游戏'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  };

  const renderGameRow = (game: RadarGameItem, boardKey: RadarBoardKey) => {
    const m = computeMomentum(cache.history, boardKey, game);
    const st = m[period];
    const inBasket = basket.some((x) => x.appId === game.id);
    const expanded = expandedGameId === `${boardKey}:${game.id}`;
    const pct = st.pct;
    const isUp = pct !== null && pct > 0.05;
    const isDown = pct !== null && pct < -0.05;
    const deltaLabel =
      pct === null
        ? m.series.length > 1
          ? '记录中'
          : '首点'
        : `${st.approx && st.baseAt ? `自${fmtClock(st.baseAt)}` : RADAR_PERIOD_LABELS[period]} ${
            Math.abs(pct) < 0.05 ? '持平' : `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`
          }`;

    return (
      <div
        key={`${boardKey}:${game.id}`}
        className="rounded-xl border transition-all overflow-hidden"
        style={{
          backgroundColor: expanded ? 'var(--bg-surface-strong)' : 'var(--bg-surface)',
          borderColor: inBasket ? 'var(--accent-primary)' : 'var(--border-subtle)',
        }}
      >
        <div
          onClick={() => setExpandedGameId(expanded ? null : `${boardKey}:${game.id}`)}
          className="px-3.5 py-2.5 flex items-center gap-3 cursor-pointer hover:bg-white/25 dark:hover:bg-white/5 transition-colors"
        >
          {/* Rank */}
          <div className="w-9 shrink-0 text-center">
            <div
              className="text-sm font-bold tabular-nums leading-tight"
              style={{
                color:
                  game.rank <= 3
                    ? '#EA580C'
                    : game.rank <= 10
                    ? 'var(--accent-primary)'
                    : 'var(--text-secondary)',
              }}
            >
              {game.rank}
            </div>
            {m.rankDelta !== null && m.rankDelta !== 0 ? (
              <div
                className={`text-[10px] font-mono font-semibold ${
                  m.rankDelta > 0 ? 'text-rose-500' : 'text-emerald-600'
                }`}
              >
                {m.rankDelta > 0 ? `↑${m.rankDelta}` : `↓${Math.abs(m.rankDelta)}`}
              </div>
            ) : m.isNew ? (
              <div className="text-[9.5px] font-bold text-orange-500">NEW</div>
            ) : null}
          </div>

          <GameIcon src={game.icon} size={42} alt={game.title} />

          {/* Main Info */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[13.5px] font-semibold truncate max-w-[260px]">
                {game.title}
              </span>
              {game.isMaker && (
                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                  TapTap制造
                </span>
              )}
              {game.isMiniApp && (
                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-500/12 text-blue-700 dark:text-blue-300">
                  即玩小游戏
                </span>
              )}
              {game.labels.slice(0, 2).map((lb) => (
                <span
                  key={lb}
                  className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                  style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
                >
                  {lb}
                </span>
              ))}
            </div>

            {game.recText ? (
              <div className="text-[11.5px] truncate mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                “{game.recText}”
              </div>
            ) : null}

            <div className="flex items-center gap-2 flex-wrap mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              <span className="inline-flex items-center gap-0.5">
                <Star className="w-3 h-3 text-amber-500" />
                {game.score || '—'}
              </span>
              <span>评价 {fmtRadarHeat(game.reviews)}</span>
              <span>粉丝 {fmtRadarHeat(game.fans)}</span>
              {game.tags.length > 0 && (
                <span className="truncate max-w-[260px]">
                  · {game.tags.filter((t) => t !== MAKER_TAG).slice(0, 4).join(' / ')}
                </span>
              )}
            </div>
          </div>

          {/* Heat + Delta + Sparkline */}
          <div className="text-right shrink-0 flex items-center gap-3">
            <div>
              <div className="text-[13.5px] font-bold tabular-nums">{fmtRadarHeat(game.hits)}</div>
              <div
                className="text-[10.5px] font-medium tabular-nums"
                style={{
                  color: isUp ? '#EF4444' : isDown ? '#10B981' : 'var(--text-muted)',
                }}
              >
                {deltaLabel}
              </div>
            </div>
            <div className="hidden sm:block">
              <SparklineSvg series={m.series} up={isUp} />
            </div>
          </div>

          {/* Quick Add to Inspiration Basket */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleInBasket(game);
            }}
            title={inBasket ? '从灵感篮移出' : '加入灵感篮用于构思新题材'}
            className="h-7 px-2.5 rounded-lg text-[11px] font-medium border inline-flex items-center gap-1 cursor-pointer shrink-0 transition-all"
            style={
              inBasket
                ? {
                    backgroundColor: '#2563EB',
                    borderColor: '#2563EB',
                    color: '#FFFFFF',
                  }
                : {
                    backgroundColor: 'var(--bg-surface-strong)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)',
                  }
            }
          >
            {inBasket ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
            <span>{inBasket ? '已选对标' : '选对标'}</span>
          </button>
        </div>

        {/* Inline Expanded Breakdown Drawer */}
        {expanded && (
          <div
            className="px-4 py-3.5 border-t space-y-3"
            style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-elevated)' }}
          >
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5 text-xs">
              {[
                { k: '当前热度', v: fmtRadarHeat(game.hits) },
                {
                  k: '1小时涨幅',
                  v: m.h1.pct === null ? '记录中' : `${m.h1.pct > 0 ? '+' : ''}${m.h1.pct.toFixed(1)}%`,
                  tone: m.h1.pct,
                },
                {
                  k: '今日涨幅',
                  v: m.day.pct === null ? '记录中' : `${m.day.pct > 0 ? '+' : ''}${m.day.pct.toFixed(1)}%`,
                  tone: m.day.pct,
                },
                {
                  k: '本周涨幅',
                  v: m.week.pct === null ? '记录中' : `${m.week.pct > 0 ? '+' : ''}${m.week.pct.toFixed(1)}%`,
                  tone: m.week.pct,
                },
                { k: 'TapTap 评分', v: game.score || '暂无' },
                { k: '粉丝 / 评价', v: `${fmtRadarHeat(game.fans)} / ${fmtRadarHeat(game.reviews)}` },
              ].map((cell) => (
                <div
                  key={cell.k}
                  className="p-2 rounded-xl border"
                  style={{
                    backgroundColor: 'var(--bg-surface-strong)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                    {cell.k}
                  </div>
                  <div
                    className="text-xs font-bold tabular-nums mt-0.5"
                    style={{
                      color:
                        cell.tone != null && cell.tone > 0.05
                          ? '#EF4444'
                          : cell.tone != null && cell.tone < -0.05
                          ? '#10B981'
                          : 'var(--text-primary)',
                    }}
                  >
                    {cell.v}
                  </div>
                </div>
              ))}
            </div>

            {/* Trend Detail Chart (shown cleanly once >= 2 snapshots exist) */}
            {m.seriesWithTs.length >= 2 ? (
              (() => {
                const pts = m.seriesWithTs;
                const vals = pts.map((p) => p.hits);
                const minV = Math.min(...vals);
                const maxV = Math.max(...vals);
                const spanV = maxV - minV || 1;
                const w = 520;
                const h = 74;
                const pad = 6;
                const coords = pts.map((p, idx) => {
                  const x = pad + (idx * (w - pad * 2)) / (pts.length - 1);
                  const y = h - pad - ((p.hits - minV) / spanV) * (h - pad * 2);
                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                });
                const upTrend = vals[vals.length - 1] >= vals[0];
                const stroke = upTrend ? '#EF4444' : '#10B981';
                const fill = upTrend ? 'rgba(239,68,68,0.12)' : 'rgba(16,185,129,0.12)';
                const area = `${pad},${h - pad} ${coords.join(' ')} ${w - pad},${h - pad}`;
                return (
                  <div
                    className="p-3 rounded-xl border space-y-1.5"
                    style={{
                      backgroundColor: 'var(--bg-surface-strong)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      <span>本地热度走势（共 {pts.length} 个快照点）</span>
                      <span>
                        区间 {fmtRadarHeat(minV)} ~ {fmtRadarHeat(maxV)}
                      </span>
                    </div>
                    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[74px]" preserveAspectRatio="none">
                      <polygon points={area} fill={fill} />
                      <polyline
                        points={coords.join(' ')}
                        fill="none"
                        stroke={stroke}
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <div className="flex items-center justify-between text-[10.5px] font-mono" style={{ color: 'var(--text-muted)' }}>
                      <span>{fmtMonthDayTime(pts[0].ts)}</span>
                      <span>{fmtMonthDayTime(pts[pts.length - 1].ts)}</span>
                    </div>
                  </div>
                );
              })()
            ) : (
              <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                走势曲线：当前已记录第 1 个基准点（间隔 ≥5 分钟再次刷新或开启顶栏「自动记点」后自动绘制热度折线与涨跌幅）。
              </div>
            )}

            {game.description && (
              <div className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                <strong style={{ color: 'var(--text-primary)' }}>玩法简介：</strong>
                {game.description}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
              <div className="flex flex-wrap gap-1.5">
                {game.tags.map((t) => (
                  <button
                    key={t}
                    onClick={() => setSelectedTag(t === selectedTag ? '' : t)}
                    className="px-2 py-0.5 rounded-md text-[10.5px] font-medium border cursor-pointer hover:border-blue-400"
                    style={{
                      backgroundColor: 'var(--bg-surface-strong)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    #{t}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  onClick={() => window.gameHub.openExternal(game.storeUrl)}
                  className="h-7 px-2.5 rounded-lg text-[11.5px] font-medium border inline-flex items-center gap-1 cursor-pointer hover:opacity-85"
                  style={{
                    backgroundColor: 'var(--bg-surface-strong)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <ExternalLink className="w-3 h-3" />
                  <span>TapTap 商店页</span>
                </button>
                <button
                  onClick={() => handleSaveGameToGlobalNotes(game)}
                  className="h-7 px-2.5 rounded-lg text-[11.5px] font-medium border inline-flex items-center gap-1 cursor-pointer hover:opacity-85"
                  style={{
                    backgroundColor: 'var(--bg-surface-strong)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <Bookmark className="w-3 h-3" />
                  <span>存灵感箱</span>
                </button>
                <button
                  onClick={() => {
                    if (!inBasket) toggleInBasket(game);
                    setWorkshopOpen(true);
                  }}
                  className="h-7 px-2.5 rounded-lg text-[11.5px] font-medium border inline-flex items-center gap-1 cursor-pointer hover:border-indigo-400 text-indigo-600 dark:text-indigo-400"
                  style={{
                    backgroundColor: 'var(--bg-surface-strong)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  <Wand2 className="w-3 h-3" />
                  <span>用它构思新题材</span>
                </button>
                <button
                  disabled={adoptingKey !== null}
                  onClick={() => handleStartFromGame(game)}
                  className="h-7 px-3 rounded-lg text-[11.5px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer hover:opacity-90 disabled:opacity-60"
                  style={{ backgroundColor: '#2563EB' }}
                >
                  {adoptingKey === `game:${game.id}` ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Rocket className="w-3 h-3" />
                  )}
                  <span>{adoptingKey === `game:${game.id}` ? '创建中...' : '以此对标直接立项'}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="max-w-[1360px] mx-auto px-6 py-5 space-y-4">
      {/* Toast Notification */}
      {toast && (
        <div
          className="fixed bottom-5 right-6 z-50 px-4 py-2.5 rounded-xl border text-xs font-medium shadow-lg flex items-center gap-2"
          style={{
            backgroundColor: 'var(--bg-surface-strong)',
            borderColor: toast.tone === 'warn' ? 'var(--pill-warn-border)' : 'var(--pill-ok-border)',
            color: toast.tone === 'warn' ? 'var(--pill-warn-text)' : 'var(--pill-ok-text)',
          }}
        >
          {toast.tone === 'warn' ? <AlertTriangle className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Top Hero Header & Controls */}
      <div className="glass-card rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center bg-gradient-to-br from-orange-500 to-rose-500 text-white shadow-sm shrink-0">
              <Compass className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-[16px] font-bold tracking-tight">游戏风向标 · 找题材与灵感工坊</h2>
                <span
                  className="px-2 py-0.5 rounded-md text-[10.5px] font-medium border"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-muted)',
                  }}
                >
                  TapTap 公开热榜 · 免登录
                </span>
              </div>
              <div className="text-xs mt-0.5 flex items-center gap-2.5 flex-wrap" style={{ color: 'var(--text-muted)' }}>
                {loading && progress ? (
                  <span className="text-blue-600 dark:text-blue-400 font-medium inline-flex items-center gap-1.5">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    {progress.label}
                  </span>
                ) : (
                  <>
                    <span>最近同步：{fmtMonthDayTime(cache.fetchedAt)}</span>
                    <span>· 本地走势点：{snapshotCount} 次</span>
                    <span>· 已收集 {mergedAll.length} 款去重在榜游戏</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Period Switcher */}
            <div
              className="inline-flex p-0.5 rounded-xl border text-[11.5px]"
              style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
            >
              {(['h1', 'day', 'week'] as RadarPeriodId[]).map((p) => (
                <button
                  key={p}
                  onClick={() => setPeriod(p)}
                  className="h-7 px-2.5 rounded-lg font-medium cursor-pointer transition-all"
                  style={{
                    backgroundColor: period === p ? 'var(--bg-surface-strong)' : 'transparent',
                    color: period === p ? 'var(--accent-primary)' : 'var(--text-muted)',
                  }}
                >
                  {RADAR_PERIOD_LABELS[p]}涨幅
                </button>
              ))}
            </div>

            {/* Auto 20m Snapshot Quick Toggle */}
            <button
              onClick={() => {
                const next = !settings.autoRecordRadarEvery20m;
                onUpdateSettings({ autoRecordRadarEvery20m: next });
                showToast(
                  next
                    ? '已开启每 20 分钟自动记录热度快照（运行期间持续积累 7 天曲线）'
                    : '已关闭自动定时记点，将仅在你手动刷新或打开页面超时后更新'
                );
              }}
              title="软件运行期间每 20 分钟自动记录热度快照，用于生成 1 小时 / 今日 / 本周飙升曲线"
              className="h-8 px-2.5 rounded-xl border text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-all"
              style={
                settings.autoRecordRadarEvery20m
                  ? {
                      backgroundColor: 'var(--pill-ok-bg)',
                      borderColor: 'var(--pill-ok-border)',
                      color: 'var(--pill-ok-text)',
                    }
                  : {
                      backgroundColor: 'var(--bg-surface-strong)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }
              }
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{settings.autoRecordRadarEvery20m ? '自动记点：开' : '自动记点：关'}</span>
            </button>

            {/* Quick Topic Saturation Checker Shortcut */}
            <button
              onClick={() => {
                setWorkshopOpen(true);
                setQuickCheckOpen((v) => (workshopOpen ? !v : true));
              }}
              title="1 秒查遍 TapTap 全站，判断某个题材是蓝海空缺、2D→3D 跨维机会还是已撞车红海"
              className="h-8 px-2.5 rounded-xl border text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-all hover:border-violet-400"
              style={
                workshopOpen && quickCheckOpen
                  ? {
                      backgroundColor: 'rgba(124,58,237,0.12)',
                      borderColor: 'rgba(124,58,237,0.45)',
                      color: '#7C3AED',
                    }
                  : {
                      backgroundColor: 'var(--bg-surface-strong)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }
              }
            >
              <Radar className="w-3.5 h-3.5" />
              <span>查重雷达</span>
            </button>

            {/* Open Ideation Workshop Button */}
            <button
              onClick={() => setWorkshopOpen((v) => !v)}
              className="h-8 px-3 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer hover:opacity-92 shadow-xs"
              style={{
                background: 'linear-gradient(135deg, #2563EB 0%, #6366F1 100%)',
              }}
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>新题材构思工坊</span>
              {basket.length > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-white/25 font-bold">
                  {basket.length}
                </span>
              )}
              {workshopOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            {/* Refresh Button */}
            <button
              disabled={loading}
              onClick={() => handleFetch(true)}
              className="h-8 px-3 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer hover:border-blue-400 disabled:opacity-60"
              style={{
                backgroundColor: 'var(--bg-surface-strong)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-blue-600' : ''}`} />
              <span>{loading ? '同步中...' : '刷新榜单'}</span>
            </button>
          </div>
        </div>

        {/* Warning / Error Banner */}
        {(errorMsg || (cache.warnings && cache.warnings.length > 0)) && (
          <div
            className="px-3 py-2 rounded-xl border text-xs flex items-center gap-2"
            style={{
              backgroundColor: 'var(--pill-warn-bg)',
              borderColor: 'var(--pill-warn-border)',
              color: 'var(--pill-warn-text)',
            }}
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="flex-1">{errorMsg || cache.warnings?.[0]}</span>
          </div>
        )}

        {/* Segmented Sub-tabs + Search + MiniApp filter */}
        <div className="flex items-center justify-between gap-3 flex-wrap pt-1">
          <nav
            className="inline-flex items-center flex-wrap p-1 rounded-xl border gap-0.5"
            style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
          >
            {tabs.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => setActiveTab(t.id)}
                  className="px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer transition-all whitespace-nowrap"
                  style={
                    active
                      ? {
                          backgroundColor: 'var(--bg-surface-strong)',
                          color: 'var(--text-primary)',
                          boxShadow: 'var(--card-shadow)',
                          fontWeight: 600,
                        }
                      : { color: 'var(--text-secondary)' }
                  }
                >
                  <span>{t.label}</span>
                  {t.badge !== undefined && (
                    <span
                      className="text-[10px] font-mono px-1.5 py-0.2 rounded-md"
                      style={{
                        backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                        color: active ? 'var(--accent-primary)' : 'var(--text-muted)',
                      }}
                    >
                      {t.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {activeTab !== 'ideas' && (
            <div className="flex items-center gap-2 flex-wrap">
              {activeTab !== 'today' && (
                <button
                  onClick={() => setOnlyMiniApp((v) => !v)}
                  className="h-8 px-2.5 rounded-xl border text-[11.5px] font-medium cursor-pointer transition-all"
                  style={
                    onlyMiniApp
                      ? {
                          backgroundColor: 'var(--accent-soft)',
                          borderColor: 'var(--accent-primary)',
                          color: 'var(--accent-primary)',
                        }
                      : {
                          backgroundColor: 'var(--bg-surface-strong)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-secondary)',
                        }
                  }
                >
                  仅看即玩小游戏 ({miniAppCount})
                </button>
              )}

              <div className="relative w-52">
                <Search
                  className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: 'var(--text-muted)' }}
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜游戏名 / 标签 / AppID..."
                  className="w-full h-8 pl-8 pr-7 rounded-xl text-xs border outline-none"
                  style={{
                    backgroundColor: 'var(--bg-surface-strong)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)',
                  }}
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Collapsible Dual-Track Ideation Workshop */}
      {workshopOpen && (
        <div
          className="glass-card rounded-2xl p-5 space-y-4 border"
          style={{ borderColor: 'var(--accent-primary)' }}
        >
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-600" />
                <h3 className="text-[15px] font-bold">新题材构思工坊（双轨：AI 一键构思 + 免 Key 提示词）</h3>
              </div>
              <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                在下方榜单勾选 1~5 款感兴趣的游戏作为参考（也可不选，直接基于全站热榜风向），按你的 2D/3D 偏好一键生成可落地的新游戏立项提案。
              </p>
            </div>
            <button
              onClick={() => setWorkshopOpen(false)}
              className="w-7 h-7 rounded-lg inline-flex items-center justify-center cursor-pointer hover:opacity-75"
              style={{ color: 'var(--text-muted)' }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Selected Reference Games Basket */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                灵感篮对标游戏（{basket.length}/5）
              </span>
              {(basket.length > 0 || focusTags.length > 0) && (
                <button
                  onClick={() => {
                    setBasket([]);
                    setFocusTags([]);
                  }}
                  className="text-[11px] hover:underline cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  清空已选
                </button>
              )}
            </div>

            {basket.length === 0 && focusTags.length === 0 ? (
              <div
                className="px-3.5 py-2.5 rounded-xl border border-dashed text-xs"
                style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}
              >
                当前未指定单款游戏：将自动结合下方 TapTap 热门赛道、聚光灯创意与 TapTap 制造爆款大盘为你发散新题材。你也可以随时在榜单里点「+ 选对标」。
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {focusTags.map((ft) => (
                  <span
                    key={`ft-${ft}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-orange-500/12 text-orange-700 dark:text-orange-300"
                  >
                    <span>赛道：{ft}</span>
                    <button
                      onClick={() => setFocusTags((prev) => prev.filter((x) => x !== ft))}
                      className="cursor-pointer hover:opacity-75"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
                {basket.map((ref) => (
                  <span
                    key={ref.appId}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border"
                    style={{
                      backgroundColor: 'var(--bg-surface-strong)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <span className="font-semibold">《{ref.title}》</span>
                    {ref.boardLabel && (
                      <span className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                        {ref.boardLabel}
                      </span>
                    )}
                    <button
                      onClick={() => setBasket((prev) => prev.filter((x) => x.appId !== ref.appId))}
                      className="cursor-pointer hover:text-rose-500"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Creator Constraints Row */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <div className="md:col-span-3 space-y-1">
              <label className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                维度偏好
              </label>
              <div
                className="grid grid-cols-3 p-0.5 rounded-lg border text-xs"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                {(
                  [
                    { id: 'auto', label: '不限' },
                    { id: '3d', label: '3D 立体' },
                    { id: '2d', label: '2D 平面' },
                  ] as const
                ).map((o) => (
                  <button
                    key={o.id}
                    onClick={() => setDimPref(o.id)}
                    className="h-7 rounded-md font-medium cursor-pointer"
                    style={{
                      backgroundColor: dimPref === o.id ? 'var(--bg-surface-strong)' : 'transparent',
                      color: dimPref === o.id ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="md:col-span-3 space-y-1">
              <label className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                屏幕方向
              </label>
              <div
                className="grid grid-cols-3 p-0.5 rounded-lg border text-xs"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                {(
                  [
                    { id: 'auto', label: '不限' },
                    { id: 'landscape', label: '横屏' },
                    { id: 'portrait', label: '竖屏' },
                  ] as const
                ).map((o) => (
                  <button
                    key={o.id}
                    onClick={() => setOrientPref(o.id)}
                    className="h-7 rounded-md font-medium cursor-pointer"
                    style={{
                      backgroundColor: orientPref === o.id ? 'var(--bg-surface-strong)' : 'transparent',
                      color: orientPref === o.id ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="md:col-span-3 space-y-1">
              <label className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                目标研发体量
              </label>
              <div
                className="grid grid-cols-2 p-0.5 rounded-lg border text-xs"
                style={{ backgroundColor: 'var(--bg-elevated)', borderColor: 'var(--border-subtle)' }}
              >
                {(
                  [
                    { id: '2weeks', label: '2周轻量 MVP' },
                    { id: '1month', label: '1个月精品' },
                  ] as const
                ).map((o) => (
                  <button
                    key={o.id}
                    onClick={() => setScopePref(o.id)}
                    className="h-7 rounded-md font-medium cursor-pointer"
                    style={{
                      backgroundColor: scopePref === o.id ? 'var(--bg-surface-strong)' : 'transparent',
                      color: scopePref === o.id ? 'var(--text-primary)' : 'var(--text-muted)',
                    }}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="md:col-span-3 space-y-1">
              <label className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                内置 AI 思考档位
              </label>
              <select
                value={effortPref}
                onChange={(e) => setEffortPref(e.target.value as AiReasoningEffort)}
                className="w-full h-8 px-2.5 rounded-lg text-xs border outline-none cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-surface-strong)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="none">极速（关闭思考，3~6秒）</option>
                <option value="low">轻度思考（推荐）</option>
                <option value="high">深度思考（创意更细）</option>
              </select>
            </div>
          </div>

          {/* Optional Custom Hint Input */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <input
              type="text"
              value={userHint}
              onChange={(e) => setUserHint(e.target.value)}
              placeholder="可选：补充你的个人脑洞或限制（例：我想做夜市摆摊 / 我喜欢轻松治愈无战斗 / 不要复杂背包）"
              className="flex-1 min-w-[260px] h-9 px-3.5 rounded-xl text-xs border outline-none"
              style={{
                backgroundColor: 'var(--bg-surface-strong)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            />

            <button
              onClick={handleCopyExternalPrompt}
              className="h-9 px-3.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer hover:border-blue-400"
              style={{
                backgroundColor: 'var(--bg-surface-strong)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {copiedPrompt ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedPrompt ? '已复制策划提示词' : '免 Key 复制给外部 AI'}</span>
            </button>

            <button
              onClick={() => setShowPromptPreview((v) => !v)}
              className="h-9 px-2.5 rounded-xl border text-xs font-medium cursor-pointer hover:opacity-85"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              {showPromptPreview ? '收起预览' : '看提示词'}
            </button>

            <button
              disabled={brainstorming}
              onClick={aiConfigured ? () => handleRunAiBrainstorm() : onOpenSettings}
              className="h-9 px-4 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer hover:opacity-92 disabled:opacity-60"
              style={{ backgroundColor: aiConfigured ? '#2563EB' : '#64748B' }}
            >
              {brainstorming ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Bot className="w-3.5 h-3.5" />
              )}
              <span>
                {brainstorming
                  ? brainstormProgress?.stage === 'checking'
                    ? `TapTap 全站查重中 (${brainstormProgress.current || 1}/${brainstormProgress.total || 4})...`
                    : brainstormProgress?.stage === 'regenerating'
                    ? '拦截撞车，补构思蓝海新题...'
                    : 'AI 构思中...'
                  : aiConfigured
                  ? 'AI 一键构思 3~4 个新题材'
                  : '去配置 AI Key（或点左侧免 Key 复制）'}
              </span>
            </button>
          </div>

          {/* Anti-Collision Controls + Excluded Topics + Quick Topic Saturation Checker Toggle */}
          <div
            className="p-3 rounded-xl border space-y-2.5"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="flex items-center justify-between gap-3 flex-wrap text-xs">
              <div className="flex items-center gap-4 flex-wrap">
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoCheckTapTap}
                    onChange={(e) => setAutoCheckTapTap(e.target.checked)}
                    className="rounded accent-blue-600 cursor-pointer"
                  />
                  <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                    TapTap 全站实时查重（辨别 2D / 3D 竞品）
                  </span>
                </label>

                <label
                  className={`inline-flex items-center gap-1.5 select-none ${
                    autoCheckTapTap ? 'cursor-pointer' : 'opacity-45 cursor-not-allowed'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={!autoCheckTapTap}
                    checked={autoCheckTapTap && autoExcludeSaturated}
                    onChange={(e) => setAutoExcludeSaturated(e.target.checked)}
                    className="rounded accent-violet-600 cursor-pointer"
                  />
                  <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
                    同维红海撞车自动拦截并补生成蓝海 / 跨维点子
                  </span>
                </label>
              </div>

              <button
                type="button"
                onClick={() => setQuickCheckOpen((v) => !v)}
                className="text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer text-violet-600 dark:text-violet-400 hover:underline"
              >
                <Radar className="w-3.5 h-3.5" />
                <span>{quickCheckOpen ? '收起「一句话题材查重雷达」' : '自检我的脑洞：一句话查重 TapTap'}</span>
                {quickCheckOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            </div>

            {excludeTopics.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                <span className="text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
                  已排除题材：
                </span>
                {excludeTopics.map((topic) => (
                  <span
                    key={topic}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-rose-500/10 text-rose-600 dark:text-rose-400"
                  >
                    <span>{topic}</span>
                    <button
                      type="button"
                      onClick={() => setExcludeTopics((prev) => prev.filter((x) => x !== topic))}
                      className="cursor-pointer hover:opacity-75"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
                <button
                  type="button"
                  onClick={() => setExcludeTopics([])}
                  className="text-[11px] hover:underline cursor-pointer ml-1"
                  style={{ color: 'var(--text-muted)' }}
                >
                  清空排除
                </button>
              </div>
            )}

            {/* Instant Standalone TapTap Topic Saturation Checker */}
            {quickCheckOpen && (
              <div
                className="pt-2.5 border-t space-y-2.5"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-center gap-2 flex-wrap">
                  <div className="relative flex-1 min-w-[220px]">
                    <Radar
                      className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-violet-500 pointer-events-none"
                    />
                    <input
                      type="text"
                      value={quickCheckInput}
                      onChange={(e) => setQuickCheckInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleRunQuickTopicCheck();
                      }}
                      placeholder="输入你想做的题材关键词，1 秒查遍 TapTap 全站（例：食堂打饭、地铁安检、古籍修复、修手表）"
                      className="w-full h-8 pl-8 pr-3 rounded-lg text-xs border outline-none"
                      style={{
                        backgroundColor: 'var(--bg-surface-strong)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>

                  <div
                    className="inline-flex p-0.5 rounded-lg border text-xs shrink-0"
                    style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
                  >
                    {(
                      [
                        { id: '3d', label: '我要做 3D' },
                        { id: '2d', label: '我要做 2D' },
                      ] as const
                    ).map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setQuickCheckDim(d.id)}
                        className="h-7 px-2.5 rounded-md font-medium cursor-pointer"
                        style={{
                          backgroundColor: quickCheckDim === d.id ? '#7C3AED' : 'transparent',
                          color: quickCheckDim === d.id ? '#FFFFFF' : 'var(--text-secondary)',
                        }}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    disabled={quickChecking || !quickCheckInput.trim()}
                    onClick={handleRunQuickTopicCheck}
                    className="h-8 px-3.5 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer hover:opacity-92 disabled:opacity-50"
                    style={{ backgroundColor: '#7C3AED' }}
                  >
                    {quickChecking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                    <span>{quickChecking ? '正在全站查重...' : '立即查重 TapTap'}</span>
                  </button>
                </div>

                {quickCheckError && (
                  <div className="text-xs text-rose-600 dark:text-rose-400">{quickCheckError}</div>
                )}

                {quickCheckResult && (() => {
                  const qMeta = getSaturationMeta(quickCheckResult.verdict, quickCheckResult.targetDimension);
                  const tDim = quickCheckResult.targetDimension === '3d' ? '3D' : '2D';
                  const oDim = quickCheckResult.targetDimension === '3d' ? '2D' : '3D';
                  return (
                    <div
                      className="rounded-xl p-3 border space-y-2.5"
                      style={{
                        backgroundColor: qMeta.bg,
                        borderColor: qMeta.border,
                      }}
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 text-xs font-bold" style={{ color: qMeta.text }}>
                          {quickCheckResult.verdict === 'red_ocean' ? (
                            <ShieldAlert className="w-4 h-4" />
                          ) : (
                            <ShieldCheck className="w-4 h-4" />
                          )}
                          <span>{qMeta.label}</span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] flex-wrap" style={{ color: 'var(--text-secondary)' }}>
                          <span>查重词：{quickCheckResult.keywords.join(' / ')}</span>
                          <span>· 同维{tDim}: <strong>{quickCheckResult.sameDimCount}</strong></span>
                          <span>· 异维{oDim}: <strong>{quickCheckResult.otherDimCount}</strong></span>
                          {quickCheckResult.unknownDimCount > 0 && (
                            <span>· 未标: <strong>{quickCheckResult.unknownDimCount}</strong></span>
                          )}
                          <span>· TapTap制造: <strong>{quickCheckResult.makerCount}</strong></span>
                        </div>
                      </div>

                      <div className="text-xs leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                        {quickCheckResult.summary}
                      </div>

                      {quickCheckResult.competitors.length > 0 &&
                        renderCompetitorList(quickCheckResult.competitors, false)}

                      <div className="flex items-center gap-2 flex-wrap pt-1">
                        {quickCheckResult.verdict === 'red_ocean' ? (
                          <button
                            type="button"
                            onClick={() => {
                              const kwLabel = quickCheckResult.keywords.join(' / ');
                              setExcludeTopics((prev) => Array.from(new Set([...prev, kwLabel])).slice(-12));
                              showToast(`已将「${kwLabel}」加入 AI 排除清单`);
                            }}
                            className="h-7 px-2.5 rounded-lg text-[11px] font-semibold border inline-flex items-center gap-1 cursor-pointer text-rose-600 dark:text-rose-400"
                            style={{
                              backgroundColor: 'var(--bg-surface-strong)',
                              borderColor: 'var(--border-subtle)',
                            }}
                          >
                            <Ban className="w-3 h-3" />
                            <span>加入排除清单，让 AI 避开</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              const kwLabel = quickCheckResult.keywords.join(' ');
                              setDimPref(quickCheckResult.targetDimension);
                              setUserHint(
                                quickCheckResult.verdict === 'dimension_gap'
                                  ? `围绕「${kwLabel}」做${quickCheckResult.targetDimension === '3d' ? '3D立体升维' : '2D轻量跨维'}玩法`
                                  : `围绕蓝海题材「${kwLabel}」构思好玩的核心玩法`
                              );
                              showToast(`已带入「${kwLabel}」并锁定 ${tDim} 维度，点右侧按钮立即让 AI 深化`);
                            }}
                            className="h-7 px-2.5 rounded-lg text-[11px] font-semibold text-white inline-flex items-center gap-1 cursor-pointer"
                            style={{ backgroundColor: '#2563EB' }}
                          >
                            <Wand2 className="w-3 h-3" />
                            <span>带入此题材让 AI 深化构思</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>

          {brainstorming && brainstormProgress && (
            <div
              className="px-3.5 py-2.5 rounded-xl border text-xs flex items-center gap-2.5"
              style={{
                backgroundColor: 'var(--pill-info-bg)',
                borderColor: 'var(--pill-info-border)',
                color: 'var(--pill-info-text)',
              }}
            >
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span className="font-medium">{brainstormProgress.message}</span>
            </div>
          )}

          {showPromptPreview && (
            <pre
              className="p-3 rounded-xl text-[11.5px] font-mono whitespace-pre-wrap max-h-56 overflow-y-auto border"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
              }}
            >
              {externalPromptText}
            </pre>
          )}

          {brainstormError && (
            <div
              className="p-3 rounded-xl border text-xs flex items-center justify-between gap-2"
              style={{
                backgroundColor: 'var(--pill-err-bg)',
                borderColor: 'var(--pill-err-border)',
                color: 'var(--pill-err-text)',
              }}
            >
              <span>{brainstormError}</span>
              {!aiConfigured && (
                <button
                  onClick={onOpenSettings}
                  className="underline font-semibold cursor-pointer shrink-0"
                >
                  去设置页配置 AI
                </button>
              )}
            </div>
          )}

          {excludedIdeas.length > 0 && (
            <div
              className="rounded-xl p-3 border space-y-2"
              style={{
                backgroundColor: 'rgba(239,68,68,0.06)',
                borderColor: 'rgba(239,68,68,0.28)',
              }}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-xs font-semibold text-rose-600 dark:text-rose-400">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>
                    已为你自动拦截 {excludedIdeas.length} 个 TapTap 同维撞车红海题材（未放进最终推荐）
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowExcludedDrawer((v) => !v)}
                  className="text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer text-rose-600 dark:text-rose-400 hover:underline"
                >
                  <span>{showExcludedDrawer ? '收起被拦截详情' : '查看被拦截的撞车题材与竞品'}</span>
                  {showExcludedDrawer ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              </div>
              {showExcludedDrawer && (
                <div className="space-y-2 pt-1">
                  {excludedIdeas.map((ex) => (
                    <div
                      key={ex.id}
                      className="p-2.5 rounded-xl border space-y-1.5 text-xs"
                      style={{
                        backgroundColor: 'var(--bg-surface-strong)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="font-bold line-through opacity-75">《{ex.title}》</span>
                        <span className="text-[11px] text-rose-600 dark:text-rose-400">
                          {ex.saturation?.summary || '平台已有多个同维度竞品'}
                        </span>
                      </div>
                      {ex.saturation?.competitors && ex.saturation.competitors.length > 0 &&
                        renderCompetitorList(ex.saturation.competitors.slice(0, 4), true)}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {latestIdeas.length > 0 && (
            <div className="space-y-2.5 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
                  刚刚为你生成的新游戏题材提案（已按蓝海 / 跨维机会优先排序，自动存入「我的题材库」）：
                </span>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {latestIdeas.map(renderIdeaCard)}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 1: 题材洞察 & 飙升 ==================== */}
      {activeTab === 'insights' && (
        <div className="space-y-4">
          {/* Instant Cross-Board Search Results when user types in search bar */}
          {searchQuery.trim().length > 0 && (
            <div className="glass-card rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold">
                  跨三榜匹配结果：「{searchQuery.trim()}」（共 {insightSearchRows.length} 款）
                </span>
                <button
                  onClick={() => setSearchQuery('')}
                  className="text-[11px] hover:underline cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  清除搜索
                </button>
              </div>
              {insightSearchRows.length === 0 ? (
                <div className="text-xs py-4 text-center" style={{ color: 'var(--text-muted)' }}>
                  未在当前三榜中找到匹配的游戏，试试切换「今日上新」或缩短关键字
                </div>
              ) : (
                <div className="space-y-2">
                  {insightSearchRows.map((game) => renderGameRow(game, game.board))}
                </div>
              )}
            </div>
          )}

          {mergedAll.length === 0 ? (
            <div className="glass-card rounded-2xl p-12 text-center space-y-3">
              <Compass className="w-10 h-10 mx-auto text-blue-500 opacity-80" />
              <div className="text-base font-bold">
                {loading ? '正在从 TapTap 拉取最新热度榜与今日上新日历...' : '尚未拉取 TapTap 热度风向标'}
              </div>
              <p className="text-xs max-w-md mx-auto" style={{ color: 'var(--text-secondary)' }}>
                点击刷新后将免登录拉取 TapTap 热门榜、新品榜、聚光灯榜与今日上新日历，自动拆解热门赛道、爆款标签公式与黑马灵感。
              </p>
              {!loading && (
                <button
                  onClick={() => handleFetch(true)}
                  className="h-9 px-4 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                  style={{ backgroundColor: '#2563EB' }}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>立即拉取今日风向标</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {/* 4 Summary Tiles */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {[
                  {
                    label: '三榜去重在榜',
                    val: `${mergedAll.length} 款`,
                    sub: `热门 ${cache.boards.hot.length} · 新品 ${cache.boards.new.length} · 聚光灯 ${cache.boards.game_jam.length}`,
                    icon: <Flame className="w-4 h-4 text-orange-500" />,
                    onClick: () => setActiveTab('hot'),
                  },
                  {
                    label: 'TapTap 制造在榜',
                    val: `${makerList.length} 款`,
                    sub: '同生态 Maker 游戏直接对标',
                    icon: <Layers className="w-4 h-4 text-emerald-600" />,
                    onClick: () => setActiveTab('maker'),
                  },
                  {
                    label: '即玩小游戏',
                    val: `${miniAppCount} 款`,
                    sub: '免下载点开即玩 · 轻体量标杆',
                    icon: <Gamepad2 className="w-4 h-4 text-blue-600" />,
                    onClick: () => {
                      setOnlyMiniApp(true);
                      setActiveTab('hot');
                    },
                  },
                  {
                    label: '今日上新日历',
                    val: `${calCounts.all} 款`,
                    sub: `首发 ${calCounts.launch} · 测试 ${calCounts.test} · 预约 ${calCounts.reserve}`,
                    icon: <Calendar className="w-4 h-4 text-violet-600" />,
                    onClick: () => setActiveTab('today'),
                  },
                ].map((tile) => (
                  <button
                    key={tile.label}
                    onClick={tile.onClick}
                    className="glass-card-interactive rounded-2xl p-4 text-left cursor-pointer space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                        {tile.label}
                      </span>
                      {tile.icon}
                    </div>
                    <div className="text-xl font-bold tabular-nums">{tile.val}</div>
                    <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                      {tile.sub}
                    </div>
                  </button>
                ))}
              </div>

              {/* Scope Filter Bar for Topic Insights */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>
                    洞察样本范围：
                  </span>
                  {(
                    [
                      { id: 'all', label: `全站三榜 (${mergedAll.length})` },
                      { id: 'maker', label: `TapTap 制造 (${makerList.length})` },
                      { id: 'game_jam', label: `聚光灯创意 (${cache.boards.game_jam.length})` },
                      { id: 'miniapp', label: `即玩小游戏 (${miniAppCount})` },
                    ] as const
                  ).map((sc) => (
                    <button
                      key={sc.id}
                      onClick={() => setInsightScope(sc.id)}
                      className="h-7 px-3 rounded-lg text-xs font-medium border cursor-pointer transition-all"
                      style={
                        insightScope === sc.id
                          ? {
                              backgroundColor: 'var(--accent-soft)',
                              borderColor: 'var(--accent-primary)',
                              color: 'var(--accent-primary)',
                            }
                          : {
                              backgroundColor: 'var(--bg-surface)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-secondary)',
                            }
                      }
                    >
                      {sc.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Two-Column Core Insights: Rising Dark Horses + Top Genre Tracks */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Left 7 cols: Rising Movers / Indie Dark Horses */}
                <div className="lg:col-span-7 glass-card rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-rose-500" />
                      <h3 className="text-sm font-bold">
                        {risingData.hasRealDelta
                          ? `${RADAR_PERIOD_LABELS[period]}飙升黑马榜`
                          : '高潜力创意黑马推荐（首轮快照）'}
                      </h3>
                    </div>
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {risingData.hasRealDelta
                        ? `基于本地 ${snapshotCount} 次快照对比`
                        : '再记 1 次快照（间隔≥5分钟）即出现实时涨幅曲线'}
                    </span>
                  </div>

                  <div className="space-y-2">
                    {risingData.items.map(({ game, momentum, stat, reason }, idx) => {
                      const inBasket = basket.some((x) => x.appId === game.id);
                      return (
                        <div
                          key={game.id}
                          className="p-2.5 rounded-xl border flex items-center gap-3 transition-colors"
                          style={{
                            backgroundColor: 'var(--bg-surface-strong)',
                            borderColor: inBasket ? 'var(--accent-primary)' : 'var(--border-subtle)',
                          }}
                        >
                          <span
                            className="w-5 text-center text-xs font-bold tabular-nums shrink-0"
                            style={{ color: idx < 3 ? '#EA580C' : 'var(--text-muted)' }}
                          >
                            {idx + 1}
                          </span>
                          <GameIcon src={game.icon} size={36} alt={game.title} />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[13px] font-semibold truncate max-w-[180px]">
                                {game.title}
                              </span>
                              <span
                                className="px-1.5 py-0.5 rounded text-[10px] font-medium"
                                style={{
                                  backgroundColor: risingData.hasRealDelta
                                    ? 'var(--pill-err-bg)'
                                    : 'var(--pill-info-bg)',
                                  color: risingData.hasRealDelta
                                    ? 'var(--pill-err-text)'
                                    : 'var(--pill-info-text)',
                                }}
                              >
                                {reason}
                              </span>
                            </div>
                            <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                              {game.recText || game.tags.filter((t) => t !== MAKER_TAG).slice(0, 4).join(' / ')}
                            </div>
                          </div>
                          <div className="text-right shrink-0 hidden sm:block">
                            <div className="text-xs font-bold tabular-nums">{fmtRadarHeat(game.hits)}</div>
                            <div className="text-[10.5px]" style={{ color: 'var(--text-muted)' }}>
                              评分 {game.score || '—'}
                            </div>
                          </div>
                          <SparklineSvg
                            series={momentum.series}
                            up={stat.pct != null ? stat.pct >= 0 : true}
                            width={46}
                            height={15}
                          />
                          <button
                            onClick={() => toggleInBasket(game)}
                            className="h-7 px-2 rounded-lg text-[11px] font-medium border cursor-pointer shrink-0"
                            style={
                              inBasket
                                ? { backgroundColor: '#2563EB', borderColor: '#2563EB', color: '#fff' }
                                : {
                                    backgroundColor: 'var(--bg-elevated)',
                                    borderColor: 'var(--border-subtle)',
                                    color: 'var(--text-secondary)',
                                  }
                            }
                          >
                            {inBasket ? '已选' : '+ 对标'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Right 5 cols: Hot Genre Track Distribution */}
                <div className="lg:col-span-5 glass-card rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Flame className="w-4 h-4 text-orange-500" />
                      <h3 className="text-sm font-bold">热门题材赛道分布</h3>
                    </div>
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      点击赛道直达筛选
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {tagInsights.slice(0, 9).map((ti) => {
                      const maxCount = tagInsights[0]?.count || 1;
                      const pctWidth = Math.max(12, Math.round((ti.count / maxCount) * 100));
                      return (
                        <div key={ti.tag} className="space-y-1">
                          <div className="flex items-center justify-between text-xs gap-2">
                            <button
                              onClick={() => {
                                setSelectedTag(ti.tag);
                                setActiveTab(insightScope === 'maker' ? 'maker' : insightScope === 'game_jam' ? 'game_jam' : 'hot');
                              }}
                              className="font-semibold hover:text-blue-600 cursor-pointer flex items-center gap-1.5"
                            >
                              <span>{ti.tag}</span>
                              {ti.avgScore && (
                                <span className="text-[10.5px] font-normal" style={{ color: 'var(--text-muted)' }}>
                                  均分 {ti.avgScore}
                                </span>
                              )}
                            </button>
                            <div className="flex items-center gap-2 text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
                              <span>{ti.count} 款 · 均热 {fmtRadarHeat(ti.avgHits)}</span>
                              <button
                                onClick={() => openWorkshopWithFormula([ti.tag], ti.topGames)}
                                className="text-blue-600 dark:text-blue-400 font-medium hover:underline cursor-pointer"
                              >
                                构思
                              </button>
                            </div>
                          </div>
                          <div
                            className="h-2 rounded-full overflow-hidden"
                            style={{ backgroundColor: 'var(--bg-elevated)' }}
                          >
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${pctWidth}%`,
                                background: 'linear-gradient(90deg, #F97316 0%, #3B82F6 100%)',
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Hot Tag Pair Formulas Grid */}
              {tagPairs.length > 0 && (
                <div className="glass-card rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2">
                      <Lightbulb className="w-4 h-4 text-amber-500" />
                      <h3 className="text-sm font-bold">爆款「题材 × 玩法」组合公式</h3>
                    </div>
                    <span className="text-xs" style={{ color: 'var(--text-muted)' }}>
                      从热榜自动提炼的共现高热组合，点「借此公式构思」立即带入灵感篮
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                    {tagPairs.map((pair) => (
                      <div
                        key={pair.pairKey}
                        className="p-3.5 rounded-xl border flex flex-col justify-between gap-2.5"
                        style={{
                          backgroundColor: 'var(--bg-surface-strong)',
                          borderColor: 'var(--border-subtle)',
                        }}
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[13px] font-bold">{pair.pairKey}</span>
                            <span
                              className="text-[10.5px] font-mono px-1.5 py-0.5 rounded-md"
                              style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-muted)' }}
                            >
                              {pair.count} 款
                            </span>
                          </div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            均热 <strong style={{ color: 'var(--text-primary)' }}>{fmtRadarHeat(pair.avgHits)}</strong>
                            {pair.avgScore ? ` · 均分 ${pair.avgScore}` : ''}
                          </div>
                          <div className="space-y-1 pt-1">
                            {pair.topGames.slice(0, 2).map((g) => (
                              <div key={g.id} className="text-[11.5px] truncate" style={{ color: 'var(--text-secondary)' }}>
                                • 《{g.title}》{g.recText ? `：${g.recText}` : ''}
                              </div>
                            ))}
                          </div>
                        </div>

                        <button
                          onClick={() => openWorkshopWithFormula(pair.tags, pair.topGames)}
                          className="h-7 px-2.5 rounded-lg text-[11px] font-semibold border inline-flex items-center justify-center gap-1 cursor-pointer hover:border-blue-400 hover:text-blue-600"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                          }}
                        >
                          <Wand2 className="w-3 h-3" />
                          <span>借此公式构思新游戏</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ==================== TAB 2~5: 榜单列表 (hot / new / game_jam / maker) ==================== */}
      {(activeTab === 'hot' || activeTab === 'new' || activeTab === 'game_jam' || activeTab === 'maker') && (
        <div className="space-y-3">
          {/* Tag Filter Bar */}
          {filterTags.length > 1 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              {filterTags.map((t) => {
                const active = selectedTag === t;
                return (
                  <button
                    key={t || '__all__'}
                    onClick={() => setSelectedTag(t)}
                    className="h-7 px-2.5 rounded-lg text-[11.5px] font-medium border cursor-pointer transition-all"
                    style={
                      active
                        ? {
                            backgroundColor: '#2563EB',
                            borderColor: '#2563EB',
                            color: '#FFFFFF',
                          }
                        : {
                            backgroundColor: 'var(--bg-surface)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-secondary)',
                          }
                    }
                  >
                    {t || '全部标签'}
                  </button>
                );
              })}
            </div>
          )}

          {/* List Hint */}
          <div className="flex items-center justify-between text-xs px-1" style={{ color: 'var(--text-muted)' }}>
            <span>
              当前展示 {activeBoardRows.length} 款游戏
              {selectedTag ? `（标签：${selectedTag}）` : ''}
              {onlyMiniApp ? ' · 仅看即玩小游戏' : ''}
            </span>
            <span>点击任意游戏可展开走势与简介拆解 · 点「+ 选对标」加入灵感篮</span>
          </div>

          {activeBoardRows.length === 0 ? (
            <div className="glass-card rounded-2xl p-12 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              {loading ? '正在拉取榜单数据...' : '当前筛选条件下暂无在榜游戏，试试清空标签或点击「刷新榜单」'}
            </div>
          ) : (
            <div className="space-y-2">
              {activeBoardRows.map((game) =>
                renderGameRow(game, activeTab === 'maker' ? game.board : activeTab)
              )}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 6: 今日上新日历 ==================== */}
      {activeTab === 'today' && (
        <div className="space-y-3">
          <div className="glass-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <h3 className="text-sm font-bold">
                  TapTap 今日上新日历（{cache.calendar?.dateKey || '今日'} · 共 {calCounts.all} 款）
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  实时追踪今天在 TapTap 首发、测试与开启预约的新游戏，观察同期竞品与新品题材动向。
                </p>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="px-2.5 py-1 rounded-lg font-semibold bg-rose-500/12 text-rose-600 dark:text-rose-400">
                  首发 {calCounts.launch}
                </span>
                <span className="px-2.5 py-1 rounded-lg font-semibold bg-blue-500/12 text-blue-600 dark:text-blue-400">
                  测试 {calCounts.test}
                </span>
                <span className="px-2.5 py-1 rounded-lg font-semibold bg-amber-500/12 text-amber-700 dark:text-amber-300">
                  预约 {calCounts.reserve}
                </span>
                <span className="px-2.5 py-1 rounded-lg font-semibold bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                  TapTap制造 {calCounts.maker}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-4 flex-wrap">
              <div className="flex items-center gap-1.5 flex-wrap">
                {(
                  [
                    { id: 'all', label: `全部 (${calCounts.all})` },
                    { id: 'launch', label: `首发 (${calCounts.launch})` },
                    { id: 'test', label: `测试 (${calCounts.test})` },
                    { id: 'reserve', label: `预约 (${calCounts.reserve})` },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.id}
                    onClick={() => setCalTypeFilter(c.id)}
                    className="h-7 px-2.5 rounded-lg text-xs font-medium border cursor-pointer"
                    style={
                      calTypeFilter === c.id
                        ? { backgroundColor: '#2563EB', borderColor: '#2563EB', color: '#fff' }
                        : {
                            backgroundColor: 'var(--bg-surface-strong)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-secondary)',
                          }
                    }
                  >
                    {c.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {(
                  [
                    { id: 'all', label: '全部来源' },
                    { id: 'maker', label: `仅 TapTap 制造 (${calCounts.maker})` },
                    { id: 'other', label: `非制造 (${calCounts.other})` },
                  ] as const
                ).map((c) => (
                  <button
                    key={c.id}
                    onClick={() => setCalSourceFilter(c.id)}
                    className="h-7 px-2.5 rounded-lg text-xs font-medium border cursor-pointer"
                    style={
                      calSourceFilter === c.id
                        ? {
                            backgroundColor: 'var(--accent-soft)',
                            borderColor: 'var(--accent-primary)',
                            color: 'var(--accent-primary)',
                          }
                        : {
                            backgroundColor: 'var(--bg-surface-strong)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-secondary)',
                          }
                    }
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {calendarFiltered.length === 0 ? (
            <div className="glass-card rounded-2xl p-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              该筛选条件下暂无今日上新游戏
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {(showAllCalendar ? calendarFiltered : calendarFiltered.slice(0, 60)).map((it) => {
                const inBasket = basket.some((x) => x.appId === it.id);
                return (
                  <div
                    key={it.id}
                    className="glass-card rounded-xl p-3 flex items-center gap-3 border"
                    style={{ borderColor: inBasket ? 'var(--accent-primary)' : 'var(--border-subtle)' }}
                  >
                    <GameIcon src={it.icon} size={40} alt={it.title} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[13px] font-semibold truncate max-w-[180px]">{it.title}</span>
                        <span
                          className="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                          style={{
                            backgroundColor:
                              it.type === '首发'
                                ? 'var(--pill-err-bg)'
                                : it.type.includes('测试')
                                ? 'var(--pill-info-bg)'
                                : 'var(--pill-warn-bg)',
                            color:
                              it.type === '首发'
                                ? 'var(--pill-err-text)'
                                : it.type.includes('测试')
                                ? 'var(--pill-info-text)'
                                : 'var(--pill-warn-text)',
                          }}
                        >
                          {it.type}
                        </span>
                        {it.isMaker && (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                            制造
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] truncate mt-0.5" style={{ color: 'var(--text-muted)' }}>
                        {it.dateOnly ? '今日' : fmtClock(it.startTime)}
                        {it.score ? ` · 评分 ${it.score}` : ''}
                        {it.tags.length > 0 ? ` · ${it.tags.filter((t) => t !== MAKER_TAG).slice(0, 3).join('/')}` : ''}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-bold tabular-nums">{fmtRadarHeat(it.reserve)}</div>
                      <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        预约
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => addCalItemToBasket(it)}
                        title="加入灵感篮"
                        className="w-7 h-7 rounded-lg border inline-flex items-center justify-center cursor-pointer"
                        style={
                          inBasket
                            ? { backgroundColor: '#2563EB', borderColor: '#2563EB', color: '#fff' }
                            : { backgroundColor: 'var(--bg-surface-strong)', borderColor: 'var(--border-subtle)' }
                        }
                      >
                        {inBasket ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        onClick={() => window.gameHub.openExternal(it.storeUrl)}
                        title="打开 TapTap 页面"
                        className="w-7 h-7 rounded-lg border inline-flex items-center justify-center cursor-pointer"
                        style={{ backgroundColor: 'var(--bg-surface-strong)', borderColor: 'var(--border-subtle)' }}
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
              </div>
              {calendarFiltered.length > 60 && (
                <div className="flex justify-center pt-1">
                  <button
                    onClick={() => setShowAllCalendar((v) => !v)}
                    className="h-8 px-4 rounded-xl border text-xs font-medium cursor-pointer hover:border-blue-400"
                    style={{
                      backgroundColor: 'var(--bg-surface-strong)',
                      borderColor: 'var(--border-subtle)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {showAllCalendar
                      ? '收起列表（仅看前 60 款）'
                      : `展开全部今日上新（剩余 ${calendarFiltered.length - 60} 款）`}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 7: 我的题材库 ==================== */}
      {activeTab === 'ideas' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h3 className="text-sm font-bold">我构思的新游戏题材提案库（{cache.savedIdeas.length}）</h3>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                所有通过风向标生成的提案都会自动保存在本地，随时可点「采纳并开始做游戏」进入 7 步向导落地制作。
              </p>
            </div>
            <button
              onClick={() => setWorkshopOpen(true)}
              className="h-8 px-3.5 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
              style={{ backgroundColor: '#2563EB' }}
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>打开构思工坊生成新点子</span>
            </button>
          </div>

          {cache.savedIdeas.length === 0 ? (
            <div className="glass-card rounded-2xl p-12 text-center space-y-3">
              <Lightbulb className="w-9 h-9 mx-auto text-amber-500 opacity-80" />
              <div className="text-sm font-semibold">还没有保存的新题材提案</div>
              <p className="text-xs max-w-md mx-auto" style={{ color: 'var(--text-muted)' }}>
                去「题材洞察 & 飙升」或任意榜单里挑几款你感兴趣的游戏，点右上角「新题材构思工坊」，即可让 AI 结合当下热榜帮你构思 3~4 个差异化新点子。
              </p>
              <button
                onClick={() => {
                  setActiveTab('insights');
                  setWorkshopOpen(true);
                }}
                className="h-8 px-4 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                style={{ backgroundColor: '#2563EB' }}
              >
                <span>去挑选对标并构思</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              {cache.savedIdeas.map(renderIdeaCard)}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
