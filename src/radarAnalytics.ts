import {
  CompetitorDimension,
  RadarBoardKey,
  RadarBrainstormRequest,
  RadarCacheData,
  RadarGameItem,
  RadarHistorySnapshot,
  RadarPeriodId,
  RadarThemeIdea,
  SaturationVerdict,
  SopGameDimension,
  SopInspirationRef,
  SopProjectBoard,
} from './types';

export const MAKER_TAG = 'TapTap制造';

export const RADAR_BOARDS: { key: RadarBoardKey; label: string; total: number; desc: string }[] = [
  { key: 'hot', label: '热门榜', total: 150, desc: 'TapTap 全站实时最热游戏风向' },
  { key: 'new', label: '新品榜', total: 100, desc: '近期新游人气与话题黑马' },
  { key: 'game_jam', label: '聚光灯榜', total: 100, desc: '独立创意与小体量玩法金矿' },
];

export const RADAR_BOARD_LABEL_MAP: Record<RadarBoardKey, string> = {
  hot: '热门榜',
  new: '新品榜',
  game_jam: '聚光灯榜',
};

export const RADAR_PERIOD_LABELS: Record<RadarPeriodId, string> = {
  h1: '1小时',
  day: '今日',
  week: '本周',
};

// Platform/device/meta tags that shouldn't dominate "theme/gameplay genre" insights
const META_TAGS = new Set([
  MAKER_TAG,
  '单机',
  '联机',
  '横屏',
  '竖屏',
  '免费',
  '买断制',
  '支持手柄',
  '云游戏',
  '测试',
  '试玩',
  '独立游戏',
  '独立',
  '国产',
  '多端互通',
  '小游戏',
  '即玩',
  '预约',
  '高画质',
  '官服',
]);

export interface PeriodStat {
  pct: number | null;
  delta: number | null;
  winMs: number | null;
  approx: boolean;
  baseAt: number | null;
}

export interface GameMomentum {
  h1: PeriodStat;
  day: PeriodStat;
  week: PeriodStat;
  rankDelta: number | null;
  isNew: boolean;
  series: number[];
  seriesWithTs: { ts: number; hits: number }[];
}

function findInSnap(snap: RadarHistorySnapshot | undefined, appId: string): { rank: number; hits: number } | null {
  if (!snap || !Array.isArray(snap.items)) return null;
  for (const row of snap.items) {
    if (Array.isArray(row) && String(row[0]) === appId) {
      return { rank: Number(row[1]) || 0, hits: Number(row[2]) || 0 };
    }
  }
  return null;
}

function startOfDay(ts: number): number {
  const d = new Date(ts);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function startOfWeek(ts: number): number {
  const d = new Date(ts);
  const back = (d.getDay() + 6) % 7; // Monday start
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime();
}

function pickBaseline(
  snaps: RadarHistorySnapshot[],
  targetTs: number
): { snap: RadarHistorySnapshot; approx: boolean } | null {
  if (!snaps || snaps.length === 0) return null;
  let pick: RadarHistorySnapshot | null = null;
  for (const s of snaps) {
    if (s.ts <= targetTs) pick = s;
  }
  if (pick) return { snap: pick, approx: false };
  return { snap: snaps[0], approx: true };
}

function calcPeriodStat(
  snaps: RadarHistorySnapshot[],
  item: RadarGameItem,
  targetTs: number,
  nowTs: number
): PeriodStat {
  // Never compare a single snapshot against itself (which would falsely display "0.0% / 持平")
  if (!snaps || snaps.length < 2) {
    return {
      pct: null,
      delta: null,
      winMs: null,
      approx: false,
      baseAt: snaps?.[0]?.ts ?? null,
    };
  }
  const latestSnap = snaps[snaps.length - 1];
  const earlierSnaps = snaps.slice(0, -1);
  const base = pickBaseline(earlierSnaps, targetTs);
  if (!base || base.snap.ts === latestSnap.ts) {
    return { pct: null, delta: null, winMs: null, approx: false, baseAt: null };
  }
  const prev = findInSnap(base.snap, item.id);
  if (!prev || prev.hits <= 0) {
    return { pct: null, delta: null, winMs: nowTs - base.snap.ts, approx: base.approx, baseAt: base.snap.ts };
  }
  const delta = item.hits - prev.hits;
  const pct = (delta / prev.hits) * 100;
  return {
    pct: Number.isFinite(pct) ? pct : null,
    delta,
    winMs: nowTs - base.snap.ts,
    approx: base.approx,
    baseAt: base.snap.ts,
  };
}

export function computeMomentum(
  history: Record<RadarBoardKey, RadarHistorySnapshot[]>,
  board: RadarBoardKey,
  item: RadarGameItem
): GameMomentum {
  const snaps = history?.[board] || [];
  const nowTs = Date.now();
  const h1 = calcPeriodStat(snaps, item, nowTs - 3600_000, nowTs);
  const day = calcPeriodStat(snaps, item, startOfDay(nowTs), nowTs);
  const week = calcPeriodStat(snaps, item, startOfWeek(nowTs), nowTs);

  // Rank change relative to previous baseline (~1h ago or earliest snapshot if at least 2 snapshots exist)
  let rankDelta: number | null = null;
  let isNew = false;
  if (snaps.length >= 2) {
    const prevBase = pickBaseline(snaps.slice(0, -1), nowTs - 3600_000);
    if (prevBase) {
      const prevEntry = findInSnap(prevBase.snap, item.id);
      if (!prevEntry) {
        isNew = true;
      } else if (prevEntry.rank > 0 && item.rank > 0) {
        rankDelta = prevEntry.rank - item.rank;
      }
    }
  }

  const series: number[] = [];
  const seriesWithTs: { ts: number; hits: number }[] = [];
  for (const s of snaps.slice(-24)) {
    const hit = findInSnap(s, item.id);
    if (hit && hit.hits > 0) {
      seriesWithTs.push({ ts: s.ts, hits: hit.hits });
    }
  }
  for (const pt of seriesWithTs.slice(-14)) {
    series.push(pt.hits);
  }

  return { h1, day, week, rankDelta, isNew, series, seriesWithTs };
}

export interface MergedRadarGame extends RadarGameItem {
  boards: RadarBoardKey[];
}

export function mergeRadarBoards(boards: Record<RadarBoardKey, RadarGameItem[]>): MergedRadarGame[] {
  const map = new Map<string, MergedRadarGame>();
  for (const spec of RADAR_BOARDS) {
    for (const it of boards?.[spec.key] || []) {
      const cur = map.get(it.id);
      if (!cur) {
        map.set(it.id, { ...it, boards: [spec.key] });
      } else {
        if (!cur.boards.includes(spec.key)) cur.boards.push(spec.key);
        if (it.hits > cur.hits) {
          map.set(it.id, { ...it, boards: cur.boards });
        }
      }
    }
  }
  return Array.from(map.values());
}

export interface RisingMoverItem {
  game: MergedRadarGame;
  momentum: GameMomentum;
  stat: PeriodStat;
  reason: string;
}

export function computeRisingMovers(
  data: RadarCacheData,
  period: RadarPeriodId,
  options: { tag?: string; onlyMiniApp?: boolean; onlyMaker?: boolean; limit?: number } = {}
): { items: RisingMoverItem[]; hasRealDelta: boolean } {
  const limit = options.limit ?? 8;
  const merged = mergeRadarBoards(data.boards).filter((g) => {
    if (options.tag && !g.tags.includes(options.tag)) return false;
    if (options.onlyMiniApp && !g.isMiniApp) return false;
    if (options.onlyMaker && !g.isMaker) return false;
    return true;
  });

  const withMomentum = merged.map((game) => {
    const momentum = computeMomentum(data.history, game.board, game);
    const stat = momentum[period];
    return { game, momentum, stat };
  });

  // Prefer real positive momentum gainers when snapshots exist
  const realMovers = withMomentum
    .filter((x) => x.stat.pct !== null && x.stat.pct > 0.2 && x.game.hits >= 2000)
    .sort((a, b) => (b.stat.pct || 0) - (a.stat.pct || 0));

  if (realMovers.length > 0) {
    return {
      hasRealDelta: true,
      items: realMovers.slice(0, limit).map((x) => ({
        ...x,
        reason: `${RADAR_PERIOD_LABELS[period]}飙升 +${(x.stat.pct || 0).toFixed(1)}%`,
      })),
    };
  }

  // First-run intelligent fallback: highlight indie/jam/new dark-horses (high score + maker/miniapp/jam/new)
  const darkHorses = withMomentum
    .map((x) => {
      const scoreNum = Number(x.game.score) || 0;
      const jamBonus = x.game.boards.includes('game_jam') ? 2.5 : 0;
      const newBonus = x.game.boards.includes('new') ? 1.8 : 0;
      const makerBonus = x.game.isMaker ? 2.2 : 0;
      const miniBonus = x.game.isMiniApp ? 1.4 : 0;
      const scoreBonus = scoreNum >= 8.5 ? (scoreNum - 7.5) * 2 : 0;
      const heatBonus = Math.log10(Math.max(100, x.game.hits));
      const rankScore = jamBonus + newBonus + makerBonus + miniBonus + scoreBonus + heatBonus;
      const badge = x.game.isMaker
        ? 'TapTap 制造热游'
        : x.game.boards.includes('game_jam')
        ? '聚光灯高分创意'
        : x.game.isMiniApp
        ? '即玩小游戏黑马'
        : '新品人气上升';
      return { ...x, rankScore, reason: badge };
    })
    .sort((a, b) => b.rankScore - a.rankScore)
    .slice(0, limit);

  return {
    hasRealDelta: false,
    items: darkHorses.map(({ game, momentum, stat, reason }) => ({ game, momentum, stat, reason })),
  };
}

export interface TagInsight {
  tag: string;
  count: number;
  totalHits: number;
  avgHits: number;
  avgScore: number | null;
  makerCount: number;
  miniAppCount: number;
  topGames: MergedRadarGame[];
}

export function computeTagInsights(items: MergedRadarGame[], includeMeta = false): TagInsight[] {
  const map = new Map<
    string,
    {
      count: number;
      totalHits: number;
      scoreSum: number;
      scoreCount: number;
      makerCount: number;
      miniAppCount: number;
      games: MergedRadarGame[];
    }
  >();

  for (const g of items) {
    const uniqTags = new Set(g.tags);
    for (const tag of uniqTags) {
      if (!tag) continue;
      if (!includeMeta && META_TAGS.has(tag)) continue;
      let entry = map.get(tag);
      if (!entry) {
        entry = {
          count: 0,
          totalHits: 0,
          scoreSum: 0,
          scoreCount: 0,
          makerCount: 0,
          miniAppCount: 0,
          games: [],
        };
        map.set(tag, entry);
      }
      entry.count += 1;
      entry.totalHits += g.hits || 0;
      const s = Number(g.score);
      if (Number.isFinite(s) && s > 0) {
        entry.scoreSum += s;
        entry.scoreCount += 1;
      }
      if (g.isMaker) entry.makerCount += 1;
      if (g.isMiniApp) entry.miniAppCount += 1;
      entry.games.push(g);
    }
  }

  return Array.from(map.entries())
    .map(([tag, e]) => ({
      tag,
      count: e.count,
      totalHits: e.totalHits,
      avgHits: Math.round(e.totalHits / Math.max(1, e.count)),
      avgScore: e.scoreCount > 0 ? Number((e.scoreSum / e.scoreCount).toFixed(1)) : null,
      makerCount: e.makerCount,
      miniAppCount: e.miniAppCount,
      topGames: e.games.sort((a, b) => b.hits - a.hits).slice(0, 3),
    }))
    .sort((a, b) => b.count * 2 + Math.log10(b.totalHits + 10) - (a.count * 2 + Math.log10(a.totalHits + 10)));
}

export interface TagPairFormula {
  pairKey: string;
  tags: [string, string];
  count: number;
  avgHits: number;
  avgScore: number | null;
  topGames: MergedRadarGame[];
}

export function computeTagPairs(items: MergedRadarGame[], limit = 10): TagPairFormula[] {
  const map = new Map<
    string,
    {
      tags: [string, string];
      count: number;
      totalHits: number;
      scoreSum: number;
      scoreCount: number;
      games: MergedRadarGame[];
    }
  >();

  for (const g of items) {
    const cleanTags = Array.from(new Set(g.tags.filter((t) => t && !META_TAGS.has(t)))).slice(0, 5);
    if (cleanTags.length < 2) continue;
    for (let i = 0; i < cleanTags.length; i++) {
      for (let j = i + 1; j < cleanTags.length; j++) {
        const pair: [string, string] =
          cleanTags[i].localeCompare(cleanTags[j], 'zh-CN') <= 0
            ? [cleanTags[i], cleanTags[j]]
            : [cleanTags[j], cleanTags[i]];
        const key = `${pair[0]} + ${pair[1]}`;
        let entry = map.get(key);
        if (!entry) {
          entry = { tags: pair, count: 0, totalHits: 0, scoreSum: 0, scoreCount: 0, games: [] };
          map.set(key, entry);
        }
        entry.count += 1;
        entry.totalHits += g.hits || 0;
        const s = Number(g.score);
        if (Number.isFinite(s) && s > 0) {
          entry.scoreSum += s;
          entry.scoreCount += 1;
        }
        entry.games.push(g);
      }
    }
  }

  return Array.from(map.entries())
    .filter(([, e]) => e.count >= 2)
    .map(([pairKey, e]) => ({
      pairKey,
      tags: e.tags,
      count: e.count,
      avgHits: Math.round(e.totalHits / e.count),
      avgScore: e.scoreCount > 0 ? Number((e.scoreSum / e.scoreCount).toFixed(1)) : null,
      topGames: e.games.sort((a, b) => b.hits - a.hits).slice(0, 3),
    }))
    .sort((a, b) => b.count * Math.log10(b.avgHits + 10) - a.count * Math.log10(a.avgHits + 10))
    .slice(0, limit);
}

export function fmtRadarHeat(n: number | undefined | null): string {
  const v = Number(n) || 0;
  if (v >= 100_000_000) return `${(v / 100_000_000).toFixed(2)}亿`;
  if (v >= 10_000) return `${(v / 10_000).toFixed(v >= 100_000 ? 0 : 1)}万`;
  return v.toLocaleString('zh-CN');
}

export function fmtClock(ts: number): string {
  const d = new Date(ts);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function fmtMonthDayTime(isoOrTs: string | number | null | undefined): string {
  if (!isoOrTs) return '尚未同步';
  const d = new Date(isoOrTs);
  if (Number.isNaN(d.getTime())) return '尚未同步';
  const p = (x: number) => String(x).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function radarGameToRef(item: RadarGameItem): SopInspirationRef {
  return {
    appId: item.id,
    title: item.title,
    icon: item.icon,
    boardLabel: `${RADAR_BOARD_LABEL_MAP[item.board]} #${item.rank}`,
    hits: item.hits,
    score: item.score,
    tags: item.tags.slice(0, 5),
    recText: item.recText,
  };
}

export function buildTrendSummaryText(data: RadarCacheData): string {
  const merged = mergeRadarBoards(data.boards);
  if (merged.length === 0) return '暂无实时热榜缓存';

  const topTags = computeTagInsights(merged).slice(0, 8);
  const topPairs = computeTagPairs(merged, 6);
  const makerTop = merged
    .filter((g) => g.isMaker)
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 6);
  const jamTop = (data.boards.game_jam || []).slice(0, 6);

  const lines: string[] = [];
  if (topTags.length > 0) {
    lines.push(
      `高频热门赛道：${topTags
        .map((t) => `${t.tag}(${t.count}款/均热${fmtRadarHeat(t.avgHits)})`)
        .join('、')}`
    );
  }
  if (topPairs.length > 0) {
    lines.push(
      `流行标签组合公式：${topPairs
        .map((p) => `${p.pairKey}(${p.count}款，例《${p.topGames[0]?.title}》)`)
        .join('；')}`
    );
  }
  if (makerTop.length > 0) {
    lines.push(
      `TapTap 制造在榜爆款：${makerTop
        .map((g) => `《${g.title}》(${fmtRadarHeat(g.hits)}热/${g.tags.slice(0, 3).join('/')})`)
        .join('、')}`
    );
  }
  if (jamTop.length > 0) {
    lines.push(
      `聚光灯创意前排：${jamTop
        .map((g) => `《${g.title}》(${g.score || '-'}分/${g.recText || g.tags.slice(0, 3).join('/')})`)
        .join('、')}`
    );
  }
  return lines.join('\n');
}

export interface SaturationBadgeMeta {
  label: string;
  shortLabel: string;
  bg: string;
  border: string;
  text: string;
  dot: string;
}

export function getSaturationMeta(
  verdict: SaturationVerdict | undefined,
  targetDimension: SopGameDimension = '3d'
): SaturationBadgeMeta {
  if (verdict === 'blue_ocean') {
    return {
      label: '蓝海空缺 · 平台暂未撞车',
      shortLabel: '蓝海空缺',
      bg: 'rgba(16,185,129,0.12)',
      border: 'rgba(16,185,129,0.34)',
      text: '#059669',
      dot: '#10B981',
    };
  }
  if (verdict === 'dimension_gap') {
    const gapText = targetDimension === '3d' ? '2D→3D 跨维升维机会' : '3D→2D 轻量化机会';
    return {
      label: `${gapText} · 同维空白`,
      shortLabel: gapText,
      bg: 'rgba(124,58,237,0.12)',
      border: 'rgba(124,58,237,0.34)',
      text: '#7C3AED',
      dot: '#8B5CF6',
    };
  }
  if (verdict === 'moderate') {
    return {
      label: '轻度竞争 · 需微创新突围',
      shortLabel: '轻度竞争',
      bg: 'rgba(245,158,11,0.13)',
      border: 'rgba(245,158,11,0.35)',
      text: '#D97706',
      dot: '#F59E0B',
    };
  }
  if (verdict === 'red_ocean') {
    return {
      label: '已撞车红海 · 平台已有同款',
      shortLabel: '已撞车红海',
      bg: 'rgba(239,68,68,0.12)',
      border: 'rgba(239,68,68,0.34)',
      text: '#DC2626',
      dot: '#EF4444',
    };
  }
  return {
    label: '尚未全站查重',
    shortLabel: '未查重',
    bg: 'var(--bg-elevated)',
    border: 'var(--border-subtle)',
    text: 'var(--text-muted)',
    dot: '#94A3B8',
  };
}

export function getCompetitorDimMeta(dim: CompetitorDimension): {
  label: string;
  bg: string;
  text: string;
} {
  if (dim === '3d') {
    return { label: '3D 立体', bg: 'rgba(37,99,235,0.13)', text: '#2563EB' };
  }
  if (dim === '2d') {
    return { label: '2D 平面', bg: 'rgba(16,185,129,0.13)', text: '#059669' };
  }
  return { label: '未标维度', bg: 'var(--bg-elevated)', text: 'var(--text-muted)' };
}

export function buildExternalIdeaPrompt(
  req: RadarBrainstormRequest,
  data: RadarCacheData
): string {
  const dimText =
    req.dimensionPref === '2d'
      ? '2D 平面小游戏（如果平台只有重度 3D 版而缺少轻量 2D 版，属于极佳跨维机会）'
      : req.dimensionPref === '3d'
      ? '3D 立体小游戏（特别鼓励寻找「平台已有 2D/像素/文字同款验证过热度，但还缺 3D 立体版」的跨维升维机会）'
      : '2D 或 3D 不限（按玩法最合适推荐，鼓励跨维差异化）';
  const orientText =
    req.orientationPref === 'portrait'
      ? '竖屏单手 9:16'
      : req.orientationPref === 'landscape'
      ? '横屏 16:9'
      : '横竖屏不限';
  const scopeText =
    req.scopePref === '2weeks' ? '个人 2 周可出可玩 MVP 的轻体量' : '个人 1 个月可打磨完成的精品小游戏';

  const existingMakerTitles = Array.from(
    new Set(
      mergeRadarBoards(data.boards)
        .filter((g) => g.isMaker)
        .sort((a, b) => b.hits - a.hits)
        .slice(0, 15)
        .map((g) => `《${g.title}》`)
    )
  );

  const refBlock =
    req.references.length > 0
      ? req.references
          .map(
            (r, i) =>
              `${i + 1}. 《${r.title}》${r.boardLabel ? `（${r.boardLabel}）` : ''}｜热度 ${fmtRadarHeat(
                r.hits
              )}｜评分 ${r.score || '—'}｜标签：${(r.tags || []).join(' / ')}${
                r.recText ? `｜卖点：「${r.recText}」` : ''
              }`
          )
          .join('\n')
      : '（未指定具体对标游戏，请直接基于下方 TapTap 实时热榜风向发散）';

  return [
    '你是一位精通 TapTap 小游戏（TapTap Maker / UrhoX）与独立游戏立项的资深制作人，擅长发现蓝海空缺与 2D↔3D 跨维升维机会。',
    '请结合下面刚刚抓取的 TapTap 实时热度榜风向，帮我构思 **3~4 个适合独立开发者落地、且不与 TapTap 现有同维度小游戏撞车的差异化新题材**。',
    '',
    '## 我的创作偏好',
    `- 维度路线：${dimText}`,
    `- 屏幕方向：${orientText}`,
    `- 研发体量：${scopeText}`,
    req.focusTags && req.focusTags.length > 0 ? `- 重点关注赛道：${req.focusTags.join('、')}` : '',
    req.userIdeaHint?.trim() ? `- 我已有的模糊想法：${req.userIdeaHint.trim()}` : '',
    req.excludeTopics && req.excludeTopics.length > 0
      ? `- 明确排除的已有/撞车题材：${req.excludeTopics.join('、')}`
      : '',
    '',
    '## 反撞车与跨维选材铁律',
    '1. 严禁重复输出 TapTap 已经泛滥的同维度老套职业模拟器（例如普通食堂打饭、地铁/机场安检、普通开挖掘机、普通养鸡场、普通超市收银、普通煎饼烧烤摆摊）。',
    '2. 优先给出两类黄金机会：① TapTap 全站暂未出现强同款的冷门高共鸣微题材（蓝海空缺）；② 平台已有 2D/像素/文字版验证玩家爱玩、但明显缺少 3D 第一人称/立体版的跨维升维题材（或反之）。',
    existingMakerTitles.length > 0
      ? `3. 以下 TapTap 制造热游当前已在榜，请避开直接撞题：${existingMakerTitles.join('、')}`
      : '',
    '',
    '## 我挑选的热榜对标游戏',
    refBlock,
    '',
    '## 当前 TapTap 热度榜大盘趋势',
    req.trendSummary || buildTrendSummaryText(data),
    '',
    '## 请按以下结构输出每个提案',
    '1. **暂定游戏名 + 一句话商店钩子**（让玩家 3 秒看懂想点进来）',
    '2. **题材公式、建议维度（2D/3D）与查重关键词**（标明是「蓝海空缺」还是「2D→3D / 3D→2D 跨维机会」）',
    '3. **一句话核心循环**（玩家每秒在做什么操作、获得什么爽感与成长）',
    '4. **借势热榜的理由 & 差异化微创新**（和热榜现有游戏有什么鲜明区别）',
    '5. **首版砍范围建议（不做清单）**（确保我一个人能按期做出好玩原型，不烂尾）',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildDraftBoardFromIdea(idea: RadarThemeIdea): SopProjectBoard {
  const is2d = idea.dimension === '2d';
  const defaultParadigm = is2d
    ? idea.orientation === 'portrait'
      ? 'paradigm-2d-v-merge'
      : idea.perspective === '2d-card'
      ? 'paradigm-2d-card'
      : idea.perspective === '2d-casual'
      ? 'paradigm-2d-casual'
      : 'paradigm-2d-cozy'
    : idea.orientation === 'portrait'
    ? 'paradigm-3d-v-island'
    : 'paradigm-tycoon';

  const sat = idea.saturation;
  const satBadge = sat && sat.verdict !== 'unchecked' ? getSaturationMeta(sat.verdict, idea.dimension).shortLabel : '';
  const mergedMarketHook =
    sat && sat.verdict !== 'unchecked'
      ? `${idea.marketHook}${idea.marketHook ? ' ' : ''}【TapTap 全站查重：${satBadge}】${sat.summary}`
      : idea.marketHook;
  const topCompNote =
    sat && sat.competitors.length > 0
      ? `（TapTap 已有相近竞品：${sat.competitors
          .slice(0, 3)
          .map(
            (c) =>
              `《${c.title}》[${
                c.detectedDimension === 'unknown' ? '未标维度' : c.detectedDimension.toUpperCase()
              }]`
          )
          .join('、')}）`
      : '';
  const mergedRiskNote = topCompNote ? `${idea.riskNote}${idea.riskNote ? ' ' : ''}${topCompNote}` : idea.riskNote;

  return {
    version: '3.0.0',
    boardSchemaVersion: 2,
    updatedAt: new Date().toISOString(),
    currentStep: 1,
    dimension: idea.dimension,
    perspective: idea.perspective,
    renderMode2d: 'hybrid',
    orientation: idea.orientation,
    gameName: idea.title,
    genre: idea.genreTags.join(' / '),
    coreLoop: idea.coreLoop,
    outOfScope: idea.outOfScope,
    playtestNotes: '',
    inspiration: {
      source: 'ai',
      tagline: idea.tagline,
      marketHook: mergedMarketHook,
      twist: idea.twist,
      riskNote: mergedRiskNote,
      referenceGames: idea.inspiredBy,
      createdAt: idea.createdAt,
    },
    paradigmId: defaultParadigm,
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
    checklist: {
      s0_market: true,
    },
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
          { id: 'b-core', title: '核心 3D 交互闭环 + 物理音效与震动反馈', done: false },
          { id: 'b-save', title: '显式 saveVersion 多槽位存档与撤销备份', done: false },
          { id: 'b-opt', title: 'OPT 激励广告救场入口 + 返回音频上下文恢复', done: false },
        ],
    stepNotes: {},
  };
}

export function buildDraftBoardFromReferenceGame(
  game: RadarGameItem,
  extraRefs: SopInspirationRef[] = []
): SopProjectBoard {
  const tags = game.tags.filter((t) => !META_TAGS.has(t)).slice(0, 3);
  const isPortrait = game.tags.includes('竖屏');
  const isLikely2d: SopGameDimension =
    game.tags.some((t) => ['像素', '卡牌', '文字', '消除', '合成', '2D', '塔防', '放置'].includes(t))
      ? '2d'
      : '3d';
  const refList: SopInspirationRef[] = [
    radarGameToRef(game),
    ...extraRefs.filter((r) => r.appId !== game.id),
  ];

  return buildDraftBoardFromIdea({
    id: `ref-${game.id}`,
    createdAt: new Date().toISOString(),
    title: `${game.title.slice(0, 6)}·微创新立项`,
    tagline: game.recText || '',
    genreTags: tags.length > 0 ? tags : game.tags.slice(0, 3),
    dimension: isLikely2d,
    perspective: isLikely2d === '2d' ? '2d-cozy' : 'fpv-3d',
    orientation: isPortrait ? 'portrait' : 'landscape',
    coreLoop: '',
    marketHook: `对标 TapTap ${RADAR_BOARD_LABEL_MAP[game.board]} #${game.rank}《${game.title}》（热度 ${fmtRadarHeat(
      game.hits
    )}${game.score ? ` · 评分 ${game.score}` : ''}），承接其已验证的玩家兴趣赛道。`,
    twist: '',
    outOfScope: '首版只保留 1 个核心玩法循环与 1 张主场景/关卡，不做重度数值系统与多余支线。',
    riskNote: '避免直接照搬大厂美术体量，优先用核心机制的 1 个鲜明微创新拉开差异。',
    inspiredBy: refList,
  });
}
