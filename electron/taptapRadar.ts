import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { runJsonChatCompletion } from './aiClient';
import { HubStore } from './store';
import { getLocalDateKey } from './taptapStats';
import {
  RadarBoardKey,
  RadarBrainstormRequest,
  RadarBrainstormResult,
  RadarCacheData,
  RadarCalendarData,
  RadarCalendarItem,
  RadarFetchProgress,
  RadarFetchResult,
  RadarGameItem,
  RadarHistorySnapshot,
  RadarThemeIdea,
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

export async function brainstormRadarIdeas(
  store: HubStore,
  req: RadarBrainstormRequest
): Promise<RadarBrainstormResult> {
  const config = store.getState().settings.ai;
  const refs = Array.isArray(req.references) ? req.references.slice(0, 6) : [];
  const focusTags = Array.isArray(req.focusTags) ? req.focusTags.slice(0, 8) : [];

  const dimRule =
    req.dimensionPref === '2d'
      ? '必须全部设计为 2D 平面小游戏'
      : req.dimensionPref === '3d'
      ? '必须全部设计为 3D 立体小游戏（优先第一人称或俯视角轻体量）'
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

  const systemPrompt = [
    '你是深耕 TapTap 小游戏（TapTap Maker / UrhoX）与独立游戏爆款立项的资深制作人。',
    '请结合当前 TapTap 热度榜真实数据与玩家偏好，为开发者构思 3~4 个「高传播、易上手、有差异化微创新、个人开发者能做完」的新游戏立项提案。',
    '核心原则：',
    '1. 绝不直接照搬大厂重度 MMO/二次元抽卡/重数值堆砌，聚焦“高记忆点题材 + 爽快核心循环 + 1 个鲜明微创新”。',
    '2. 每个提案的「一句话核心循环」必须具体到玩家每秒在做什么操作、获得什么爽感与成长。',
    '3. 明确给出「首版砍范围建议（outOfScope）」和「潜在风险提示（riskNote）」，防止新手做烂尾。',
    '严格只输出合法 JSON 对象，不要输出任何额外说明文字。',
    'JSON 格式：',
    '{',
    '  "ideas": [',
    '    {',
    '      "title": "吸引人的暂定中文游戏名（4~12字）",',
    '      "tagline": "一句让人想点进来的商店宣传钩子（12~26字）",',
    '      "genreTags": ["标签1", "标签2", "标签3"],',
    '      "dimension": "2d 或 3d",',
    '      "perspective": "3d选 fpv-3d/tps-3d/iso-3d；2d选 2d-cozy/2d-casual/2d-card/2d-action",',
    '      "orientation": "landscape 或 portrait",',
    '      "coreLoop": "30~75字，写清玩家扮演谁、反复做什么核心操作、获得什么即刻反馈与局内外成长",',
    '      "marketHook": "25~60字，说明借了当下热榜哪股风、为什么 TapTap 玩家会爱看爱点",',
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

  const userPrompt = [
    `【开发者创作约束】`,
    `- 维度路线：${dimRule}`,
    `- 屏幕方向：${orientRule}`,
    `- 开发体量：${scopeRule}`,
    req.userIdeaHint?.trim() ? `- 开发者个人灵感/偏好：${req.userIdeaHint.trim()}` : '',
    focusTags.length > 0 ? `- 关注赛道标签：${focusTags.join('、')}` : '',
    '',
    refLines.length > 0 ? `【选中的热榜对标参考游戏】\n${refLines.join('\n')}` : '',
    req.trendSummary ? `\n【当前 TapTap 热度榜大盘趋势摘要】\n${req.trendSummary}` : '',
    '',
    '请直接输出 3~4 个风格各异、落地性强的新游戏题材提案 JSON。',
  ]
    .filter(Boolean)
    .join('\n');

  const aiRes = await runJsonChatCompletion({
    config,
    systemPrompt,
    userPrompt,
    effortOverride: req.reasoningEffort,
    temperature: 0.75,
    missingConfigHint:
      '尚未配置内置 AI 接口。你可以先使用左侧「复制题材策划提示词」粘贴给外部 AI，或前往「系统设置 → 内置 AI 创作与诊断引擎」配置 API Key / 本地 Ollama。',
  });

  if (!aiRes.ok || !aiRes.parsed) {
    return { ok: false, error: aiRes.error || 'AI 构思新题材失败' };
  }

  const rawIdeas = Array.isArray(aiRes.parsed?.ideas) ? aiRes.parsed.ideas : [];
  const nowIso = new Date().toISOString();
  const ideas: RadarThemeIdea[] = rawIdeas
    .filter((x: any) => x && typeof x.title === 'string' && x.title.trim())
    .slice(0, 5)
    .map((x: any, idx: number) => {
      const dim = sanitizeDimension(x.dimension, req.dimensionPref);
      const persp = sanitizePerspective(x.perspective, dim);
      const orient = sanitizeOrientation(x.orientation, req.orientationPref);
      const genreTags = Array.isArray(x.genreTags)
        ? x.genreTags.map((t: any) => String(t || '').trim()).filter(Boolean).slice(0, 5)
        : [];
      return {
        id: `idea-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: nowIso,
        title: String(x.title).trim(),
        tagline: String(x.tagline || '').trim(),
        genreTags,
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
        model: aiRes.model,
      };
    });

  if (ideas.length === 0) {
    return { ok: false, error: 'AI 未返回有效的新题材提案，请调整参考条件后重试' };
  }

  // Persist generated ideas into radar-cache.json automatically so users never lose inspiration
  const file = loadRadarFile(store);
  file.savedIdeas = [...ideas, ...file.savedIdeas].slice(0, MAX_SAVED_IDEAS);
  saveRadarFile(store, file);

  return {
    ok: true,
    ideas,
    model: aiRes.model,
    durationMs: aiRes.durationMs,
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
