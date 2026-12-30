import { execFile } from 'child_process';
import { net } from 'electron';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import { HubStore, normalizeProjectId } from './store';
import {
  BundledSkillInfo,
  SkillClientId,
  SopBoardSaveResult,
  SopConnectResult,
  SopCreateGameOptions,
  SopCreateGameResult,
  SopDocItem,
  SopDraftSummary,
  SopFontDownloadProgress,
  SopGenerationPlan,
  SopLibraryData,
  SopLibraryResource,
  SopProjectBoard,
  SopReportItem,
  SopSkillInstallOptions,
  SopSkillInstallResult,
  SopStageItem,
} from './types';

const execFileAsync = promisify(execFile);

const BEGIN_MARKER = '<!-- taptap-maker-sop:begin -->';
const END_MARKER = '<!-- taptap-maker-sop:end -->';

export function resolveSopRoot(store: HubStore): {
  rootPath: string;
  source: 'custom' | 'local' | 'bundled';
} {
  const custom = store.getState().settings.sopPath?.trim();
  if (custom && fs.existsSync(custom)) {
    return { rootPath: path.resolve(custom), source: 'custom' };
  }

  // Portable bundled SOP (works out of the box on any machine cloning GitHub or running packaged exe)
  const bundledCandidates = [
    path.join(process.resourcesPath || '', 'sop'),
    path.join(__dirname, '..', 'sop'),
    path.join(process.cwd(), 'sop'),
  ];
  for (const c of bundledCandidates) {
    if (c && fs.existsSync(path.join(c, 'docs'))) {
      return { rootPath: path.resolve(c), source: 'bundled' };
    }
  }

  return { rootPath: path.join(__dirname, '..', 'sop'), source: 'bundled' };
}

export function getDataSopLibraryRoot(store: HubStore): string {
  const dataDir = path.dirname(store.getDataFilePath());
  return path.join(dataDir, 'sop-library');
}

export function resolveSopAssetFile(store: HubStore, relPath: string): string | null {
  const cleaned = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..') || path.isAbsolute(cleaned)) return null;

  const dataLibRoot = path.resolve(getDataSopLibraryRoot(store));
  const { rootPath } = resolveSopRoot(store);
  const resolvedSopRoot = path.resolve(rootPath);

  const candidates = [
    { base: dataLibRoot, full: path.resolve(dataLibRoot, cleaned) },
    { base: resolvedSopRoot, full: path.resolve(resolvedSopRoot, cleaned) },
  ];

  for (const { base, full } of candidates) {
    if (!full.toLowerCase().startsWith(base.toLowerCase())) continue;
    try {
      if (fs.existsSync(full) && fs.statSync(full).isFile()) {
        return full;
      }
    } catch {
      // continue
    }
  }
  return null;
}

function extractDocMeta(
  filePath: string,
  fallbackName: string
): { title: string; excerpt: string; searchText: string } {
  try {
    const raw = fs.readFileSync(filePath, 'utf-8').replace(/^\uFEFF/, '');
    const lines = raw.split(/\r?\n/);
    let title = fallbackName.replace(/\.md$/i, '');
    let excerpt = '';

    for (const line of lines) {
      const t = line.trim();
      if (!t || t.startsWith('---')) continue;
      if (t.startsWith('# ')) {
        title = t.replace(/^#\s+/, '').trim();
        continue;
      }
      if (!excerpt && !t.startsWith('#') && !t.startsWith('|') && !t.startsWith('```')) {
        excerpt = t
          .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
          .replace(/[*`>#]/g, '')
          .trim()
          .slice(0, 88);
        if (excerpt) break;
      }
    }

    const searchText = raw
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[#*|`>_-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    return { title, excerpt, searchText };
  } catch {
    return { title: fallbackName.replace(/\.md$/i, ''), excerpt: '', searchText: '' };
  }
}

function collectMarkdownDir(
  rootPath: string,
  relDir: string,
  category: SopDocItem['category']
): SopDocItem[] {
  const fullDir = path.join(rootPath, relDir);
  if (!fs.existsSync(fullDir)) return [];
  try {
    const entries = fs.readdirSync(fullDir, { withFileTypes: true });
    return entries
      .filter((e) => e.isFile() && e.name.endsWith('.md'))
      .map((e) => {
        const absPath = path.join(fullDir, e.name);
        const { title, excerpt, searchText } = extractDocMeta(absPath, e.name);
        const rel = path.join(relDir, e.name).replace(/\\/g, '/');
        return {
          id: rel,
          title,
          fileName: e.name,
          relativePath: rel,
          absPath,
          category,
          excerpt,
          searchText,
        };
      })
      .sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'));
  } catch {
    return [];
  }
}

function parseStagesFromFlowDoc(rootPath: string): SopStageItem[] {
  const flowPath = path.join(rootPath, 'docs', '流程', '总流程.md');
  if (!fs.existsSync(flowPath)) return [];
  try {
    const raw = fs.readFileSync(flowPath, 'utf-8').replace(/^\uFEFF/, '');
    const stages: SopStageItem[] = [];
    for (const line of raw.split(/\r?\n/)) {
      const t = line.trim();
      if (!t.startsWith('| ') || t.startsWith('| 阶段') || t.startsWith('|---') || t.startsWith('| :')) continue;
      const cells = t
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((c) => c.trim());
      if (cells.length === 5 && cells[0] && !/^[:\-\s]+$/.test(cells[0])) {
        stages.push({
          index: stages.length + 1,
          name: cells[0],
          input: cells[1],
          work: cells[2],
          pass: cells[3],
          fail: cells[4],
          requiresConfirm: cells[0].includes('确认') || cells[0].includes('上传'),
        });
      }
    }
    return stages;
  } catch {
    return [];
  }
}

function loadLibraryResources(
  store: HubStore,
  rootPath: string
): { sopVersion: string; resources: SopLibraryResource[] } {
  const manifestPath = path.join(rootPath, 'library', 'manifest.json');
  if (!fs.existsSync(manifestPath)) return { sopVersion: '3.0.0', resources: [] };
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf-8').replace(/^\uFEFF/, '')) as {
      sop_version?: string;
      items?: Array<Record<string, unknown>>;
    };
    const sopVersion = typeof parsed.sop_version === 'string' ? parsed.sop_version : '3.0.0';
    const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
    const resources = rawItems.map((item) => {
      const kind = String(item.kind || '');
      const fontPath = typeof item.font_path === 'string' ? item.font_path : undefined;
      const previewPath = typeof item.preview_path === 'string' ? item.preview_path : undefined;
      const rawFiles = Array.isArray(item.files) ? (item.files as Array<{ path?: string; bytes?: number }>) : [];
      const files = rawFiles
        .filter((f) => typeof f.path === 'string')
        .map((f) => {
          const rel = String(f.path);
          return {
            path: rel,
            name: path.basename(rel),
            bytes: Number(f.bytes || 0),
            exists: resolveSopAssetFile(store, rel) !== null,
          };
        });

      const previewExists = Boolean(previewPath && resolveSopAssetFile(store, previewPath));
      const installed =
        kind === 'font'
          ? Boolean(fontPath && resolveSopAssetFile(store, fontPath))
          : kind === 'paradigm'
          ? previewExists
          : files.some((f) => f.exists);

      const rawFc = item.font_check as Record<string, unknown> | undefined;
      const rawTokens =
        item.tokens && typeof item.tokens === 'object'
          ? (item.tokens as Record<string, string>)
          : undefined;

      const dimVal: '3d' | '2d' | undefined =
        item.dimension === '2d' ? '2d' : item.dimension === '3d' ? '3d' : undefined;
      const orientVal: 'landscape' | 'portrait' | undefined =
        item.orientation === 'portrait'
          ? 'portrait'
          : item.orientation === 'landscape'
          ? 'landscape'
          : kind === 'paradigm'
          ? 'landscape'
          : undefined;

      return {
        id: String(item.id || ''),
        kind,
        dimension: dimVal,
        orientation: orientVal,
        title: String(item.title || ''),
        tag: typeof item.tag === 'string' ? item.tag : undefined,
        role: typeof item.role === 'string' ? item.role : undefined,
        script: typeof item.script === 'string' ? item.script : undefined,
        recommendFor: typeof item.recommend_for === 'string' ? item.recommend_for : undefined,
        recommendedFonts: typeof item.recommended_fonts === 'string' ? item.recommended_fonts : undefined,
        layoutRules: Array.isArray(item.layout_rules)
          ? (item.layout_rules as unknown[]).map((r) => String(r))
          : undefined,
        tokens: rawTokens,
        source: String(item.source || ''),
        version: String(item.version || ''),
        downloadUrl: typeof item.download_url === 'string' ? item.download_url : undefined,
        fontPath,
        family: typeof item.family === 'string' ? item.family : undefined,
        usage: String(item.usage || ''),
        license: typeof item.license === 'string' ? item.license : undefined,
        previewPath,
        previewExists,
        verification: typeof item.verification === 'string' ? item.verification : undefined,
        fontCheck: rawFc
          ? {
              status: String(rawFc.status || ''),
              glyphs: typeof rawFc.glyphs === 'number' ? rawFc.glyphs : undefined,
              scope: typeof rawFc.scope === 'string' ? rawFc.scope : undefined,
            }
          : undefined,
        installed,
        files,
      };
    });
    return { sopVersion, resources };
  } catch {
    return { sopVersion: '3.0.0', resources: [] };
  }
}

function loadGenerationPlanByPaths(
  store: HubStore,
  candidates: string[]
): SopGenerationPlan | null {
  const planPath = candidates.find((p) => fs.existsSync(p));
  if (!planPath) return null;
  try {
    const rawJson = fs.readFileSync(planPath, 'utf-8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    const init = parsed.initial_request as Record<string, unknown> | undefined;
    const rawPrompts = Array.isArray(parsed.prompts)
      ? (parsed.prompts as Array<Record<string, unknown>>)
      : Array.isArray(parsed.remaining)
      ? (parsed.remaining as Array<Record<string, unknown>>)
      : [];
    const rawVisuals = Array.isArray(parsed.visual_artifacts)
      ? (parsed.visual_artifacts as Array<Record<string, unknown>>)
      : [];

    return {
      status: String(parsed.status || ''),
      sopVersion: typeof parsed.sop_version === 'string' ? parsed.sop_version : undefined,
      date: String(parsed.date || ''),
      theme: typeof parsed.theme === 'string' ? parsed.theme : undefined,
      subtitle: typeof parsed.subtitle === 'string' ? parsed.subtitle : undefined,
      styleAnchor: typeof parsed.style_anchor === 'string' ? parsed.style_anchor : undefined,
      decision: typeof parsed.decision === 'string' ? parsed.decision : undefined,
      visualArtifacts: rawVisuals.map((v) => {
        const rel = String(v.path || '');
        return {
          id: String(v.id || ''),
          step: String(v.step || ''),
          title: String(v.title || ''),
          badge: String(v.badge || ''),
          path: rel,
          exists: Boolean(rel && resolveSopAssetFile(store, rel)),
          summary: String(v.summary || ''),
        };
      }),
      designTokenLua: typeof parsed.design_token_lua === 'string' ? parsed.design_token_lua : undefined,
      initialRequest: init
        ? {
            name: String(init.name || ''),
            prompt: String(init.prompt || ''),
            aspectRatio: typeof init.aspect_ratio === 'string' ? init.aspect_ratio : undefined,
            targetSize: typeof init.target_size === 'string' ? init.target_size : undefined,
          }
        : undefined,
      remaining: rawPrompts.map((r) => ({
        id: String(r.id || ''),
        tool: String(r.tool || ''),
        targetSize: typeof r.target_size === 'string' ? r.target_size : undefined,
        transparent: typeof r.transparent === 'boolean' ? r.transparent : undefined,
        prompt: typeof r.prompt === 'string' ? r.prompt : undefined,
        title: typeof r.title === 'string' ? r.title : undefined,
        style: typeof r.style === 'string' ? r.style : undefined,
        sounds: Array.isArray(r.sounds)
          ? (r.sounds as Array<{ name: string; duration: number; text: string }>)
          : undefined,
      })),
      rawJson,
    };
  } catch {
    return null;
  }
}

function loadGenerationPlan(store: HubStore, rootPath: string): SopGenerationPlan | null {
  return loadGenerationPlanByPaths(store, [
    path.join(rootPath, 'samples', 'garage3d', 'generation-plan.json'),
    path.join(rootPath, 'samples', 'breakfast', 'generation-plan.json'),
  ]);
}

function loadGenerationPlan2d(store: HubStore, rootPath: string): SopGenerationPlan | null {
  return loadGenerationPlanByPaths(store, [
    path.join(rootPath, 'samples', 'teahouse2d', 'generation-plan.json'),
  ]);
}

function collectHtmlReports(rootPath: string): SopReportItem[] {
  const reports: SopReportItem[] = [];
  const folders: [string, SopReportItem['kind']][] = [
    ['qa-reports', 'qa'],
    ['diagnosis-reports', 'diagnosis'],
  ];

  for (const [sub, kind] of folders) {
    const dir = path.join(rootPath, sub);
    if (!fs.existsSync(dir)) continue;
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const e of entries) {
        if (!e.isFile() || !e.name.endsWith('.html')) continue;
        const absPath = path.join(dir, e.name);
        const st = fs.statSync(absPath);
        reports.push({
          id: `${sub}/${e.name}`,
          title: e.name.replace(/\.html$/i, ''),
          absPath,
          kind,
          updatedAt: st.mtime.toISOString(),
        });
      }
    } catch {
      // ignore
    }
  }

  reports.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  return reports.slice(0, 20);
}

export function getSopLibrary(store: HubStore): SopLibraryData {
  const { rootPath, source } = resolveSopRoot(store);
  const dataLibraryRoot = getDataSopLibraryRoot(store);
  const docs: SopDocItem[] = [];

  const rootFiles: [string, string, SopDocItem['category']][] = [
    ['README.md', 'SOP v3.0 一页速览', 'overview'],
    ['docs/流程/总流程.md', '6 阶段全生命周期总流程', 'flow'],
    ['library/使用与授权.md', '3D/2D UI 范式与开源字体授权', 'overview'],
    ['samples/garage3d/样例说明.md', '《霓虹快修站 3D》全链路样板', 'overview'],
    ['samples/teahouse2d/样例说明.md', '《花屿茶屋 2D》全链路样板', 'overview'],
    ['AGENTS.md', 'SOP 资料库工作约定', 'overview'],
  ];

  const addedRel = new Set<string>();
  for (const [rel, fallback, cat] of rootFiles) {
    const abs = path.join(rootPath, rel);
    if (fs.existsSync(abs)) {
      const { title, excerpt, searchText } = extractDocMeta(abs, fallback);
      docs.push({
        id: rel,
        title,
        fileName: path.basename(rel),
        relativePath: rel,
        absPath: abs,
        category: cat,
        excerpt,
        searchText,
      });
      addedRel.add(rel.replace(/\\/g, '/'));
    }
  }

  for (const item of collectMarkdownDir(rootPath, 'docs/流程', 'flow')) {
    if (!addedRel.has(item.relativePath)) docs.push(item);
  }
  for (const item of collectMarkdownDir(rootPath, 'docs/规范', 'spec')) {
    docs.push(item);
  }
  for (const item of collectMarkdownDir(rootPath, 'docs/模板', 'template')) {
    docs.push(item);
  }

  const stages = parseStagesFromFlowDoc(rootPath);
  const { sopVersion, resources } = loadLibraryResources(store, rootPath);
  const fontItems = resources.filter((r) => r.kind === 'font');
  const fontInstalledCount = fontItems.filter((r) => r.installed).length;
  const fontSpecimensAvailable = resolveSopAssetFile(store, 'library/font-specimens.png') !== null;
  const generationPlan = loadGenerationPlan(store, rootPath);
  const generationPlan2d = loadGenerationPlan2d(store, rootPath);
  const reports = collectHtmlReports(rootPath);
  const bundledSkills = listBundledSkills(store, rootPath);
  const defaultWorkspaceRoot = store.getState().roots[0] || '';

  return {
    sopVersion,
    rootPath,
    dataLibraryRoot,
    defaultWorkspaceRoot,
    source,
    docs,
    stages,
    resources,
    generationPlan,
    generationPlan2d,
    fontSpecimensAvailable,
    fontInstalledCount,
    fontTotalCount: fontItems.length,
    reports,
    bundledSkills,
  };
}

export function readSopDocument(store: HubStore, absPath: string): string {
  const { rootPath } = resolveSopRoot(store);
  const resolvedRoot = path.resolve(rootPath).toLowerCase();
  const resolvedTarget = path.resolve(absPath);
  if (!resolvedTarget.toLowerCase().startsWith(resolvedRoot)) {
    return '';
  }
  if (!fs.existsSync(resolvedTarget)) return '';
  try {
    return fs.readFileSync(resolvedTarget, 'utf-8').replace(/^\uFEFF/, '');
  } catch {
    return '';
  }
}

export function connectProjectToSop(
  store: HubStore,
  projectPath: string,
  mode: 'new' | 'existing'
): SopConnectResult {
  const { rootPath } = resolveSopRoot(store);
  const sop = path.resolve(rootPath);
  const project = path.resolve(projectPath);

  const fail = (error: string): SopConnectResult => ({
    ok: false,
    project,
    mode,
    created: [],
    unchanged: true,
    error,
  });

  const requiredFiles = [
    path.join(sop, 'README.md'),
    path.join(sop, 'docs', '流程', '项目接入.md'),
    path.join(sop, 'docs', '模板', '进度.md'),
    path.join(sop, 'docs', '模板', '设计决定.md'),
    path.join(sop, 'docs', '模板', '验收记录.md'),
  ];
  for (const rf of requiredFiles) {
    if (!fs.existsSync(rf)) {
      return fail(`SOP 模板文件缺失，未接入：${rf}`);
    }
  }

  if (!fs.existsSync(project) || !fs.statSync(project).isDirectory()) {
    return fail(`目标游戏目录不存在：${project}`);
  }
  if (
    project.toLowerCase() === sop.toLowerCase() ||
    project.toLowerCase().startsWith(sop.toLowerCase() + path.sep)
  ) {
    return fail('不能把 SOP 资料库目录本身当作正式游戏接入');
  }

  const stateDir = path.join(project, '.sop');
  const agentsPath = path.join(project, 'AGENTS.md');
  try {
    if (fs.existsSync(stateDir) && fs.lstatSync(stateDir).isSymbolicLink()) {
      return fail('.sop 为符号链接，请人工检查后接入');
    }
    if (fs.existsSync(agentsPath) && fs.lstatSync(agentsPath).isSymbolicLink()) {
      return fail('AGENTS.md 为符号链接，请人工检查后接入');
    }
    if (fs.existsSync(stateDir) && !fs.statSync(stateDir).isDirectory()) {
      return fail('.sop 已存在且不是目录');
    }

    const configPath = path.join(stateDir, 'project.json');
    const config = { sop_root: sop, sop_version: '3.0.0', mode };
    if (fs.existsSync(configPath)) {
      const prev = JSON.parse(fs.readFileSync(configPath, 'utf-8').replace(/^\uFEFF/, '')) as Record<
        string,
        unknown
      >;
      if (
        prev.sop_root !== config.sop_root ||
        prev.sop_version !== config.sop_version ||
        prev.mode !== config.mode
      ) {
        return fail('该项目已存在不同配置的 .sop/project.json，为保护已有记录未覆盖');
      }
    }

    const existingBuf = fs.existsSync(agentsPath) ? fs.readFileSync(agentsPath) : Buffer.alloc(0);
    const existingText = existingBuf.toString('utf-8').replace(/^\uFEFF/, '');
    const beginCount = existingText.split(BEGIN_MARKER).length - 1;
    const endCount = existingText.split(END_MARKER).length - 1;
    if (beginCount !== endCount || beginCount > 1) {
      return fail('AGENTS.md 中已有 SOP 边界标记异常，已停止修改');
    }

    const expectedSection = [
      BEGIN_MARKER,
      '## TapTap Maker SOP v3.0 入口（3D 优先精简版）',
      '',
      `- SOP 根目录：\`${sop}\`；项目配置与记录在 \`.sop/\`。`,
      '- 开始先读 SOP `README.md`、`docs/流程/项目接入.md` 及本项目 `.sop/进度.md`、`.sop/设计决定.md` 与实际代码，按需查阅对应规范，不机械重跑全流程。',
      '- 3D 优先节奏：先平面动线图 + 白模跑通走位/镜头/触发 → 选定 3D UI 范式与字体冻结 Token（A 定基线、B 直出）→ 分批闭环交付。',
      '- 生产避坑与 AI 防乱改：改前先读调用链、最小必要改动；强制 `dt` 钳制、多指 `touchId` 隔离、广告返回音频重建、4:3~20:9 与右上角胶囊避让、显式 `saveVersion` 老档迁移、LSP 0 警告。',
      '- 三道人工门禁：玩法确认、样板确认、**构建上传单独明确授权**（发版前必跑 `$taptap-maker-qa`，报告放项目外绝不污染包体）。',
      '- 严格区分 L1~L6 证据级别，不把低级校验混写成真机通过。',
      END_MARKER,
      '',
    ].join('\n');

    if (beginCount === 1) {
      const bIdx = existingText.indexOf(BEGIN_MARKER);
      const eIdx = existingText.indexOf(END_MARKER) + END_MARKER.length;
      const block = existingText.slice(bIdx, eIdx);
      if (!block.includes(sop)) {
        return fail('AGENTS.md 中已有入口指向另一套 SOP 路径，请人工确认迁移');
      }
    }

    fs.mkdirSync(stateDir, { recursive: true });
    const created: string[] = [];

    if (!fs.existsSync(configPath)) {
      fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n', 'utf-8');
      created.push('.sop/project.json');
    }

    const templateMap: [string, string][] = [
      ['进度.md', '进度.md'],
      ['设计决定.md', '设计决定.md'],
      ['验收.md', '验收记录.md'],
    ];
    for (const [destName, srcName] of templateMap) {
      const outPath = path.join(stateDir, destName);
      if (!fs.existsSync(outPath)) {
        let content = fs
          .readFileSync(path.join(sop, 'docs', '模板', srcName), 'utf-8')
          .replace(/^\uFEFF/, '');
        if (destName === '进度.md') {
          content = content.replace(
            '当前阶段：待评估',
            `当前阶段：${mode === 'new' ? '立项研究' : '已有项目现状评估'}`
          );
        }
        fs.writeFileSync(outPath, content, 'utf-8');
        created.push(`.sop/${destName}`);
      }
    }

    if (beginCount === 0) {
      const hasCrlf = existingBuf.includes(Buffer.from('\r\n'));
      const nl = hasCrlf ? '\r\n' : '\n';
      const endsWithNewline =
        existingBuf.length > 0 &&
        (existingBuf[existingBuf.length - 1] === 0x0a || existingBuf[existingBuf.length - 1] === 0x0d);
      const sep = existingBuf.length === 0 ? '' : endsWithNewline ? nl : nl + nl;
      const appendBuf = Buffer.from((sep + expectedSection).replace(/\n/g, nl), 'utf-8');
      fs.writeFileSync(agentsPath, Buffer.concat([existingBuf, appendBuf]));
      created.push('AGENTS.md');
    }

    return {
      ok: true,
      project,
      mode,
      created,
      unchanged: created.length === 0,
    };
  } catch (err) {
    return fail(err instanceof Error ? err.message : String(err));
  }
}

const BUNDLED_SKILL_CATALOG: {
  id: string;
  title: string;
  stageBadge: string;
  description: string;
}[] = [
  {
    id: 'taptap-maker-sop',
    title: '小游戏开发 SOP v3.0（3D 优先精简版）',
    stageBadge: '01~05 制作全流程',
    description:
      '6 阶段极简闭环：3D 平面动线与白模验证、4 大 3D UI 范式与 8 款商用字体、UrhoX 生产防线、老档直升与 OPT 变现。',
  },
  {
    id: 'taptap-maker-qa',
    title: '发布前全量 QA 自动闭环',
    stageBadge: '06 发版前体检',
    description:
      '内置静态审计脚本 + 8 大维度审查 + 老档直升评估 + 自动修复回归 + 单文件 HTML 验收看板生成器。',
  },
  {
    id: 'mini-game-version-ops',
    title: '新版本运营资料与头图',
    stageBadge: '06 商店运营物料',
    description:
      '按运营后台限长规范交付版本名/卖点/标签/更新重点，并产出游戏画风一致的 16:9 头图与 2.5:1 品牌专区图。',
  },
  {
    id: 'game-diagnosis',
    title: '线上数据深度诊断看板',
    stageBadge: '06 数据驱动迭代',
    description:
      '结合 GamePropel CLI 与源码只读核查留存/漏斗/关卡/广告，输出 ≤3 个高确定性优化点与交互 HTML 看板。',
  },
];

const SKILL_CLIENTS: SkillClientId[] = ['antigravity', 'codex', 'claude', 'cursor', 'dsh'];

function resolveSkillClientDir(target: SkillClientId): string {
  const home = os.homedir();
  switch (target) {
    case 'antigravity':
      return path.join(home, '.gemini', 'config', 'skills');
    case 'codex':
      return path.join(process.env.CODEX_HOME || path.join(home, '.codex'), 'skills');
    case 'claude':
      return path.join(home, '.claude', 'skills');
    case 'cursor':
      return path.join(home, '.cursor', 'skills');
    case 'dsh':
      return path.join(process.env.DSH_HOME || path.join(home, '.dsh'), 'skills');
  }
}

function resolveSkillSourceDir(activeSopRoot: string, skillId: string): string | null {
  const candidates = [
    path.join(activeSopRoot, 'skill', skillId),
    path.join(process.resourcesPath || '', 'sop', 'skill', skillId),
    path.join(__dirname, '..', 'sop', 'skill', skillId),
    path.join(process.cwd(), 'sop', 'skill', skillId),
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(path.join(c, 'SKILL.md'))) {
      return path.resolve(c);
    }
  }
  return null;
}

function collectSkillFiles(dir: string, base: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '__pycache__' || entry.name.endsWith('.pyc') || entry.name === '.DS_Store') {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSkillFiles(full, base));
    } else if (entry.isFile()) {
      out.push(path.relative(base, full));
    }
  }
  return out;
}

function renderSkillFileBytes(
  srcPath: string,
  relPath: string,
  destSkillDir: string,
  activeSopRoot: string
): Buffer {
  const raw = fs.readFileSync(srcPath);
  if (!relPath.toLowerCase().endsWith('.md')) return raw;
  const text = raw
    .toString('utf-8')
    .replace(/\{\{SKILL_ROOT\}\}/g, destSkillDir)
    .replace(/\{\{SOP_ROOT\}\}/g, activeSopRoot);
  return Buffer.from(text, 'utf-8');
}

function getSkillInstallStatus(
  srcDir: string,
  relFiles: string[],
  destSkillDir: string,
  activeSopRoot: string
): 'installed' | 'outdated' | 'missing' {
  if (!fs.existsSync(path.join(destSkillDir, 'SKILL.md'))) {
    return 'missing';
  }
  for (const rel of relFiles) {
    const outPath = path.join(destSkillDir, rel);
    if (!fs.existsSync(outPath)) return 'outdated';
    try {
      const expected = renderSkillFileBytes(
        path.join(srcDir, rel),
        rel,
        destSkillDir,
        activeSopRoot
      );
      const actual = fs.readFileSync(outPath);
      if (!actual.equals(expected)) return 'outdated';
    } catch {
      return 'outdated';
    }
  }
  return 'installed';
}

function listBundledSkills(store: HubStore, activeSopRoot: string): BundledSkillInfo[] {
  const results: BundledSkillInfo[] = [];
  for (const meta of BUNDLED_SKILL_CATALOG) {
    const srcDir = resolveSkillSourceDir(activeSopRoot, meta.id);
    if (!srcDir) continue;
    const relFiles = collectSkillFiles(srcDir, srcDir);
    const installedTargets = {} as Record<SkillClientId, 'installed' | 'outdated' | 'missing'>;
    for (const client of SKILL_CLIENTS) {
      const destSkillDir = path.join(resolveSkillClientDir(client), meta.id);
      installedTargets[client] = getSkillInstallStatus(
        srcDir,
        relFiles,
        destSkillDir,
        activeSopRoot
      );
    }
    results.push({
      id: meta.id,
      title: meta.title,
      stageBadge: meta.stageBadge,
      description: meta.description,
      fileCount: relFiles.length,
      installedTargets,
    });
  }
  return results;
}

export function installSopSkill(
  store: HubStore,
  options?: SopSkillInstallOptions
): SopSkillInstallResult {
  const { rootPath } = resolveSopRoot(store);
  const target: SkillClientId = options?.target || 'antigravity';
  const overwrite = options?.overwrite !== false;
  const wantedIds =
    options?.skillIds && options.skillIds.length > 0
      ? options.skillIds
      : BUNDLED_SKILL_CATALOG.map((s) => s.id);

  const clientSkillsDir = resolveSkillClientDir(target);
  const installedIds: string[] = [];
  const skippedIds: string[] = [];
  let totalFiles = 0;

  try {
    for (const skillId of wantedIds) {
      const srcDir = resolveSkillSourceDir(rootPath, skillId);
      if (!srcDir) {
        skippedIds.push(skillId);
        continue;
      }

      const destSkillDir = path.join(clientSkillsDir, skillId);
      const relFiles = collectSkillFiles(srcDir, srcDir);

      // Guard against symlinks before writing
      for (const rel of relFiles) {
        const outPath = path.join(destSkillDir, rel);
        if (fs.existsSync(outPath) && fs.lstatSync(outPath).isSymbolicLink()) {
          return { ok: false, target, error: `目标为符号链接，未覆盖：${outPath}` };
        }
      }

      if (!overwrite) {
        let differs = false;
        for (const rel of relFiles) {
          const outPath = path.join(destSkillDir, rel);
          if (fs.existsSync(outPath)) {
            const expected = renderSkillFileBytes(
              path.join(srcDir, rel),
              rel,
              destSkillDir,
              rootPath
            );
            if (!fs.readFileSync(outPath).equals(expected)) {
              differs = true;
              break;
            }
          }
        }
        if (differs) {
          skippedIds.push(skillId);
          continue;
        }
      }

      for (const rel of relFiles) {
        const outPath = path.join(destSkillDir, rel);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        const content = renderSkillFileBytes(
          path.join(srcDir, rel),
          rel,
          destSkillDir,
          rootPath
        );
        fs.writeFileSync(outPath, content);
        totalFiles++;
      }
      installedIds.push(skillId);
    }

    if (installedIds.length === 0 && skippedIds.length > 0) {
      return {
        ok: false,
        target,
        installedPath: clientSkillsDir,
        skippedIds,
        error: '检测到已有自定义版本且未启用覆盖，未写入任何技能',
      };
    }

    return {
      ok: true,
      target,
      installedPath: clientSkillsDir,
      installedIds,
      skippedIds,
      files: totalFiles,
    };
  } catch (err) {
    return { ok: false, target, error: err instanceof Error ? err.message : String(err) };
  }
}

async function fetchToFile(url: string, destPath: string): Promise<void> {
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error('无效的字体下载地址');
  }
  if (parsedUrl.protocol !== 'https:') {
    throw new Error('出于安全考虑，仅允许通过 HTTPS 协议下载开源字体');
  }
  const res = await net.fetch(parsedUrl.toString(), { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`下载失败 (${res.status}): ${url}`);
  }
  const ab = await res.arrayBuffer();
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const tmp = `${destPath}.part`;
  fs.writeFileSync(tmp, Buffer.from(ab));
  fs.renameSync(tmp, destPath);
}

const BOARD_BEGIN = '<!-- sop-board-sync:begin -->';
const BOARD_END = '<!-- sop-board-sync:end -->';

function createDefaultProjectBoard(dimension: '3d' | '2d' = '3d'): SopProjectBoard {
  const is2d = dimension === '2d';
  return {
    version: '3.0.0',
    boardSchemaVersion: 2,
    updatedAt: new Date().toISOString(),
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
          primary: '#F59E0B',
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

function hydrateBoard(raw: Partial<SopProjectBoard>): SopProjectBoard {
  const inferredDim: '3d' | '2d' =
    raw.dimension === '2d' || raw.dimension === '3d'
      ? raw.dimension
      : String(raw.perspective || '').startsWith('2d')
      ? '2d'
      : '3d';
  const def = createDefaultProjectBoard(inferredDim);
  const rawStep = Number(raw.currentStep || 1);
  // Seamless migration from legacy 6-step boards (no boardSchemaVersion) to 7-step boards
  const isLegacySchema = !raw.boardSchemaVersion || raw.boardSchemaVersion < 2;
  const migratedStep = isLegacySchema
    ? Math.min(7, Math.max(1, rawStep) + 1)
    : Math.min(7, Math.max(1, rawStep));

  return {
    ...def,
    ...raw,
    boardSchemaVersion: 2,
    currentStep: migratedStep,
    dimension: inferredDim,
    inspiration: raw.inspiration ? { ...raw.inspiration } : undefined,
    customColors: { ...def.customColors, ...(raw.customColors || {}) },
    checklist: { ...(raw.checklist || {}) },
    gates: {
      gameplay: { ...def.gates.gameplay, ...(raw.gates?.gameplay || {}) },
      verticalSlice: { ...def.gates.verticalSlice, ...(raw.gates?.verticalSlice || {}) },
      releaseCandidate: { ...def.gates.releaseCandidate, ...(raw.gates?.releaseCandidate || {}) },
    },
    batches: Array.isArray(raw.batches) ? raw.batches : def.batches,
    stepNotes: { ...(raw.stepNotes || {}) },
  };
}

export function getSopProjectBoard(projectPath: string): SopProjectBoard {
  const def = createDefaultProjectBoard('3d');
  if (!projectPath || !fs.existsSync(projectPath)) return def;
  const boardPath = path.join(projectPath, '.sop', 'board.json');
  if (!fs.existsSync(boardPath)) return def;
  try {
    const raw = JSON.parse(fs.readFileSync(boardPath, 'utf-8').replace(/^\uFEFF/, '')) as Partial<SopProjectBoard>;
    return hydrateBoard(raw);
  } catch {
    return def;
  }
}

function upsertManagedSection(filePath: string, sectionContent: string): void {
  const existing = fs.existsSync(filePath)
    ? fs.readFileSync(filePath, 'utf-8').replace(/^\uFEFF/, '')
    : '';
  const block = `${BOARD_BEGIN}\n${sectionContent.trim()}\n${BOARD_END}\n`;
  if (existing.includes(BOARD_BEGIN) && existing.includes(BOARD_END)) {
    const bIdx = existing.indexOf(BOARD_BEGIN);
    const eIdx = existing.indexOf(BOARD_END) + BOARD_END.length;
    const next = existing.slice(0, bIdx) + block.trimEnd() + existing.slice(eIdx);
    fs.writeFileSync(filePath, next, 'utf-8');
  } else {
    const sep = existing.length === 0 ? '' : existing.endsWith('\n') ? '\n' : '\n\n';
    fs.writeFileSync(filePath, existing + sep + block, 'utf-8');
  }
}

export function saveSopProjectBoard(
  store: HubStore,
  projectPath: string,
  board: SopProjectBoard,
  syncMarkdown = false
): SopBoardSaveResult {
  try {
    if (!projectPath || !fs.existsSync(projectPath) || !fs.statSync(projectPath).isDirectory()) {
      return { ok: false, error: '目标游戏目录不存在' };
    }
    const { rootPath } = resolveSopRoot(store);
    const resolvedProject = path.resolve(projectPath);
    const resolvedSop = path.resolve(rootPath);
    if (
      resolvedProject.toLowerCase() === resolvedSop.toLowerCase() ||
      resolvedProject.toLowerCase().startsWith(resolvedSop.toLowerCase() + path.sep)
    ) {
      return { ok: false, error: '不能将 SOP 资料库自身作为游戏推进目录' };
    }

    const stateDir = path.join(resolvedProject, '.sop');
    if (fs.existsSync(stateDir) && fs.lstatSync(stateDir).isSymbolicLink()) {
      return { ok: false, error: '.sop 为符号链接，已保护中止' };
    }
    fs.mkdirSync(stateDir, { recursive: true });

    const nextBoard: SopProjectBoard = {
      ...board,
      version: '3.0.0',
      boardSchemaVersion: 2,
      updatedAt: new Date().toISOString(),
    };
    const boardPath = path.join(stateDir, 'board.json');
    fs.writeFileSync(boardPath, JSON.stringify(nextBoard, null, 2) + '\n', 'utf-8');

    const syncedDocs: string[] = ['.sop/board.json'];
    if (syncMarkdown) {
      const is2d = nextBoard.dimension === '2d';
      const stageNames = is2d
        ? [
            '01 找题材与立项构思',
            '02 核心循环与 2D 色块原型',
            '03 玩法方向确认（门禁①）',
            '04 2D 视觉范式、字体与首局样板',
            '05 样板确认并冻结 Token（门禁②）',
            '06 分批闭环开发与 2D 工程防线',
            '07 全量 QA、授权发版与上线复盘（门禁③）',
          ]
        : [
            '01 找题材与立项构思',
            '02 核心循环与 3D 白模原型',
            '03 玩法方向确认（门禁①）',
            '04 3D 视觉范式、字体与首局样板',
            '05 样板确认并冻结 Token（门禁②）',
            '06 分批闭环开发与 UrhoX 防线',
            '07 全量 QA、授权发版与上线复盘（门禁③）',
          ];
      const stepLabel = stageNames[Math.max(0, Math.min(6, (nextBoard.currentStep || 1) - 1))];
      const perspMap: Record<string, string> = {
        'fpv-3d': '第一人称 3D（FPV）',
        'tps-3d': '第三人称 3D',
        'iso-3d': '斜 45° / 俯视 3D',
        '2d-cozy': '2D 平面 · 模拟经营',
        '2d-casual': '2D 平面 · 合成消除',
        '2d-card': '2D 平面 · 策略卡牌',
        '2d-action': '2D 平面 · 动作探索',
        '2d': '2D 平面',
      };
      const renderMap: Record<string, string> = {
        hybrid: '底层画布 + Yoga UI 混合渲染',
        yoga: '纯 Yoga UI 组件库',
        nanovg: '纯 NanoVG 手绘',
      };
      const doneChecks = Object.values(nextBoard.checklist).filter(Boolean).length;
      const totalChecks = Math.max(Object.keys(nextBoard.checklist).length, 29);

      const progressBlock = [
        '## GameHub 7 步做游戏向导快照',
        `- 更新时间：${nextBoard.updatedAt.slice(0, 16).replace('T', ' ')}`,
        `- 制作路线：**${is2d ? '2D 平面游戏' : '3D 立体游戏'}** · 当前阶段：**${stepLabel}**（清单完成 ${doneChecks}/${totalChecks}）`,
        `- 门禁① 玩法确认：${nextBoard.gates.gameplay.approved ? `已确认（${nextBoard.gates.gameplay.approvedAt?.slice(0, 10) || ''}）` : '待确认'}`,
        `- 门禁② 样板冻结：${nextBoard.gates.verticalSlice.approved ? `已确认（${nextBoard.gates.verticalSlice.approvedAt?.slice(0, 10) || ''}）` : '待确认'}`,
        `- 门禁③ 发布候选：${nextBoard.gates.releaseCandidate.approved ? `已确认（${nextBoard.gates.releaseCandidate.approvedAt?.slice(0, 10) || ''}）· 上传仍须单独授权` : '待确认'}`,
        '- 当前闭环批次：',
        ...nextBoard.batches.map((b) => `  - [${b.done ? 'x' : ' '}] ${b.title}`),
      ].join('\n');

      const insp = nextBoard.inspiration;
      const refNames = (insp?.referenceGames || []).map((g) => `《${g.title}》`).join('、');
      const decisionBlock = [
        '## GameHub 7 步做游戏冻结决策',
        ...(nextBoard.genre ? [`- 题材方向：${nextBoard.genre}`] : []),
        ...(refNames ? [`- 风向标对标参考：${refNames}`] : []),
        ...(insp?.marketHook ? [`- 市场切入点：${insp.marketHook}`] : []),
        ...(insp?.twist ? [`- 差异化微创新：${insp.twist}`] : []),
        `- 维度与视角：${is2d ? '2D 平面' : '3D 立体'} · ${perspMap[nextBoard.perspective] || nextBoard.perspective} · ${nextBoard.orientation === 'portrait' ? '竖屏 9:16' : '横屏 16:9'}`,
        ...(is2d && nextBoard.renderMode2d ? [`- 2D 渲染方案：${renderMap[nextBoard.renderMode2d] || nextBoard.renderMode2d}`] : []),
        `- 一句话核心循环：${nextBoard.coreLoop || '待填写'}`,
        `- 本版本明确不做：${nextBoard.outOfScope || '待填写'}`,
        `- 选定 UI 范式：\`${nextBoard.paradigmId}\``,
        `- 冻结字体：主力 \`${nextBoard.fontPrimary}\` + 标题/数字 \`${nextBoard.fontAccent}\``,
        `- 冻结色板：底 \`${nextBoard.customColors.surface}\` / 卡片 \`${nextBoard.customColors.card}\` / 主色 \`${nextBoard.customColors.primary}\` / 强调 \`${nextBoard.customColors.accent}\``,
      ].join('\n');

      upsertManagedSection(path.join(stateDir, '进度.md'), progressBlock);
      upsertManagedSection(path.join(stateDir, '设计决定.md'), decisionBlock);
      syncedDocs.push('.sop/进度.md', '.sop/设计决定.md');
    }

    return { ok: true, board: nextBoard, syncedDocs };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

function getSopDraftsDir(store: HubStore): string {
  const dataDir = path.dirname(store.getDataFilePath());
  return path.join(dataDir, 'sop-drafts');
}

function sanitizeDraftId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return cleaned || `draft-${Date.now()}`;
}

export function listSopDrafts(store: HubStore): SopDraftSummary[] {
  const dir = getSopDraftsDir(store);
  if (!fs.existsSync(dir)) return [];
  const results: SopDraftSummary[] = [];
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const id = entry.name.replace(/\.json$/i, '');
      const full = path.join(dir, entry.name);
      try {
        const parsed = hydrateBoard(
          JSON.parse(fs.readFileSync(full, 'utf-8').replace(/^\uFEFF/, '')) as Partial<SopProjectBoard>
        );
        const doneChecks = Object.values(parsed.checklist || {}).filter(Boolean).length;
        results.push({
          id,
          name: parsed.gameName?.trim() || '未命名新游企划',
          genre: parsed.genre?.trim() || undefined,
          coreLoop: parsed.coreLoop?.trim() || undefined,
          dimension: parsed.dimension,
          perspective: parsed.perspective,
          orientation: parsed.orientation,
          currentStep: parsed.currentStep || 1,
          doneChecks,
          totalChecks: 29,
          updatedAt: parsed.updatedAt || fs.statSync(full).mtime.toISOString(),
        });
      } catch {
        // skip corrupted draft
      }
    }
  } catch {
    return [];
  }
  results.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  return results;
}

export function getSopDraft(store: HubStore, draftId: string): SopProjectBoard {
  const id = sanitizeDraftId(draftId);
  const full = path.join(getSopDraftsDir(store), `${id}.json`);
  if (!fs.existsSync(full)) return createDefaultProjectBoard('3d');
  try {
    const raw = JSON.parse(fs.readFileSync(full, 'utf-8').replace(/^\uFEFF/, '')) as Partial<SopProjectBoard>;
    return hydrateBoard(raw);
  } catch {
    return createDefaultProjectBoard('3d');
  }
}

export function saveSopDraft(
  store: HubStore,
  draftId: string,
  board: SopProjectBoard
): SopBoardSaveResult {
  try {
    const dir = getSopDraftsDir(store);
    fs.mkdirSync(dir, { recursive: true });
    const id = sanitizeDraftId(draftId);
    const nextBoard: SopProjectBoard = {
      ...board,
      version: '3.0.0',
      boardSchemaVersion: 2,
      updatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(nextBoard, null, 2) + '\n', 'utf-8');
    return { ok: true, board: nextBoard };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function deleteSopDraft(store: HubStore, draftId: string): boolean {
  try {
    const id = sanitizeDraftId(draftId);
    const full = path.join(getSopDraftsDir(store), `${id}.json`);
    if (fs.existsSync(full)) fs.unlinkSync(full);
    return true;
  } catch {
    return false;
  }
}

function sanitizeFolderName(name: string): string {
  return name
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\.+$/g, '')
    .trim();
}

export function createSopGameProject(
  store: HubStore,
  options: SopCreateGameOptions
): SopCreateGameResult {
  try {
    const displayName = (options.name || '').trim();
    if (!displayName) {
      return { ok: false, error: '请先输入新游戏的名称' };
    }
    const rawFolder = (options.folderName || displayName).trim();
    const safeFolder = sanitizeFolderName(rawFolder);
    if (!safeFolder || safeFolder === '.' || safeFolder === '..') {
      return { ok: false, error: '文件夹名称不合法，请避免特殊符号' };
    }

    const parentDir = (options.parentDir || store.getState().roots[0] || '').trim();
    if (!parentDir || !fs.existsSync(parentDir) || !fs.statSync(parentDir).isDirectory()) {
      return { ok: false, error: '请先选择有效的游戏存放目录（或先在首页添加游戏根目录）' };
    }

    const resolvedParent = path.resolve(parentDir);
    const { rootPath: sopRoot } = resolveSopRoot(store);
    const projectPath = path.resolve(resolvedParent, safeFolder);
    if (!projectPath.toLowerCase().startsWith(resolvedParent.toLowerCase() + path.sep)) {
      return { ok: false, error: '路径校验失败，拒绝越界创建' };
    }
    if (
      projectPath.toLowerCase() === path.resolve(sopRoot).toLowerCase() ||
      projectPath.toLowerCase().startsWith(path.resolve(sopRoot).toLowerCase() + path.sep)
    ) {
      return { ok: false, error: '不能在 SOP 资料库内部创建游戏项目' };
    }
    if (fs.existsSync(projectPath)) {
      return { ok: false, error: `目录已存在：${projectPath}，请更换项目名或目录名` };
    }

    fs.mkdirSync(projectPath, { recursive: true });
    const conn = connectProjectToSop(store, projectPath, 'new');
    if (!conn.ok) {
      return { ok: false, error: conn.error || '初始化 .sop 失败' };
    }

    const boardToSave: SopProjectBoard = {
      ...options.board,
      gameName: displayName,
      version: '3.0.0',
      boardSchemaVersion: 2,
      updatedAt: new Date().toISOString(),
    };
    const saved = saveSopProjectBoard(store, projectPath, boardToSave, true);
    if (!saved.ok) {
      return { ok: false, error: saved.error || '写入立项配置失败' };
    }

    // Register initial metadata in GameHub store under 'concept' (立项)
    store.updateProjectMeta(projectPath, {
      displayName,
      stage: 'concept',
    });

    // If parentDir is not yet in roots, add it so scanner discovers the new game automatically
    const roots = store.getState().roots;
    const parentLower = resolvedParent.toLowerCase();
    const alreadyInRoot = roots.some(
      (r) =>
        path.resolve(r).toLowerCase() === parentLower ||
        parentLower.startsWith(path.resolve(r).toLowerCase() + path.sep)
    );
    if (!alreadyInRoot) {
      store.addRoot(resolvedParent);
    }

    if (options.draftId) {
      deleteSopDraft(store, options.draftId);
    }

    return {
      ok: true,
      projectPath,
      projectId: normalizeProjectId(projectPath),
      created: [...conn.created, ...(saved.syncedDocs || [])],
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function downloadSopFonts(
  store: HubStore,
  onProgress: (p: SopFontDownloadProgress) => void
): Promise<{ ok: boolean; installed: number; total: number; error?: string }> {
  const lib = getSopLibrary(store);
  const fonts = lib.resources.filter((r) => r.kind === 'font' && r.fontPath && r.downloadUrl);
  const dataRoot = getDataSopLibraryRoot(store);
  let installed = 0;

  try {
    for (let i = 0; i < fonts.length; i++) {
      const item = fonts[i];
      const relFont = item.fontPath!;
      if (resolveSopAssetFile(store, relFont)) {
        installed++;
        onProgress({
          current: i + 1,
          total: fonts.length,
          label: `${item.title}（已就绪）`,
          status: 'downloading',
        });
        continue;
      }

      onProgress({
        current: i + 1,
        total: fonts.length,
        label: `正在下载 ${item.title}...`,
        status: 'downloading',
      });

      const targetFontFile = path.join(dataRoot, relFont);
      if (item.downloadUrl!.toLowerCase().endsWith('.zip')) {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamehub-font-'));
        const zipPath = path.join(tmpDir, 'font.zip');
        const extractDir = path.join(tmpDir, 'out');
        try {
          await fetchToFile(item.downloadUrl!, zipPath);
          onProgress({
            current: i + 1,
            total: fonts.length,
            label: `正在解压 ${item.title}...`,
            status: 'extracting',
          });
          await execFileAsync(
            'powershell.exe',
            [
              '-NoProfile',
              '-Command',
              `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`,
            ],
            { windowsHide: true }
          );
          const wantedName = path.basename(relFont).toLowerCase();
          const findMatch = (dir: string): string | null => {
            for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
              if (entry.name === '__MACOSX' || entry.name.startsWith('._')) continue;
              const full = path.join(dir, entry.name);
              if (entry.isDirectory()) {
                const hit = findMatch(full);
                if (hit) return hit;
              } else if (entry.name.toLowerCase() === wantedName) {
                return full;
              }
            }
            return null;
          };
          const found = findMatch(extractDir);
          const resolvedExtract = path.resolve(extractDir).toLowerCase();
          if (
            !found ||
            !path.resolve(found).toLowerCase().startsWith(resolvedExtract + path.sep)
          ) {
            throw new Error(`压缩包中未找到合法字体文件 ${path.basename(relFont)}`);
          }
          fs.mkdirSync(path.dirname(targetFontFile), { recursive: true });
          fs.copyFileSync(found, targetFontFile);
        } finally {
          fs.rmSync(tmpDir, { recursive: true, force: true });
        }
      } else {
        await fetchToFile(item.downloadUrl!, targetFontFile);
      }

      installed++;
    }

    onProgress({
      current: fonts.length,
      total: fonts.length,
      label: `全部 ${fonts.length} 款开源游戏字体已就绪`,
      status: 'done',
    });
    return { ok: true, installed, total: fonts.length };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    onProgress({
      current: installed,
      total: fonts.length,
      label: '字体下载中断',
      status: 'error',
      error: msg,
    });
    return { ok: false, installed, total: fonts.length, error: msg };
  }
}
