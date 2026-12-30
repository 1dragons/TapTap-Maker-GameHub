import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { runJsonChatCompletion } from './aiClient';
import { HubStore } from './store';
import { getLocalDateKey } from './taptapStats';
import {
  CompetitorDimension,
  RadarBoardKey,
  RadarBrainstormProgress,
  RadarBrainstormRequest,
  RadarBrainstormResult,
  RadarCacheData,
  RadarCalendarData,
  RadarCalendarItem,
  RadarCompetitorItem,
  RadarFetchProgress,
  RadarFetchResult,
  RadarGameItem,
  RadarHistorySnapshot,
  RadarSaturationCheck,
  RadarThemeIdea,
  RadarTopicCheckRequest,
  RadarTopicCheckResult,
  SaturationVerdict,
  SopGameDimension,
  SopGamePerspective,
  SopInspirationRef,
} from './types';

/**
 * TapTap Game Radar Engine
 *
 * Inspired by liusu239113/TapSulor-Android's public TapTap heat leaderboard & calendar fetcher,
 * enhanced for game topic discovery, trend momentum tracking, and indie game ideation.
 */

const TAPTAP_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const MAKER_TAG = 'TapTap制造';
const PAGE_SIZE = 10;
const SNAP_MIN_MS = 5 * 60 * 1000; // 5 minutes dedup window
const KEEP_POINTS = 504; // 20min × 504 ≈ 7 days
const AUTO_INTERVAL_MS = 20 * 60 * 1000; // Official TapTap 20min refresh cadence
const MANUAL_COOLDOWN_MS = 15 * 1000; // Gentle anti-spam cooldown for manual clicks
const RATE_LIMIT_COOLDOWN_MS = 30 * 60 * 1000; // Circuit breaker cooldown on 403/429/WAF
const PAGE_DELAY_BASE_MS = 140;
const PAGE_DELAY_JITTER_MS = 80;
const MAX_SAVED_IDEAS = 40;

const BOARD_SPECS: { key: RadarBoardKey; label: string; total: number }[] = [
  { key: 'hot', label: '热门榜', total: 150 },
  { key: 'new', label: '新品榜', total: 100 },
  { key: 'game_jam', label: '聚光灯榜', total: 100 },
];

interface PersistedRadarFile extends RadarCacheData {
  uuid: string;
}

let fetchInFlight: Promise<RadarFetchResult> | null = null;
let lastSuccessFetchTs = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getRadarFilePath(store: HubStore): string {
  const dataDir = path.dirname(store.getDataFilePath());
  return path.join(dataDir, 'radar-cache.json');
}

function createEmptyFile(): PersistedRadarFile {
  return {
    uuid: crypto.randomUUID(),
    fetchedAt: null,
    boards: { hot: [], new: [], game_jam: [] },
    calendar: null,
    history: { hot: [], new: [], game_jam: [] },
    savedIdeas: [],
  };
}

function loadRadarFile(store: HubStore): PersistedRadarFile {
  const filePath = getRadarFilePath(store);
  try {
    if (fs.existsSync(filePath)) {
      const raw = fs.readFileSync(filePath, 'utf-8').replace(/^\uFEFF/, '');
      const parsed = JSON.parse(raw) as Partial<PersistedRadarFile>;
      return {
        uuid: typeof parsed.uuid === 'string' && parsed.uuid.length >= 20 ? parsed.uuid : crypto.randomUUID(),
        fetchedAt: typeof parsed.fetchedAt === 'string' ? parsed.fetchedAt : null,
        boards: {
          hot: Array.isArray(parsed.boards?.hot) ? parsed.boards!.hot : [],
          new: Array.isArray(parsed.boards?.new) ? parsed.boards!.new : [],
          game_jam: Array.isArray(parsed.boards?.game_jam) ? parsed.boards!.game_jam : [],
        },
        calendar: parsed.calendar && typeof parsed.calendar === 'object' ? parsed.calendar : null,
        history: {
          hot: Array.isArray(parsed.history?.hot) ? parsed.history!.hot : [],
          new: Array.isArray(parsed.history?.new) ? parsed.history!.new : [],
          game_jam: Array.isArray(parsed.history?.game_jam) ? parsed.history!.game_jam : [],
        },
        savedIdeas: Array.isArray(parsed.savedIdeas) ? parsed.savedIdeas : [],
        warnings: Array.isArray(parsed.warnings) ? parsed.warnings : undefined,
        rateLimitedUntil:
          typeof parsed.rateLimitedUntil === 'number' ? parsed.rateLimitedUntil : undefined,
      };
    }
  } catch {
    // Corrupted cache -> start fresh cleanly
  }
  return createEmptyFile();
}

function saveRadarFile(store: HubStore, data: PersistedRadarFile): void {
  const filePath = getRadarFilePath(store);
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data), 'utf-8');
    fs.renameSync(tmp, filePath);
  } catch (err) {
    console.error('Failed to save radar cache:', err);
  }
}

function toPublicCache(file: PersistedRadarFile): RadarCacheData {
  return {
    fetchedAt: file.fetchedAt,
    boards: file.boards,
    calendar: file.calendar,
    history: file.history,
    savedIdeas: file.savedIdeas,
    warnings: file.warnings,
    rateLimitedUntil: file.rateLimitedUntil,
  };
}

export function getCachedRadarData(store: HubStore): RadarCacheData {
  return toPublicCache(loadRadarFile(store));
}

function decodeHtmlText(input: unknown): string {
  const s = String(input ?? '');
  if (!s) return '';
  return s
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/p>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeScore(raw: unknown): string | undefined {
  const s = String(raw ?? '').trim();
  if (!s || s === '0' || s === '0.0' || s === '--') return undefined;
  return s;
}

function buildXua(uuid: string): string {
  return encodeURIComponent(
    `V=1&PN=WebApp&LANG=zh_CN&VN_CODE=100000000&LOC=CN&PLT=PC&DS=Android&UID=${uuid}&OS=Windows&OSV=10&DT=PC`
  );
}

// TapTap search/v2/app rejects DT=PC in X-UA; omitting DT returns clean full-site search results
function buildSearchXua(uuid: string): string {
  return encodeURIComponent(
    `V=1&PN=WebApp&LANG=zh_CN&VN_CODE=102&VN=0.1.0&LOC=CN&PLT=PC&DS=Android&UID=${uuid}&OS=Windows&OSV=10`
  );
}

class RateLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RateLimitError';
  }
}

async function fetchTapTapPublicJson(url: string, timeoutMs = 12000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        'User-Agent': TAPTAP_USER_AGENT,
        Referer: 'https://www.taptap.cn/top/download',
        Accept: 'application/json, text/plain, */*',
        'Accept-Language': 'zh-CN,zh;q=0.9',
      },
    });
    if (res.status === 429 || res.status === 403) {
      throw new RateLimitError('TapTap 触发临时频率限制，已自动熔断保护 IP，请稍后再试');
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const text = await res.text();
    if (/^\s*</.test(text)) {
      throw new RateLimitError('TapTap 触发临时频率保护，已自动暂停本次拉取，请稍后再试');
    }
    const json = JSON.parse(text);
    if (json && json.success === false) {
      throw new Error(json?.data?.msg || json?.msg || 'TapTap 接口返回失败');
    }
    return json;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchSingleBoard(
  board: RadarBoardKey,
  label: string,
  total: number,
  xua: string,
  onProgress?: (p: RadarFetchProgress) => void
): Promise<RadarGameItem[]> {
  const items: RadarGameItem[] = [];
  let from = 0;
  let realTotal = total;
  let guard = 0;

  while (from < total && guard < 32) {
    guard++;
    if (from > 0) {
      await sleep(PAGE_DELAY_BASE_MS + Math.floor(Math.random() * PAGE_DELAY_JITTER_MS));
    }
    const url = `https://www.taptap.cn/webapiv2/app-top/v2/hits?type_name=${board}&from=${from}&limit=${PAGE_SIZE}&X-UA=${xua}`;
    const json = await fetchTapTapPublicJson(url);
    const data = json?.data || {};
    const list = Array.isArray(data.list) ? data.list : [];
    if (typeof data.total === 'number' && data.total > 0) {
      realTotal = Math.min(total, data.total);
    }
    if (list.length === 0) break;

    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      const app = it?.app;
      if (!app || !app.id) continue;
      const id = String(app.id).trim();
      if (!/^\d+$/.test(id)) continue;
      const stat = app.stat || {};
      const tags: string[] = Array.isArray(app.tags)
        ? app.tags.map((t: any) => String(t?.value || '').trim()).filter(Boolean)
        : [];
      const labels: string[] = Array.isArray(app.title_labels)
        ? app.title_labels.map((l: any) => String(l || '').trim()).filter(Boolean)
        : [];
      const recText = decodeHtmlText(app.rec_text);
      const descText = decodeHtmlText(app.description?.text).slice(0, 180);

      items.push({
        id,
        rank: from + i + 1,
        board,
        title: String(app.title || '').trim(),
        icon: app.icon?.small_url || app.icon?.medium_url || app.icon?.url || undefined,
        score: normalizeScore(stat.rating?.score),
        hits: Number(stat.hits_total || stat.hits_total_val || 0) || 0,
        reviews: Number(stat.review_count || 0) || 0,
        fans: Number(stat.fans_count || 0) || 0,
        labels,
        tags,
        recText: recText || undefined,
        description: descText || undefined,
        isMaker: tags.includes(MAKER_TAG),
        isMiniApp: Boolean(app.miniapp),
        storeUrl: `https://www.taptap.cn/app/${id}`,
      });
    }

    from += PAGE_SIZE;
    onProgress?.({
      phase: board,
      current: Math.min(from, realTotal),
      total: realTotal,
      label: `正在拉取${label} (${Math.min(from, realTotal)}/${realTotal})...`,
    });
    if (from >= realTotal) break;
  }

  return items;
}

async function fetchTodayCalendar(xua: string): Promise<RadarCalendarData> {
  const now = new Date();
  const daySec = Math.floor(
    new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() / 1000
  );
  const url = `https://www.taptap.cn/webapiv2/calendar/v1/event-list?day=${daySec}&X-UA=${xua}`;
  const json = await fetchTapTapPublicJson(url);
  const data = json?.data;
  if (!data) throw new Error('今日游戏日历返回为空');

  const raw: any[] = [];
  for (const key of ['list_a', 'list_b', 'list_c']) {
    if (Array.isArray(data[key])) {
      for (const item of data[key]) raw.push(item);
    }
  }

  const dedup = new Map<string, any>();
  for (const ev of raw) {
    const app = ev?.app_card_info;
    if (!app?.id) continue;
    const id = String(app.id);
    const prev = dedup.get(id);
    // Prefer launch (event_type === 1) if a game appears multiple times on the same day
    if (!prev || (ev.event_type === 1 && prev.event_type !== 1)) {
      dedup.set(id, ev);
    }
  }

  const items: RadarCalendarItem[] = [];
  for (const ev of dedup.values()) {
    const a = ev.app_card_info || {};
    const s = a.stat || {};
    const id = String(a.id || '').trim();
    if (!/^\d+$/.test(id)) continue;
    const tags: string[] = Array.isArray(a.tags)
      ? a.tags.map((t: any) => String(t?.value || '').trim()).filter(Boolean)
      : [];
    const devs: string[] = Array.isArray(a.developers)
      ? a.developers.map((d: any) => String(d?.name || '').trim()).filter(Boolean)
      : [];

    items.push({
      id,
      title: String(a.title || '').trim(),
      icon: a.icon?.small_url || a.icon?.medium_url || a.icon?.url || undefined,
      type: String(ev.sub_event_type_title || '其他').trim(),
      eventType: Number(ev.event_type || 0) || 0,
      startTime: (Number(ev.start_time || 0) || 0) * 1000,
      dateOnly: Boolean(ev.is_date_only),
      isMaker: tags.includes(MAKER_TAG),
      tags,
      devs,
      reserve: Number(s.reserve_count || 0) || 0,
      fans: Number(s.fans_count || 0) || 0,
      reviews: Number(s.review_count || 0) || 0,
      score: normalizeScore(s.rating?.score),
      storeUrl: `https://www.taptap.cn/app/${id}`,
    });
  }

  return {
    dateKey: getLocalDateKey(now),
    total: Number(data.game_total || items.length) || items.length,
    items,
    fetchedAt: new Date().toISOString(),
  };
}

function appendHistorySnapshot(
  existing: RadarHistorySnapshot[],
  items: RadarGameItem[],
  nowTs: number
): RadarHistorySnapshot[] {
  if (items.length === 0) return existing;
  const compact: [string, number, number][] = items.map((it) => [it.id, it.rank, it.hits]);
  const snap: RadarHistorySnapshot = { ts: nowTs, items: compact };
  const next = existing.slice();
  const last = next[next.length - 1];
  if (last && nowTs - last.ts < SNAP_MIN_MS) {
    next[next.length - 1] = snap;
  } else {
    next.push(snap);
  }
  next.sort((a, b) => a.ts - b.ts);
  return next.slice(-KEEP_POINTS);
}

export async function fetchTapTapRadar(
  store: HubStore,
  options: { force?: boolean } = {},
  onProgress?: (p: RadarFetchProgress) => void
): Promise<RadarFetchResult> {
  if (fetchInFlight) {
    return fetchInFlight;
  }

  const run = async (): Promise<RadarFetchResult> => {
    const file = loadRadarFile(store);
    const now = Date.now();

    // Circuit breaker check
    if (file.rateLimitedUntil && now < file.rateLimitedUntil) {
      const remainMin = Math.max(1, Math.ceil((file.rateLimitedUntil - now) / 60000));
      return {
        ok: false,
        rateLimited: true,
        data: toPublicCache(file),
        error: `TapTap 风控保护冷却中（约 ${remainMin} 分钟后可重试），当前已展示本地缓存数据`,
      };
    }

    const hasCachedBoards =
      file.boards.hot.length > 0 || file.boards.new.length > 0 || file.boards.game_jam.length > 0;
    const lastFetchedMs = file.fetchedAt ? new Date(file.fetchedAt).getTime() : 0;

    // On-demand automatic fetch skips if cache is still fresh (<20 min)
    if (!options.force && hasCachedBoards && now - lastFetchedMs < AUTO_INTERVAL_MS) {
      return { ok: true, skipped: true, data: toPublicCache(file) };
    }

    // Anti-spam manual cooldown (15s)
    if (options.force && hasCachedBoards && now - lastSuccessFetchTs < MANUAL_COOLDOWN_MS) {
      return { ok: true, skipped: true, data: toPublicCache(file) };
    }

    const xua = buildXua(file.uuid);
    const warnings: string[] = [];
    let rateLimited = false;
    let updatedAny = false;

    for (const spec of BOARD_SPECS) {
      if (rateLimited) break;
      try {
        onProgress?.({
          phase: spec.key,
          current: 0,
          total: spec.total,
          label: `正在连接 TapTap ${spec.label}...`,
        });
        const list = await fetchSingleBoard(spec.key, spec.label, spec.total, xua, onProgress);
        if (list.length > 0) {
          file.boards[spec.key] = list;
          file.history[spec.key] = appendHistorySnapshot(file.history[spec.key], list, now);
          updatedAny = true;
        }
      } catch (err: any) {
        if (err instanceof RateLimitError) {
          rateLimited = true;
          file.rateLimitedUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
          warnings.push(err.message);
          break;
        }
        warnings.push(`${spec.label}拉取失败：${err?.message || '网络异常'}`);
      }
      await sleep(220);
    }

    if (!rateLimited) {
      try {
        onProgress?.({
          phase: 'calendar',
          current: 0,
          total: 1,
          label: '正在拉取今日游戏上新日历...',
        });
        const cal = await fetchTodayCalendar(xua);
        file.calendar = cal;
        updatedAny = true;
        onProgress?.({
          phase: 'calendar',
          current: 1,
          total: 1,
          label: `已拉取今日上新 ${cal.items.length} 款`,
        });
      } catch (err: any) {
        if (err instanceof RateLimitError) {
          rateLimited = true;
          file.rateLimitedUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
          warnings.push(err.message);
        } else {
          warnings.push(`今日游戏日历拉取失败：${err?.message || '网络异常'}`);
        }
      }
    }

    if (updatedAny) {
      file.fetchedAt = new Date().toISOString();
      if (!rateLimited) {
        file.rateLimitedUntil = undefined;
        lastSuccessFetchTs = Date.now();
      }
    }
    file.warnings = warnings.length > 0 ? warnings : undefined;
    saveRadarFile(store, file);

    onProgress?.({ phase: 'done', current: 1, total: 1, label: '风向标同步完成' });

    if (!updatedAny) {
      return {
        ok: false,
        rateLimited,
        data: toPublicCache(file),
        error: warnings[0] || '无法连接 TapTap 公开榜单接口，请检查网络状态',
      };
    }

    return {
      ok: true,
      rateLimited,
      data: toPublicCache(file),
      error: rateLimited ? warnings[0] : undefined,
    };
  };

  fetchInFlight = run().finally(() => {
    fetchInFlight = null;
  });
  return fetchInFlight;
}

export class RadarAutoRecorder {
  private timer: NodeJS.Timeout | null = null;
  private startupTimer: NodeJS.Timeout | null = null;
  private store: HubStore;

  constructor(store: HubStore) {
    this.store = store;
  }

  syncEnabled(enabled: boolean): void {
    this.stop();
    if (!enabled) return;

    // Gentle initial capture 6s after toggle/startup (skips automatically if cache <20m old)
    this.startupTimer = setTimeout(() => {
      fetchTapTapRadar(this.store, { force: false }).catch(() => {});
    }, 6000);

    this.timer = setInterval(() => {
      fetchTapTapRadar(this.store, { force: false }).catch(() => {});
    }, AUTO_INTERVAL_MS);
  }

  stop(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

function sanitizeDimension(raw: unknown, pref: 'auto' | '2d' | '3d'): SopGameDimension {
  if (pref === '2d' || pref === '3d') return pref;
  const s = String(raw || '').toLowerCase();
  if (s.includes('2d')) return '2d';
  return '3d';
}

function sanitizePerspective(raw: unknown, dim: SopGameDimension): SopGamePerspective {
  const s = String(raw || '').toLowerCase().trim();
  if (dim === '2d') {
    if (s === '2d-cozy' || s === '2d-casual' || s === '2d-card' || s === '2d-action') return s;
    if (s.includes('card') || s.includes('卡牌') || s.includes('策略')) return '2d-card';
    if (s.includes('casual') || s.includes('消除') || s.includes('合成')) return '2d-casual';
    if (s.includes('action') || s.includes('动作') || s.includes('冒险')) return '2d-action';
    return '2d-cozy';
  }
  if (s === 'fpv-3d' || s === 'tps-3d' || s === 'iso-3d') return s;
  if (s.includes('iso') || s.includes('俯视')) return 'iso-3d';
  if (s.includes('tps') || s.includes('第三')) return 'tps-3d';
  return 'fpv-3d';
}

function sanitizeOrientation(
  raw: unknown,
  pref: 'auto' | 'landscape' | 'portrait'
): 'landscape' | 'portrait' {
  if (pref === 'landscape' || pref === 'portrait') return pref;
  const s = String(raw || '').toLowerCase();
  return s.includes('portrait') || s.includes('竖') ? 'portrait' : 'landscape';
}

// =========================================================================
// TapTap Full-Site Topic Saturation Check & 2D/3D Competitor Dimension Radar
// =========================================================================

const DIM_3D_STRONG_RE =
  /(?<![a-z0-9])3d(?![a-z0-9])|第一人称|第三人称|低多边形|low\s*poly|低模|立体空间|立体场景|立体视角|全景视角|驾驶舱|写实3d|3d建模|3d画面|3d视角|3d物理|3d模拟|3d世界|立体建模|第一视角|(?<![a-z0-9])fpv(?![a-z0-9])|(?<![a-z0-9])tps(?![a-z0-9])|虚幻引擎|ue5/i;

const DIM_2D_STRONG_RE =
  /(?<![a-z0-9])2d(?![a-z0-9])|像素风|像素|手绘风|手绘画风|手绘|横版过关|横版卷轴|横版|平面视角|平面|火柴人|简笔画|纸片|文字冒险|文字剧情|纯文字|卡通手绘|剪影|剪纸风|水墨画风|水墨风|漫画风|绘本风|点击消除|合成消除|消消乐|文字模拟|(?<![a-z0-9])avg(?![a-z0-9])/i;

const DIM_2D_TAG_SET = new Set([
  '2D',
  '2d',
  '像素',
  '像素风',
  '文字',
  '文字冒险',
  '卡牌',
  '纸牌',
  '战棋',
  '手绘',
  '火柴人',
  '横版',
  '消除',
  '合成',
  '连连看',
  '拼图',
  '涂鸦',
  '国风水墨',
  '漫画',
  '二次元',
]);

const DIM_3D_TAG_SET = new Set([
  '3D',
  '3d',
  '3D画面',
  '第一人称',
  '第三人称',
  'FPS',
  'TPS',
  '低多边形',
  '写实',
  '开放世界',
  '驾驶',
  'VR',
]);

function inferCompetitorDimension(
  title: string,
  tags: string[],
  recText?: string,
  description?: string
): { dimension: CompetitorDimension; evidence?: string } {
  const titleTagsText = `${title} ${tags.join(' ')}`;
  const fullText = `${titleTagsText} ${recText || ''} ${description || ''}`;

  const hit3dTitle = titleTagsText.match(DIM_3D_STRONG_RE);
  const hit2dTitle = titleTagsText.match(DIM_2D_STRONG_RE);
  if (hit3dTitle && !hit2dTitle) {
    return { dimension: '3d', evidence: `标题/标签含「${hit3dTitle[0].trim()}」` };
  }
  if (hit2dTitle && !hit3dTitle) {
    return { dimension: '2d', evidence: `标题/标签含「${hit2dTitle[0].trim()}」` };
  }

  for (const t of tags) {
    if (DIM_3D_TAG_SET.has(t)) return { dimension: '3d', evidence: `标签「${t}」` };
  }
  for (const t of tags) {
    if (DIM_2D_TAG_SET.has(t)) return { dimension: '2d', evidence: `标签「${t}」` };
  }

  const hit3dFull = fullText.match(DIM_3D_STRONG_RE);
  const hit2dFull = fullText.match(DIM_2D_STRONG_RE);
  if (hit3dFull && !hit2dFull) {
    return { dimension: '3d', evidence: `简介含「${hit3dFull[0].trim()}」` };
  }
  if (hit2dFull && !hit3dFull) {
    return { dimension: '2d', evidence: `简介含「${hit2dFull[0].trim()}」` };
  }

  // Soft 2D heuristic: cartoon + vertical/idle/casual/cooking without any 3D hint
  if (
    tags.includes('卡通') &&
    (tags.includes('竖屏') || tags.includes('放置') || tags.includes('休闲') || tags.includes('经营')) &&
    !hit3dFull
  ) {
    return { dimension: '2d', evidence: '标签偏向 2D 卡通轻游' };
  }

  return { dimension: 'unknown' };
}

function normalizeKw(raw: string): string {
  return String(raw || '')
    .replace(/[《》「」【】“”"'：:！!？?·\-\s_—（）().,，。/\\]+/g, '')
    .trim();
}

// Generic game-title suffixes that cause false positives when matched alone (e.g. "安检模拟器" -> "祖宗模拟器")
const GENERIC_TOPIC_SUFFIX_RE =
  /(模拟器|小游戏|大亨|物语|大师|人生|传说|世界|合集|故事|日记|工坊|奇遇|达人|专家|之王|之战|冒险|经营|养成|游戏|模拟)$/g;

const GENERIC_BIGRAMS = new Set([
  '模拟',
  '拟器',
  '游戏',
  '小游',
  '大亨',
  '大师',
  '人生',
  '传说',
  '世界',
  '经营',
  '养成',
  '冒险',
  '小镇',
  '都市',
  '我的',
  '超级',
  '真实',
  '疯狂',
  '解压',
  '我要',
  '修理',
  '修复',
  '制作',
  '合成',
  '阿姨',
  '师傅',
  '老板',
  '大叔',
]);

function extractCoreTopicKeyword(raw: string): string {
  let kw = normalizeKw(raw).toLowerCase();
  // Repeatedly strip trailing generic game suffixes while keeping at least 2 meaningful chars
  for (let i = 0; i < 3; i++) {
    const stripped = kw.replace(GENERIC_TOPIC_SUFFIX_RE, '');
    if (stripped.length >= 2 && stripped !== kw) {
      kw = stripped;
    } else {
      break;
    }
  }
  return kw;
}

function isRelevantCompetitor(
  title: string,
  tags: string[],
  recText: string | undefined,
  description: string | undefined,
  keyword: string
): boolean {
  const kw = extractCoreTopicKeyword(keyword);
  if (!kw || kw.length < 2) return false;
  const normTitle = normalizeKw(title).toLowerCase();
  const normAll = normalizeKw(`${title}${tags.join('')}${recText || ''}${description || ''}`).toLowerCase();

  // 1. Direct full core keyword hit in title or description/tags
  if (normTitle.includes(kw)) return true;
  if (normAll.includes(kw)) return true;

  // 2. 3-character keywords (e.g. "修马蹄", "养鸡场", "沙威玛"):
  //    Require all 3 chars in title, or non-generic 2-char suffix + leading char in body
  if (kw.length === 3) {
    const chars = Array.from(kw);
    if (chars.every((ch) => normTitle.includes(ch))) return true;
    const tail2 = kw.slice(1);
    if (!GENERIC_BIGRAMS.has(tail2) && normTitle.includes(tail2) && normAll.includes(chars[0])) {
      return true;
    }
    return false;
  }

  // 3. 4+ character compound keywords (e.g. "食堂打饭", "地铁安检", "古籍修复", "机械表修理"):
  //    Require BOTH head & tail segments to appear (allows words in between like "食堂手稳打饭"),
  //    OR >=75% character overlap in title + at least one bigram hit (catches "古籍修复" vs "古物修复铺"
  //    while rejecting "地铁安检" vs "地铁跑酷" or "机械表修理" vs "汽车修理工").
  if (kw.length >= 4) {
    const head2 = kw.slice(0, 2);
    const tail2 = kw.slice(-2);
    if (normAll.includes(head2) && normAll.includes(tail2)) return true;

    const bigrams: string[] = [];
    for (let i = 0; i <= kw.length - 2; i++) {
      bigrams.push(kw.slice(i, i + 2));
    }
    const titleBigramHits = bigrams.filter((bg) => normTitle.includes(bg));
    const meaningfulTitleHits = titleBigramHits.filter((bg) => !GENERIC_BIGRAMS.has(bg));
    if (meaningfulTitleHits.length >= 2) return true;

    const uniqChars = Array.from(new Set(Array.from(kw)));
    const titleCharHits = uniqChars.filter((ch) => normTitle.includes(ch)).length;
    if (titleBigramHits.length >= 1 && titleCharHits / uniqChars.length >= 0.75) {
      return true;
    }
  }

  return false;
}

function extractFallbackKeywords(title: string, genreTags: string[]): string[] {
  const cleanTitle = title
    .replace(/[《》「」【】！!？?]/g, ' ')
    .split(/[：:·\-—\s]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && s.length <= 8);
  const picked: string[] = [];
  for (const part of cleanTitle) {
    if (!picked.includes(part)) picked.push(part);
    if (picked.length >= 2) break;
  }
  if (picked.length === 0 && genreTags.length > 0) {
    picked.push(genreTags.slice(0, 2).join(''));
  }
  return picked.slice(0, 2);
}

async function searchTapTapAppsByKeyword(
  keyword: string,
  searchXua: string,
  limit = 8
): Promise<RadarCompetitorItem[]> {
  const kw = keyword.trim();
  if (!kw) return [];
  const url = `https://www.taptap.cn/webapiv2/search/v2/app?kw=${encodeURIComponent(kw)}&from=0&limit=${limit}&X-UA=${searchXua}`;
  const json = await fetchTapTapPublicJson(url, 10000);
  const list = Array.isArray(json?.data?.list) ? json.data.list : [];
  const out: RadarCompetitorItem[] = [];

  for (const it of list) {
    const app = it?.app || it;
    if (!app || !app.id) continue;
    const id = String(app.id).trim();
    if (!/^\d+$/.test(id)) continue;
    const title = String(app.title || '').trim();
    if (!title) continue;

    const stat = app.stat || {};
    const tags: string[] = Array.isArray(app.tags)
      ? app.tags.map((t: any) => String(t?.value || '').trim()).filter(Boolean)
      : [];
    const recText = decodeHtmlText(app.rec_text) || undefined;
    const description = decodeHtmlText(app.description?.text).slice(0, 360) || undefined;

    if (!isRelevantCompetitor(title, tags, recText, description, kw)) {
      continue;
    }

    const dimInfo = inferCompetitorDimension(title, tags, recText, description);
    out.push({
      id,
      title,
      icon: app.icon?.small_url || app.icon?.medium_url || app.icon?.url || undefined,
      hits: Number(stat.hits_total || stat.hits_total_val || 0) || 0,
      fans: Number(stat.fans_count || 0) || 0,
      score: normalizeScore(stat.rating?.score),
      tags,
      recText,
      description,
      isMaker: tags.includes(MAKER_TAG),
      isMiniApp: Boolean(app.miniapp),
      detectedDimension: dimInfo.dimension,
      dimensionEvidence: dimInfo.evidence,
      storeUrl: `https://www.taptap.cn/app/${id}`,
    });
  }
  return out;
}

function judgeSaturation(
  keywords: string[],
  targetDimension: SopGameDimension,
  competitors: RadarCompetitorItem[]
): RadarSaturationCheck {
  const otherDim: CompetitorDimension = targetDimension === '3d' ? '2d' : '3d';
  const targetLabel = targetDimension === '3d' ? '3D 立体' : '2D 平面';
  const otherLabel = targetDimension === '3d' ? '2D 平面' : '3D 立体';

  const sameDim = competitors.filter((c) => c.detectedDimension === targetDimension);
  const diffDim = competitors.filter((c) => c.detectedDimension === otherDim);
  const unknownDim = competitors.filter((c) => c.detectedDimension === 'unknown');
  const makerCount = competitors.filter((c) => c.isMaker).length;

  const isNotableHeat = (c: RadarCompetitorItem) => c.hits >= 5000 || c.fans >= 3000;
  const sameDimNotable = sameDim.filter(isNotableHeat).length;
  const unknownNotable = unknownDim.filter(isNotableHeat).length;
  const totalNotable = competitors.filter(isNotableHeat).length;

  let verdict: SaturationVerdict = 'blue_ocean';
  let summary = '';

  const topTitle = competitors[0]?.title || '';

  if (
    competitors.length === 0 ||
    (competitors.length === 1 && !isNotableHeat(competitors[0]) && !competitors[0].isMaker && competitors[0].fans < 500)
  ) {
    verdict = 'blue_ocean';
    summary =
      competitors.length === 0
        ? `TapTap 全站未搜到强相关同款（关键词：${keywords.join(' / ')}），属于空白蓝海题材，适合抢先占位！`
        : `全站仅查到 1 款极早期低关注作品《${topTitle}》，整体仍属蓝海空缺。`;
  } else if (
    sameDim.length === 0 &&
    diffDim.length >= 1 &&
    (unknownNotable === 0 || (diffDim.length >= 2 && unknownNotable <= 1))
  ) {
    verdict = 'dimension_gap';
    const unknownHint =
      unknownDim.length > 0 ? `（另有 ${unknownDim.length} 款未标维度，建议点开确认画风）` : '';
    summary =
      targetDimension === '3d'
        ? `2D→3D 升维机会！平台已有 ${diffDim.length} 款 2D 同题材验证过玩法，但未检出明确 3D 同款${unknownHint}，非常适合用 3D 视角突围。`
        : `3D→2D 轻量化机会！平台已有 ${diffDim.length} 款 3D 同题材，但未检出明确 2D 同款${unknownHint}，适合做上手更快的 2D 小游戏。`;
  } else if (
    (sameDim.length >= 1 && (sameDimNotable >= 1 || sameDim.length >= 2 || makerCount >= 2)) ||
    (sameDim.length === 0 &&
      diffDim.length === 0 &&
      ((competitors.length >= 4 && makerCount >= 2) ||
        (competitors.length >= 3 && totalNotable >= 2) ||
        (competitors.length >= 2 && makerCount >= 2 && totalNotable >= 1))) ||
    (sameDim.length >= 1 && competitors.length >= 3 && totalNotable >= 2)
  ) {
    verdict = 'red_ocean';
    const dimBreakdown = [
      sameDim.length > 0 ? `${sameDim.length} 款同为 ${targetLabel}` : '',
      diffDim.length > 0 ? `${diffDim.length} 款为 ${otherLabel}` : '',
      makerCount > 0 ? `${makerCount} 款 TapTap 制造` : '',
    ]
      .filter(Boolean)
      .join('、');
    summary = `已撞车红海！全站查出 ${competitors.length} 款同题材游戏（${dimBreakdown || '多款高热已上线'}），代表作《${topTitle}》，建议避开或切换切入点。`;
  } else {
    verdict = 'moderate';
    summary =
      diffDim.length > 0 && sameDim.length === 0
        ? `潜在跨维机会（需核实画风）！未检出明确 ${targetLabel} 同款，已检出 ${diffDim.length} 款 ${otherLabel}${
            unknownDim.length > 0 ? ` 及 ${unknownDim.length} 款未标维度竞品` : ''
          }，点开竞品商店页确认它们不是 ${targetLabel} 即可升维切入。`
        : `全站存在 ${competitors.length} 款相近题材（${
            sameDim.length > 0 ? `含 ${sameDim.length} 款 ${targetLabel}` : '多为未标维度或轻度作品'
          }），如做此题需靠核心机制微创新拉开明显差距。`;
  }

  return {
    checkedAt: new Date().toISOString(),
    keywords,
    targetDimension,
    verdict,
    summary,
    totalMatched: competitors.length,
    sameDimCount: sameDim.length,
    otherDimCount: diffDim.length,
    unknownDimCount: unknownDim.length,
    makerCount,
    competitors: competitors.slice(0, 8),
  };
}

async function runSaturationCheckInternal(
  file: PersistedRadarFile,
  keywords: string[],
  targetDimension: SopGameDimension
): Promise<RadarSaturationCheck> {
  const cleanKws = Array.from(
    new Set(keywords.map((k) => String(k || '').trim()).filter((k) => k.length >= 2))
  ).slice(0, 2);

  if (cleanKws.length === 0) {
    return {
      checkedAt: new Date().toISOString(),
      keywords: [],
      targetDimension,
      verdict: 'unchecked',
      summary: '缺少有效查重关键词',
      totalMatched: 0,
      sameDimCount: 0,
      otherDimCount: 0,
      unknownDimCount: 0,
      makerCount: 0,
      competitors: [],
    };
  }

  const searchXua = buildSearchXua(file.uuid);
  const byId = new Map<string, RadarCompetitorItem>();

  // 1. Cross-check local cached 3 boards first (zero latency)
  const localAll = [...file.boards.hot, ...file.boards.new, ...file.boards.game_jam];
  for (const g of localAll) {
    if (cleanKws.some((kw) => isRelevantCompetitor(g.title, g.tags, g.recText, g.description, kw))) {
      const dimInfo = inferCompetitorDimension(g.title, g.tags, g.recText, g.description);
      if (!byId.has(g.id)) {
        byId.set(g.id, {
          id: g.id,
          title: g.title,
          icon: g.icon,
          hits: g.hits,
          fans: g.fans,
          score: g.score,
          tags: g.tags,
          recText: g.recText,
          description: g.description,
          isMaker: g.isMaker,
          isMiniApp: g.isMiniApp,
          detectedDimension: dimInfo.dimension,
          dimensionEvidence: dimInfo.evidence,
          storeUrl: g.storeUrl,
        });
      }
    }
  }

  // 2. Live TapTap full-site search (catches unpublished-to-top-boards & long-tail TapTap Maker games)
  let searchError: string | undefined;
  for (let i = 0; i < cleanKws.length; i++) {
    if (i > 0) await sleep(200);
    try {
      const found = await searchTapTapAppsByKeyword(cleanKws[i], searchXua, 8);
      for (const item of found) {
        const prev = byId.get(item.id);
        if (!prev || item.hits > prev.hits || item.fans > prev.fans) {
          byId.set(item.id, item);
        }
      }
    } catch (err: any) {
      searchError = err?.message || '全站查重请求失败';
      if (err instanceof RateLimitError) break;
    }
  }

  const mergedCompetitors = Array.from(byId.values()).sort(
    (a, b) => (b.hits + b.fans) - (a.hits + a.fans)
  );
  const verdictResult = judgeSaturation(cleanKws, targetDimension, mergedCompetitors);
  if (searchError && mergedCompetitors.length === 0) {
    verdictResult.error = searchError;
  }
  return verdictResult;
}

export async function checkRadarTopicSaturation(
  store: HubStore,
  req: RadarTopicCheckRequest
): Promise<RadarTopicCheckResult> {
  const file = loadRadarFile(store);
  try {
    const check = await runSaturationCheckInternal(file, req.keywords || [], req.targetDimension || '3d');
    if (req.ideaId) {
      const idx = file.savedIdeas.findIndex((x) => x.id === req.ideaId);
      if (idx >= 0) {
        file.savedIdeas[idx] = { ...file.savedIdeas[idx], saturation: check };
        saveRadarFile(store, file);
      }
    }
    return { ok: true, check };
  } catch (err: any) {
    return { ok: false, error: err?.message || '查重失败' };
  }
}

function parseIdeasFromAiResponse(
  rawIdeas: any[],
  req: RadarBrainstormRequest,
  refs: SopInspirationRef[],
  model: string | undefined,
  maxCount = 4
): RadarThemeIdea[] {
  const nowIso = new Date().toISOString();
  return rawIdeas
    .filter((x: any) => x && typeof x.title === 'string' && x.title.trim())
    .slice(0, maxCount)
    .map((x: any, idx: number) => {
      const dim = sanitizeDimension(x.dimension, req.dimensionPref);
      const persp = sanitizePerspective(x.perspective, dim);
      const orient = sanitizeOrientation(x.orientation, req.orientationPref);
      const genreTags = Array.isArray(x.genreTags)
        ? x.genreTags.map((t: any) => String(t || '').trim()).filter(Boolean).slice(0, 5)
        : [];
      const rawSearchKws = Array.isArray(x.searchKeywords)
        ? x.searchKeywords.map((k: any) => String(k || '').trim()).filter((k: string) => k.length >= 2).slice(0, 2)
        : [];
      const searchKeywords =
        rawSearchKws.length > 0 ? rawSearchKws : extractFallbackKeywords(String(x.title), genreTags);

      return {
        id: `idea-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: nowIso,
        title: String(x.title).trim(),
        tagline: String(x.tagline || '').trim(),
        genreTags,
        searchKeywords,
        dimension: dim,
        perspective: persp,
        orientation: orient,
        coreLoop: String(x.coreLoop || '').trim(),
        marketHook: String(x.marketHook || '').trim(),
        twist: String(x.twist || '').trim(),
        outOfScope: String(x.outOfScope || '').trim(),
        riskNote: String(x.riskNote || '').trim(),
        inspiredBy: refs,
        saved: true,
        model,
      };
    });
}

export async function brainstormRadarIdeas(
  store: HubStore,
  req: RadarBrainstormRequest,
  onProgress?: (p: RadarBrainstormProgress) => void
): Promise<RadarBrainstormResult> {
  const startedAt = Date.now();
  const config = store.getState().settings.ai;
  const refs = Array.isArray(req.references) ? req.references.slice(0, 6) : [];
  const focusTags = Array.isArray(req.focusTags) ? req.focusTags.slice(0, 8) : [];
  const autoCheck = req.autoCheckTapTap !== false;
  const autoExclude = autoCheck && req.autoExcludeSaturated !== false;
  const file = loadRadarFile(store);

  const dimRule =
    req.dimensionPref === '2d'
      ? '必须全部设计为 2D 平面小游戏（如果平台只有重度 3D 版而缺少轻量 2D 版，是绝佳跨维机会）'
      : req.dimensionPref === '3d'
      ? '必须全部设计为 3D 立体小游戏（优先第一人称或俯视角轻体量；特别鼓励寻找“平台已有 2D/像素/文字同款验证了热度，但还缺 3D 立体版”的升维机会！）'
      : '可根据题材特点灵活选择最适合的 2D 平面或 3D 立体路线';

  const orientRule =
    req.orientationPref === 'portrait'
      ? '必须适合竖屏单手操作（9:16）'
      : req.orientationPref === 'landscape'
      ? '必须适合横屏双手操作（16:9）'
      : '按玩法手感自由推荐横屏或竖屏';

  const scopeRule =
    req.scopePref === '2weeks'
      ? '1 人 2 周内可跑通 MVP 上架的极轻体量小游戏（严控美术与系统数量）'
      : '1 人 1 个月左右可打磨完成的精品独立小游戏';

  // Pull top 15 TapTap Maker titles already on charts so AI avoids cloning obvious existing hits
  const existingMakerTitles = Array.from(
    new Set(
      [...file.boards.hot, ...file.boards.new, ...file.boards.game_jam]
        .filter((g) => g.isMaker)
        .sort((a, b) => b.hits - a.hits)
        .slice(0, 18)
        .map((g) => g.title)
    )
  );

  const buildSystemPrompt = (countText: string) =>
    [
      '你是深耕 TapTap 小游戏（TapTap Maker / UrhoX）与独立游戏爆款立项的资深制作人，极其擅长发现「蓝海空缺」和「跨维度升维机会（如平台已有 2D 但缺 3D，或有 3D 但缺轻 2D）」。',
      `请结合当前 TapTap 热度榜真实数据与玩家偏好，为开发者构思 ${countText} 个「高传播、易上手、有差异化微创新、在 TapTap 上不与现有热门小游戏同维度撞车、个人开发者能做完」的新游戏立项提案。`,
      '反撞车核心铁律：',
      '1. 严格避开 TapTap 制造已经泛滥的老套职业模拟（如普通食堂打饭、地铁/机场普通安检、普通开挖掘机、普通超市收银、普通养鸡场、普通煎饼烧烤摆摊），除非你能给出真正跨维或极大反差的新鲜切入点！',
      '2. 特别欢迎两类黄金题材：① TapTap 全站尚无同款的冷门高共鸣微题材（蓝海空缺）；② 平台已有 2D/文字/像素版验证玩家爱玩、但尚无 3D 立体版（或反过来）的跨维度降维/升维题材！',
      '3. 每个提案必须提供 `searchKeywords`（1~2 个最精准的 2~5 字核心查重词，去掉花哨副标题，方便程序直接去 TapTap 全站搜索查重，例如 ["古籍修复", "修书模拟器"]、["夜班殡仪", "守夜人"]）。',
      '4. 绝不照搬大厂重度 MMO/抽卡，每个提案必须写清具体每秒操作的核心循环、首版砍范围建议和避坑风险。',
      '严格只输出合法 JSON 对象，不要输出任何额外说明文字。',
      'JSON 格式：',
      '{',
      '  "ideas": [',
      '    {',
      '      "title": "吸引人的暂定中文游戏名（4~12字）",',
      '      "tagline": "一句让人想点进来的商店宣传钩子（12~26字）",',
      '      "genreTags": ["标签1", "标签2", "标签3"],',
      '      "searchKeywords": ["核心查重词1(2~5字)", "核心查重词2(可选)"],',
      '      "dimension": "2d 或 3d",',
      '      "perspective": "3d选 fpv-3d/tps-3d/iso-3d；2d选 2d-cozy/2d-casual/2d-card/2d-action",',
      '      "orientation": "landscape 或 portrait",',
      '      "coreLoop": "30~75字，写清玩家扮演谁、反复做什么核心操作、获得什么即刻反馈与局内外成长",',
      '      "marketHook": "25~60字，说明借了当下哪股风或填补了什么 2D→3D/蓝海空缺",',
      '      "twist": "25~60字，相对现有爆款的 1~2 个差异化微创新记忆点",',
      '      "outOfScope": "20~55字，首版明确砍掉哪些大坑，确保 1 个人能顺利做完",',
      '      "riskNote": "15~45字，最需要注意的手感/留存/美术风险"',
      '    }',
      '  ]',
      '}',
    ].join('\n');

  const refLines = refs.map((r, i) => {
    const parts = [
      `${i + 1}. 《${r.title}》`,
      r.boardLabel ? `[${r.boardLabel}]` : '',
      r.hits ? `热度:${r.hits}` : '',
      r.score ? `评分:${r.score}` : '',
      r.tags && r.tags.length > 0 ? `标签:${r.tags.slice(0, 5).join('/')}` : '',
      r.recText ? `卖点:“${r.recText}”` : '',
    ].filter(Boolean);
    return parts.join(' | ');
  });

  const userExcludeList = Array.isArray(req.excludeTopics)
    ? req.excludeTopics.map((s) => String(s || '').trim()).filter(Boolean)
    : [];

  const baseUserPrompt = [
    `【开发者创作约束】`,
    `- 维度路线：${dimRule}`,
    `- 屏幕方向：${orientRule}`,
    `- 开发体量：${scopeRule}`,
    req.userIdeaHint?.trim() ? `- 开发者个人灵感/偏好：${req.userIdeaHint.trim()}` : '',
    focusTags.length > 0 ? `- 关注赛道标签：${focusTags.join('、')}` : '',
    '',
    refLines.length > 0 ? `【选中的热榜对标参考游戏（学习其爽点结构，不要直接换皮照抄）】\n${refLines.join('\n')}` : '',
    existingMakerTitles.length > 0
      ? `\n【TapTap 制造当前在榜已有游戏（严禁重复出相同题材）】\n${existingMakerTitles.map((t) => `《${t}》`).join('、')}`
      : '',
    userExcludeList.length > 0
      ? `\n【开发者明确要求排除的撞车/老题材】\n${userExcludeList.join('、')}`
      : '',
    req.trendSummary ? `\n【当前 TapTap 热度榜大盘趋势摘要】\n${req.trendSummary}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  onProgress?.({ stage: 'generating', message: 'AI 正在结合热榜风向构思 4 个新游戏题材...' });

  const aiRes = await runJsonChatCompletion({
    config,
    systemPrompt: buildSystemPrompt('4'),
    userPrompt: `${baseUserPrompt}\n\n请直接输出 4 个各具特色、避开撞车、落地性强的新游戏题材提案 JSON。`,
    effortOverride: req.reasoningEffort,
    temperature: 0.8,
    missingConfigHint:
      '尚未配置内置 AI 接口。你可以先使用左侧「复制题材策划提示词」粘贴给外部 AI，或前往「系统设置 → 内置 AI 创作与诊断引擎」配置 API Key / 本地 Ollama。',
  });

  if (!aiRes.ok || !aiRes.parsed) {
    return { ok: false, error: aiRes.error || 'AI 构思新题材失败' };
  }

  let candidates = parseIdeasFromAiResponse(
    Array.isArray(aiRes.parsed?.ideas) ? aiRes.parsed.ideas : [],
    req,
    refs,
    aiRes.model,
    4
  );
  if (candidates.length === 0) {
    return { ok: false, error: 'AI 未返回有效的新题材提案，请调整参考条件后重试' };
  }

  const excludedIdeas: RadarThemeIdea[] = [];
  let regeneratedCount = 0;

  if (autoCheck) {
    for (let i = 0; i < candidates.length; i++) {
      const idea = candidates[i];
      onProgress?.({
        stage: 'checking',
        current: i + 1,
        total: candidates.length,
        message: `正在 TapTap 全站查重 (${i + 1}/${candidates.length})：《${idea.title}》...`,
      });
      if (i > 0) await sleep(200);
      const kws =
        idea.searchKeywords && idea.searchKeywords.length > 0
          ? idea.searchKeywords
          : extractFallbackKeywords(idea.title, idea.genreTags);
      idea.saturation = await runSaturationCheckInternal(file, kws, idea.dimension);
    }

    // Stage 2: Automatically exclude red-ocean collisions and ask AI to replace them with verified fresh topics!
    if (autoExclude) {
      const passed: RadarThemeIdea[] = [];
      const redOnes: RadarThemeIdea[] = [];
      for (const idea of candidates) {
        if (idea.saturation?.verdict === 'red_ocean') {
          redOnes.push(idea);
        } else {
          passed.push(idea);
        }
      }

      if (redOnes.length > 0) {
        excludedIdeas.push(...redOnes);
        const needCount = Math.min(3, redOnes.length);
        onProgress?.({
          stage: 'regenerating',
          message: `已拦截 ${redOnes.length} 个 TapTap 撞车红海题材，正在让 AI 避开竞品补构思 ${needCount} 个蓝海/跨维新点子...`,
        });

        const collisionReport = redOnes
          .map((r) => {
            const comps = (r.saturation?.competitors || [])
              .slice(0, 3)
              .map(
                (c) =>
                  `《${c.title}》(${c.detectedDimension === 'unknown' ? '未标维度' : c.detectedDimension.toUpperCase()}${
                    c.isMaker ? '/TapTap制造' : ''
                  }/热${c.hits})`
              )
              .join('、');
            return `- 淘汰《${r.title}》（查重词：${(r.searchKeywords || []).join('/')}）→ 平台已有同款：${comps}`;
          })
          .join('\n');

        const keptTitles = passed.map((p) => `《${p.title}》`).join('、');
        const retryPrompt = [
          baseUserPrompt,
          '',
          `【刚刚被 TapTap 全站查重淘汰的撞车红海题材（严禁再出同类或换皮！）】`,
          collisionReport,
          keptTitles ? `\n【已保留提案（请不要与之重复）】：${keptTitles}` : '',
          '',
          `请重新构思 ${needCount} 个截然不同的新题材：优先挑选 TapTap 全站尚无同款的冷门高趣味场景，或“平台只有 2D 平面版、明显缺 3D 立体版”（或相反）的跨维空白机会，并输出 JSON。`,
        ]
          .filter(Boolean)
          .join('\n');

        const retryRes = await runJsonChatCompletion({
          config,
          systemPrompt: buildSystemPrompt(String(needCount)),
          userPrompt: retryPrompt,
          effortOverride: req.reasoningEffort,
          temperature: 0.85,
        });

        if (retryRes.ok && retryRes.parsed) {
          const replacements = parseIdeasFromAiResponse(
            Array.isArray(retryRes.parsed?.ideas) ? retryRes.parsed.ideas : [],
            req,
            refs,
            retryRes.model || aiRes.model,
            needCount
          );
          for (let j = 0; j < replacements.length; j++) {
            const rep = replacements[j];
            onProgress?.({
              stage: 'checking',
              current: j + 1,
              total: replacements.length,
              message: `正在复查补构思的新题材 (${j + 1}/${replacements.length})：《${rep.title}》...`,
            });
            await sleep(200);
            const kws =
              rep.searchKeywords && rep.searchKeywords.length > 0
                ? rep.searchKeywords
                : extractFallbackKeywords(rep.title, rep.genreTags);
            rep.saturation = await runSaturationCheckInternal(file, kws, rep.dimension);
            if (rep.saturation.verdict === 'red_ocean') {
              excludedIdeas.push(rep);
            } else {
              passed.push(rep);
              regeneratedCount++;
            }
          }
        }

        // If every single candidate was red_ocean, still return the top replacements/originals rather than empty error
        candidates = passed.length > 0 ? passed : candidates;
      }
    }

    // Sort results: Blue Ocean -> Dimension Gap (2D->3D!) -> Moderate -> Red Ocean
    const verdictRank: Record<SaturationVerdict, number> = {
      blue_ocean: 0,
      dimension_gap: 1,
      moderate: 2,
      unchecked: 3,
      red_ocean: 4,
    };
    candidates.sort(
      (a, b) =>
        verdictRank[a.saturation?.verdict || 'unchecked'] -
        verdictRank[b.saturation?.verdict || 'unchecked']
    );
  }

  // Persist final recommended ideas cleanly into radar-cache.json
  const latestFile = loadRadarFile(store);
  latestFile.savedIdeas = [...candidates, ...latestFile.savedIdeas].slice(0, MAX_SAVED_IDEAS);
  saveRadarFile(store, latestFile);

  onProgress?.({ stage: 'done', message: '题材构思与全站查重完成' });

  return {
    ok: true,
    ideas: candidates,
    excludedIdeas: excludedIdeas.length > 0 ? excludedIdeas : undefined,
    model: aiRes.model,
    durationMs: Date.now() - startedAt,
    regeneratedCount,
  };
}

export function saveRadarIdea(store: HubStore, idea: RadarThemeIdea): RadarThemeIdea[] {
  const file = loadRadarFile(store);
  const safeId = String(idea?.id || `idea-${Date.now()}`).slice(0, 80);
  const normalized: RadarThemeIdea = {
    ...idea,
    id: safeId,
    title: String(idea?.title || '').trim().slice(0, 80),
    tagline: String(idea?.tagline || '').trim().slice(0, 160),
    coreLoop: String(idea?.coreLoop || '').trim().slice(0, 600),
    marketHook: String(idea?.marketHook || '').trim().slice(0, 400),
    twist: String(idea?.twist || '').trim().slice(0, 400),
    outOfScope: String(idea?.outOfScope || '').trim().slice(0, 400),
    riskNote: String(idea?.riskNote || '').trim().slice(0, 400),
    saved: true,
  };
  const idx = file.savedIdeas.findIndex((x) => x.id === safeId);
  if (idx >= 0) {
    file.savedIdeas[idx] = normalized;
  } else {
    file.savedIdeas = [normalized, ...file.savedIdeas].slice(0, MAX_SAVED_IDEAS);
  }
  saveRadarFile(store, file);
  return file.savedIdeas;
}

export function deleteRadarIdea(store: HubStore, ideaId: string): RadarThemeIdea[] {
  const file = loadRadarFile(store);
  file.savedIdeas = file.savedIdeas.filter((x) => x.id !== ideaId);
  saveRadarFile(store, file);
  return file.savedIdeas;
}
