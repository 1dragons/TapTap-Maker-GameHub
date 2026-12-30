import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Bot,
  Box,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileBarChart2,
  FileText,
  FolderOpen,
  Gamepad2,
  Loader2,
  Maximize2,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  ProjectCardData,
  SkillClientId,
  SopDocItem,
  SopFontDownloadProgress,
  SopLibraryData,
  SopStageItem,
} from '../types';
import { formatShortDate, mediaUrl, sopAssetUrl } from '../utils';
import { MermaidDiagram } from './MermaidDiagram';
import { SopWorkbenchPanel } from './SopWorkbenchPanel';

type PlaybookTabId = 'home' | 'library' | 'samples' | 'manual' | 'start';

interface SopCenterViewProps {
  projects: ProjectCardData[];
  theme: 'light' | 'dark';
  initialProjectId?: string | null;
  initialDraftId?: string | null;
  initialStep?: number | null;
  initialTab?: PlaybookTabId | null;
  navigationNonce?: number;
  onSelectProject: (id: string) => void;
  onOpenRadar: () => void;
  onRefreshProjects: () => Promise<void>;
}

const CAT_LABELS: Record<SopDocItem['category'], string> = {
  flow: '流程',
  spec: '规范',
  template: '模板',
  overview: '说明',
};

const FONT_PRESETS = [
  { label: '3D 模拟经营', text: '星光烘焙屋 3D｜今日现烤牛角包已出炉' },
  { label: '2D 治愈茶屋', text: '花屿茶屋｜抹茶瑞士卷与草莓大福新鲜上架' },
  { label: '2D 策略卡牌', text: '星穹秘境｜星光飞弹造成 14 点伤害' },
  { label: '动作竞速 HUD', text: '极速冲刺｜COMBO x24  186 KM/H' },
];

type FontPreviewBg = 'hud-dark' | 'hud-stroke' | 'card';

const SKILL_CLIENT_OPTIONS: { id: SkillClientId; label: string; pathHint: string }[] = [
  { id: 'antigravity', label: 'Antigravity', pathHint: '~/.gemini/config/skills' },
  { id: 'codex', label: 'Codex', pathHint: '~/.codex/skills' },
  { id: 'claude', label: 'Claude Code', pathHint: '~/.claude/skills' },
  { id: 'cursor', label: 'Cursor', pathHint: '~/.cursor/skills' },
  { id: 'dsh', label: 'DeepSeek Harness', pathHint: '~/.dsh/skills' },
];

function resolveRelativeDocId(currentRelPath: string, href: string): string {
  const cleanHref = href.split('#')[0].split('?')[0].trim();
  if (!cleanHref) return '';
  const baseParts = currentRelPath.replace(/\\/g, '/').split('/');
  baseParts.pop();
  for (const seg of cleanHref.replace(/\\/g, '/').split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') baseParts.pop();
    else baseParts.push(seg);
  }
  return baseParts.join('/');
}

function renderInline(
  text: string,
  currentRelPath: string,
  onNavigateLink: (href: string, currentRel: string) => void
): React.ReactNode {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded text-[11.5px] font-mono"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            color: 'var(--accent-primary)',
          }}
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={idx} className="font-semibold" style={{ color: 'var(--text-primary)' }}>
          {part.slice(2, -2)}
        </strong>
      );
    }
    const linkMatch = part.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (linkMatch) {
      const [, label, href] = linkMatch;
      return (
        <button
          key={idx}
          type="button"
          onClick={() => onNavigateLink(href, currentRelPath)}
          className="inline font-medium underline underline-offset-2 hover:opacity-80 cursor-pointer"
          style={{ color: 'var(--accent-primary)' }}
        >
          {label}
        </button>
      );
    }
    return part;
  });
}

const RichMarkdown: React.FC<{
  content: string;
  currentRelPath: string;
  theme: 'light' | 'dark';
  onNavigateLink: (href: string, currentRel: string) => void;
}> = ({ content, currentRelPath, theme, onNavigateLink }) => {
  const blocks = useMemo(() => {
    const lines = content.split(/\r?\n/);
    const out: React.ReactNode[] = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      if (trimmed.startsWith('```')) {
        const lang = trimmed.slice(3).trim().toLowerCase();
        const codeLines: string[] = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          codeLines.push(lines[i]);
          i++;
        }
        i++;
        if (lang === 'mermaid') {
          out.push(<MermaidDiagram key={`mmd-${i}`} code={codeLines.join('\n')} theme={theme} />);
        } else {
          out.push(
            <pre
              key={`code-${i}`}
              className="p-3.5 rounded-xl text-[11.5px] font-mono overflow-x-auto border my-3 leading-relaxed"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)',
              }}
            >
              <code>{codeLines.join('\n')}</code>
            </pre>
          );
        }
        continue;
      }

      if (trimmed.startsWith('|') && i + 1 < lines.length && lines[i + 1].trim().startsWith('|')) {
        const headerCells = trimmed
          .split('|')
          .slice(1, -1)
          .map((s) => s.trim());
        i += 2;
        const bodyRows: string[][] = [];
        while (i < lines.length && lines[i].trim().startsWith('|')) {
          bodyRows.push(
            lines[i]
              .trim()
              .split('|')
              .slice(1, -1)
              .map((s) => s.trim())
          );
          i++;
        }
        out.push(
          <div
            key={`tbl-${i}`}
            className="my-3.5 rounded-xl border overflow-x-auto"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr
                  className="border-b"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {headerCells.map((h, hi) => (
                    <th key={hi} className="px-3 py-2.5 font-semibold whitespace-nowrap">
                      {renderInline(h, currentRelPath, onNavigateLink)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {bodyRows.map((row, ri) => (
                  <tr
                    key={ri}
                    className="border-b last:border-b-0"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    {row.map((cell, ci) => (
                      <td
                        key={ci}
                        className="px-3 py-2.5 align-top leading-relaxed"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {renderInline(cell, currentRelPath, onNavigateLink)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        continue;
      }

      if (trimmed.startsWith('# ')) {
        out.push(
          <h1 key={`h1-${i}`} className="text-[20px] font-bold tracking-tight mt-1 mb-3">
            {renderInline(trimmed.slice(2), currentRelPath, onNavigateLink)}
          </h1>
        );
        i++;
        continue;
      }
      if (trimmed.startsWith('## ')) {
        out.push(
          <h2
            key={`h2-${i}`}
            className="text-[15.5px] font-semibold mt-7 mb-2.5 pb-1.5 border-b"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            {renderInline(trimmed.slice(3), currentRelPath, onNavigateLink)}
          </h2>
        );
        i++;
        continue;
      }
      if (trimmed.startsWith('### ')) {
        out.push(
          <h3
            key={`h3-${i}`}
            className="text-[13.5px] font-semibold mt-4 mb-1.5"
            style={{ color: 'var(--text-primary)' }}
          >
            {renderInline(trimmed.slice(4), currentRelPath, onNavigateLink)}
          </h3>
        );
        i++;
        continue;
      }

      if (trimmed.startsWith('> ')) {
        out.push(
          <blockquote
            key={`bq-${i}`}
            className="my-3 pl-3.5 py-2 rounded-r-lg border-l-2 text-xs leading-relaxed"
            style={{
              borderColor: 'var(--accent-primary)',
              backgroundColor: 'var(--bg-elevated)',
              color: 'var(--text-secondary)',
            }}
          >
            {renderInline(trimmed.slice(2), currentRelPath, onNavigateLink)}
          </blockquote>
        );
        i++;
        continue;
      }

      if (/^---+$/.test(trimmed)) {
        out.push(
          <hr key={`hr-${i}`} className="my-5 border-t" style={{ borderColor: 'var(--border-subtle)' }} />
        );
        i++;
        continue;
      }

      if (/^([-*]|\d+\.)\s+/.test(trimmed)) {
        const listItems: { text: string; checked?: boolean; num?: string }[] = [];
        while (i < lines.length && /^([-*]|\d+\.)\s+/.test(lines[i].trim())) {
          const rawLine = lines[i].trim();
          const numMatch = rawLine.match(/^(\d+\.)\s+(.+)$/);
          const itemLine = rawLine.replace(/^([-*]|\d+\.)\s+/, '');
          const cbMatch = itemLine.match(/^\[([ xX])\]\s+(.+)$/);
          if (cbMatch) {
            listItems.push({ text: cbMatch[2], checked: cbMatch[1].toLowerCase() === 'x' });
          } else {
            listItems.push({ text: itemLine, num: numMatch ? numMatch[1] : undefined });
          }
          i++;
        }
        out.push(
          <ul key={`ul-${i}`} className="my-2.5 space-y-1.5 pl-0.5">
            {listItems.map((li, liIdx) => (
              <li
                key={liIdx}
                className="flex items-start gap-2.5 text-[13px] leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                {li.checked !== undefined ? (
                  <span
                    className="mt-1 w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 border"
                    style={{
                      backgroundColor: li.checked ? '#10B981' : 'transparent',
                      borderColor: li.checked ? '#10B981' : 'var(--border-strong)',
                      color: '#fff',
                    }}
                  >
                    {li.checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                  </span>
                ) : li.num ? (
                  <span
                    className="text-[11.5px] font-mono font-medium shrink-0 mt-0.5 min-w-[18px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {li.num}
                  </span>
                ) : (
                  <span
                    className="mt-2 w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: 'var(--text-muted)', opacity: 0.6 }}
                  />
                )}
                <span className="flex-1">{renderInline(li.text, currentRelPath, onNavigateLink)}</span>
              </li>
            ))}
          </ul>
        );
        continue;
      }

      out.push(
        <p
          key={`p-${i}`}
          className="my-2.5 text-[13px] leading-7"
          style={{ color: 'var(--text-secondary)' }}
        >
          {renderInline(trimmed, currentRelPath, onNavigateLink)}
        </p>
      );
      i++;
    }

    return out;
  }, [content, currentRelPath, theme, onNavigateLink]);

  return <div className="space-y-0.5">{blocks}</div>;
};

export const SopCenterView: React.FC<SopCenterViewProps> = ({
  projects,
  theme,
  initialProjectId,
  initialDraftId,
  initialStep,
  initialTab,
  navigationNonce,
  onSelectProject,
  onOpenRadar,
  onRefreshProjects,
}) => {
  const [activeTab, setActiveTab] = useState<PlaybookTabId>(initialTab || 'home');
  const [workbenchProjectId, setWorkbenchProjectId] = useState<string | null>(initialProjectId || null);
  const [workbenchDraftId, setWorkbenchDraftId] = useState<string | null>(initialDraftId || null);
  const [workbenchStep, setWorkbenchStep] = useState<number | null>(initialStep || null);
  const [library, setLibrary] = useState<SopLibraryData | null>(null);
  const [selectedDoc, setSelectedDoc] = useState<SopDocItem | null>(null);
  const [docContent, setDocContent] = useState('');
  const [docLoading, setDocLoading] = useState(false);

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
    if (initialDraftId) {
      setWorkbenchDraftId(initialDraftId);
      setWorkbenchProjectId(null);
      setActiveTab('home');
    } else if (initialProjectId) {
      setWorkbenchProjectId(initialProjectId);
      setWorkbenchDraftId(null);
      setActiveTab('home');
    } else {
      setWorkbenchDraftId(null);
      setWorkbenchProjectId(null);
    }
    setWorkbenchStep(initialStep || null);
  }, [initialProjectId, initialDraftId, initialStep, initialTab, navigationNonce]);

  // Collapsible 6-stage quick reference under workbench
  const [showStageMap, setShowStageMap] = useState(false);
  const [selectedStage, setSelectedStage] = useState<SopStageItem | null>(null);

  // Global full-text search
  const [globalSearch, setGlobalSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  // Manual category filter
  const [catFilter, setCatFilter] = useState<'all' | SopDocItem['category']>('all');

  // Font specimen tester
  const [fontSampleText, setFontSampleText] = useState(FONT_PRESETS[0].text);
  const [fontPreviewBg, setFontPreviewBg] = useState<FontPreviewBg>('hud-dark');
  const [fontCacheBust, setFontCacheBust] = useState(1);
  const [downloadingFonts, setDownloadingFonts] = useState(false);
  const [fontProgress, setFontProgress] = useState<SopFontDownloadProgress | null>(null);

  // Fullscreen image lightbox
  const [lightbox, setLightbox] = useState<{ src: string; title: string; subtitle?: string } | null>(null);

  // Samples expandable drawers & 3D/2D + orientation filters
  const [paradigmDimFilter, setParadigmDimFilter] = useState<'all' | '3d' | '2d'>('all');
  const [paradigmOrientFilter, setParadigmOrientFilter] = useState<'all' | 'landscape' | 'portrait'>('all');
  const [sampleDim, setSampleDim] = useState<'3d' | '2d'>('3d');
  const [expandedPromptId, setExpandedPromptId] = useState<string | null>('p-scene-anchor');
  const [showLuaToken, setShowLuaToken] = useState(false);
  const [showRawPlan, setShowRawPlan] = useState(false);

  // Actions & toast feedback
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [connectingKey, setConnectingKey] = useState<string | null>(null);
  const [installingSkill, setInstallingSkill] = useState(false);
  const [installingSkillId, setInstallingSkillId] = useState<string | null>(null);
  const [skillClient, setSkillClient] = useState<SkillClientId>('antigravity');
  const [toastMsg, setToastMsg] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null);

  const showToast = (text: string, kind: 'ok' | 'err' = 'ok') => {
    setToastMsg({ text, kind });
    setTimeout(() => {
      setToastMsg((prev) => (prev?.text === text ? null : prev));
    }, 3000);
  };

  const loadLibrary = async () => {
    const lib = await window.gameHub.getSopLibrary();
    setLibrary(lib);
    return lib;
  };

  useEffect(() => {
    loadLibrary();
    const unsub = window.gameHub.onSopFontProgress((p) => {
      setFontProgress(p);
    });
    return () => unsub();
  }, []);

  // Auto-select default doc when entering Manual tab so reader is immediately ready
  useEffect(() => {
    if (activeTab === 'manual' && !selectedDoc && library && library.docs.length > 0) {
      const preferred =
        library.docs.find((d) => d.relativePath.includes('总流程')) ||
        library.docs.find((d) => d.category === 'flow') ||
        library.docs[0];
      setSelectedDoc(preferred);
    }
  }, [activeTab, selectedDoc, library]);

  // Inject @font-face for installed SOP fonts
  useEffect(() => {
    if (!library) return;
    const styleId = 'gamehub-sop-fonts-style';
    let styleEl = document.getElementById(styleId) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      document.head.appendChild(styleEl);
    }
    const rules: string[] = [];
    for (const item of library.resources) {
      if (item.kind === 'font' && item.installed && item.family && item.fontPath) {
        const url = sopAssetUrl(item.fontPath, fontCacheBust);
        if (!url) continue;
        rules.push(
          `@font-face { font-family: "SopFont_${item.family}"; src: url("${url}"); font-weight: 400 800; font-display: swap; }`
        );
      }
    }
    styleEl.textContent = rules.join('\n');
  }, [library, fontCacheBust]);

  // '/' shortcut focuses search; Escape closes lightbox/search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && lightbox) {
        setLightbox(null);
        return;
      }
      if (
        e.key === '/' &&
        !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName || '')
      ) {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === 'Escape' && searchFocused) {
        setSearchFocused(false);
        searchRef.current?.blur();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [searchFocused, lightbox]);

  useEffect(() => {
    if (!selectedDoc) return;
    setDocLoading(true);
    window.gameHub
      .readSopDoc(selectedDoc.absPath)
      .then((txt) => setDocContent(txt))
      .finally(() => setDocLoading(false));
  }, [selectedDoc?.absPath]);

  const activeProjects = useMemo(() => projects.filter((p) => !p.archived), [projects]);
  const sopConnected = useMemo(
    () => activeProjects.filter((p) => p.sop.hasSop),
    [activeProjects]
  );

  const paradigmItems = useMemo(
    () => (library?.resources || []).filter((r) => r.kind === 'paradigm'),
    [library]
  );
  const referenceItems = useMemo(
    () => (library?.resources || []).filter((r) => r.kind === 'reference'),
    [library]
  );
  const fontItems = useMemo(
    () => (library?.resources || []).filter((r) => r.kind === 'font'),
    [library]
  );

  const openDocById = (relId: string) => {
    if (!library) return;
    const norm = relId.replace(/\\/g, '/').toLowerCase();
    const target = library.docs.find(
      (d) =>
        d.relativePath.toLowerCase() === norm ||
        d.id.toLowerCase() === norm ||
        d.fileName.toLowerCase() === norm
    );
    if (target) {
      setSelectedDoc(target);
      setActiveTab('manual');
      setSearchFocused(false);
    }
  };

  const handleNavigateMarkdownLink = (href: string, currentRel: string) => {
    if (/^https?:\/\//i.test(href)) {
      window.gameHub.openExternal(href);
      return;
    }
    const resolved = resolveRelativeDocId(currentRel, href);
    if (resolved.toLowerCase().endsWith('.md')) {
      openDocById(resolved);
    } else if (resolved) {
      window.gameHub.openSopAsset(resolved);
    }
  };

  const searchMatches = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q || !library) return [];
    const terms = q.split(/\s+/).filter(Boolean);
    return library.docs
      .filter((d) => {
        const haystack = `${d.title} ${d.relativePath} ${d.searchText}`.toLowerCase();
        return terms.every((t) => haystack.includes(t));
      })
      .slice(0, 12)
      .map((d) => {
        const lower = d.searchText.toLowerCase();
        const idx = lower.indexOf(terms[0]);
        const snippet =
          idx >= 0
            ? d.searchText.slice(Math.max(0, idx - 24), idx + 92)
            : d.excerpt || d.searchText.slice(0, 92);
        return { doc: d, snippet };
      });
  }, [globalSearch, library]);

  const filteredManualDocs = useMemo(() => {
    if (!library) return [];
    return library.docs.filter((d) => catFilter === 'all' || d.category === catFilter);
  }, [library, catFilter]);

  const copyText = (key: string, text: string, label = '已复制到剪贴板') => {
    navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    showToast(label);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
  };

  const handleConnectProject = async (project: ProjectCardData, mode: 'new' | 'existing') => {
    const key = `${project.id}:${mode}`;
    setConnectingKey(key);
    try {
      const res = await window.gameHub.connectProjectSop(project.path, mode);
      if (res.ok) {
        showToast(
          res.unchanged
            ? `《${project.name}》已接入 SOP`
            : `《${project.name}》接入成功`
        );
        await onRefreshProjects();
      } else {
        showToast(res.error || '接入失败，已保留原文件', 'err');
      }
    } finally {
      setConnectingKey(null);
    }
  };

  const handleInstallSkills = async (skillIds?: string[]) => {
    const isAll = !skillIds || skillIds.length === 0;
    if (isAll) setInstallingSkill(true);
    else setInstallingSkillId(skillIds[0]);
    try {
      const res = await window.gameHub.installSopSkill({
        target: skillClient,
        skillIds,
        overwrite: true,
      });
      if (res.ok) {
        await loadLibrary();
        const clientLabel =
          SKILL_CLIENT_OPTIONS.find((c) => c.id === skillClient)?.label || skillClient;
        const count = res.installedIds?.length || 1;
        showToast(`已将 ${count} 套技能同步至 ${clientLabel}，新对话生效`);
      } else {
        showToast(res.error || '安装技能失败', 'err');
      }
    } finally {
      setInstallingSkill(false);
      setInstallingSkillId(null);
    }
  };

  const handleDownloadFonts = async () => {
    const total = library?.fontTotalCount || 8;
    setDownloadingFonts(true);
    setFontProgress({ current: 0, total, label: '正在连接开源字体仓库...', status: 'downloading' });
    try {
      const res = await window.gameHub.downloadSopFonts();
      if (res.ok) {
        setFontCacheBust((v) => v + 1);
        await loadLibrary();
        showToast(`全部 ${res.installed} 款开源字体已就绪`);
      } else {
        showToast(res.error || '字体下载失败，请检查网络连接', 'err');
      }
    } finally {
      setDownloadingFonts(false);
    }
  };

  const activeSopPath = library?.rootPath || '<SOP根目录>';

  const aiPrompts = useMemo(
    () => [
      {
        key: 'new3d',
        tag: '从零做 3D',
        title: '从平面动线与 3D 白模起步',
        text: `使用 $taptap-maker-sop 从零启动 3D 游戏（SOP：${activeSopPath}）。我的第一人称 3D 游戏想法是：……。先用 1 句话定核心循环并画平面分区动线图，用白模跑通走位、滑屏转视角与中心射线交互，确认好玩后再上美术。`,
      },
      {
        key: 'new2d',
        tag: '从零做 2D 平面',
        title: '从逻辑安全区与 2D 色块原型起步',
        text: `使用 $taptap-maker-sop 从零启动 2D 平面游戏（SOP：${activeSopPath}）。我的 2D 游戏想法是：……。按《2D平面与美术交互.md》先选定底层画布 + Yoga UI 混合架构与 4:3/16:9/20:9 安全区，用色块跑通核心点击/拖拽/合成循环，确认好玩后再出正式美术。`,
      },
      {
        key: 'existing',
        tag: '已有老项目',
        title: '保留原架构，盘点推进',
        text: `使用 $taptap-maker-sop 为当前已有 Maker 游戏接入 ${activeSopPath}。保留现有设计、未提交工作与正式存档，先快速盘点 5 项现状并提出最值得优先修的一段体验。`,
      },
      {
        key: 'qa',
        tag: '发版前体检',
        title: '全量 QA 自动修清并验老档',
        text: '使用 $taptap-maker-qa 对当前项目做发布前全量 QA 体检、老档直升评估与自动修复回归，输出 HTML 看板到项目外目录（未明确授权前严禁构建上传）。',
      },
    ],
    [activeSopPath]
  );

  const navTabs: { id: PlaybookTabId; label: string }[] = [
    { id: 'home', label: '7 步做游戏向导' },
    { id: 'library', label: 'UI 与字体' },
    { id: 'samples', label: '视觉样板' },
    { id: 'manual', label: '手册' },
    { id: 'start', label: '技能与接入' },
  ];

  const activeSamplePlan =
    sampleDim === '2d' ? library?.generationPlan2d || null : library?.generationPlan || null;

  const filteredParadigmItems = useMemo(() => {
    return paradigmItems.filter((item) => {
      const dimOk =
        paradigmDimFilter === 'all' || (item.dimension || '3d') === paradigmDimFilter;
      const orientOk =
        paradigmOrientFilter === 'all' || (item.orientation || 'landscape') === paradigmOrientFilter;
      return dimOk && orientOk;
    });
  }, [paradigmItems, paradigmDimFilter, paradigmOrientFilter]);

  const landscapeParadigms = useMemo(
    () => filteredParadigmItems.filter((item) => (item.orientation || 'landscape') === 'landscape'),
    [filteredParadigmItems]
  );
  const portraitParadigms = useMemo(
    () => filteredParadigmItems.filter((item) => item.orientation === 'portrait'),
    [filteredParadigmItems]
  );

  const activeClientLabel =
    SKILL_CLIENT_OPTIONS.find((c) => c.id === skillClient)?.label || skillClient;

  return (
    <div className="max-w-[1360px] mx-auto px-6 py-4 space-y-5 relative">
      {/* Single-Row Clean macOS Segmented Navigation + Compact Inline Search */}
      <div className="flex items-center justify-between gap-3 flex-wrap relative z-20">
        <nav
          className="inline-flex items-center p-1 rounded-xl border"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          {navTabs.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id)}
                className="px-3.5 py-1.5 rounded-lg text-[12.5px] font-medium transition-all cursor-pointer whitespace-nowrap"
                style={
                  active
                    ? {
                        backgroundColor: 'var(--bg-surface-strong)',
                        color: 'var(--text-primary)',
                        boxShadow: 'var(--card-shadow)',
                        fontWeight: 600,
                      }
                    : {
                        color: 'var(--text-secondary)',
                      }
                }
              >
                {t.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-3">
          <span
            className="text-[11px] font-mono hidden md:inline"
            style={{ color: 'var(--text-muted)' }}
          >
            SOP v{library?.sopVersion || '3.0.0'}
          </span>

          <div className="relative w-[220px] sm:w-[250px]">
            <Search
              className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              ref={searchRef}
              type="text"
              value={globalSearch}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setTimeout(() => setSearchFocused(false), 180)}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder="搜索规范与文档..."
              className="w-full h-8 pl-8 pr-7 rounded-xl text-xs outline-none transition-all"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-subtle)',
              }}
            />
            <kbd
              className="absolute right-2 top-1/2 -translate-y-1/2 px-1 py-0.5 rounded text-[9.5px] font-mono border pointer-events-none"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-muted)',
              }}
            >
              /
            </kbd>

            {searchFocused && globalSearch.trim().length > 0 && (
              <div
                className="absolute right-0 top-10 w-[440px] max-w-[90vw] max-h-[400px] overflow-y-auto rounded-2xl border shadow-xl p-1.5 space-y-0.5 z-50"
                style={{
                  backgroundColor: 'var(--bg-surface-strong)',
                  borderColor: 'var(--border-strong)',
                }}
              >
                {searchMatches.length > 0 ? (
                  searchMatches.map(({ doc, snippet }) => (
                    <button
                      key={doc.id}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        openDocById(doc.relativePath);
                        setGlobalSearch('');
                      }}
                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold truncate">{doc.title}</span>
                        <span
                          className="text-[10.5px] shrink-0"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {CAT_LABELS[doc.category]}
                        </span>
                      </div>
                      <p
                        className="text-[11px] line-clamp-2 mt-0.5 leading-relaxed"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {snippet}...
                      </p>
                    </button>
                  ))
                ) : (
                  <div className="px-3 py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                    没有找到相关文档，试试搜索“存档”“安全区”“字体”或“广告”。
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ==================== TAB 1: 实战推进 ==================== */}
      {activeTab === 'home' && (
        <div className="space-y-4">
          <SopWorkbenchPanel
            projects={projects}
            library={library}
            theme={theme}
            initialProjectId={workbenchProjectId}
            initialDraftId={workbenchDraftId}
            initialStep={workbenchStep}
            navigationNonce={navigationNonce}
            onOpenRadar={onOpenRadar}
            onSelectProjectDetail={onSelectProject}
            onRefreshProjects={onRefreshProjects}
            onOpenDoc={openDocById}
            onSwitchTab={setActiveTab}
            onOpenLightbox={setLightbox}
            onToast={showToast}
          />

          {/* Quiet Collapsible 6-Stage Reference */}
          <div className="glass-card rounded-2xl overflow-hidden">
            <button
              onClick={() => setShowStageMap((v) => !v)}
              className="w-full px-5 py-3 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors"
            >
              <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                展开 6 阶段标准对照表（输入 / 交付 / 通过依据 / 回退处理）
              </span>
              <ChevronDown
                className={`w-4 h-4 transition-transform ${showStageMap ? 'rotate-180' : ''}`}
                style={{ color: 'var(--text-muted)' }}
              />
            </button>

            {showStageMap && (
              <div
                className="px-5 pb-5 pt-3 border-t space-y-3"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {(library?.stages || []).map((stage) => {
                    const isSelected = selectedStage?.index === stage.index;
                    return (
                      <button
                        key={stage.index}
                        onClick={() => setSelectedStage(isSelected ? null : stage)}
                        className="rounded-xl p-3.5 text-left transition-all cursor-pointer border"
                        style={{
                          backgroundColor: isSelected
                            ? 'var(--bg-surface-strong)'
                            : 'var(--bg-elevated)',
                          borderColor: isSelected
                            ? 'var(--accent-primary)'
                            : 'var(--border-subtle)',
                        }}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span
                            className="text-[11px] font-mono tabular-nums"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            0{stage.index}
                          </span>
                          {stage.requiresConfirm && (
                            <span
                              className="text-[10.5px] font-medium"
                              style={{ color: 'var(--accent-primary)' }}
                            >
                              人审门禁
                            </span>
                          )}
                        </div>
                        <div className="text-[13px] font-semibold mb-1 flex items-center justify-between">
                          <span>{stage.name}</span>
                          <ChevronRight
                            className={`w-3.5 h-3.5 transition-transform ${
                              isSelected ? 'rotate-90' : 'opacity-40'
                            }`}
                          />
                        </div>
                        <p
                          className="text-[11.5px] leading-relaxed line-clamp-2"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {stage.work}
                        </p>
                      </button>
                    );
                  })}
                </div>

                {selectedStage && (
                  <div
                    className="p-4 rounded-xl border space-y-3"
                    style={{
                      borderColor: 'var(--border-strong)',
                      backgroundColor: 'var(--bg-surface-strong)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-sm font-semibold">{selectedStage.name}</span>
                      <button
                        onClick={() => openDocById('docs/流程/总流程.md')}
                        className="text-xs font-medium cursor-pointer hover:underline inline-flex items-center gap-1"
                        style={{ color: 'var(--accent-primary)' }}
                      >
                        <span>查看流程图</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      {[
                        { k: '输入', v: selectedStage.input },
                        { k: '工作与交付', v: selectedStage.work },
                        { k: '通过依据', v: selectedStage.pass },
                        { k: '不通过时', v: selectedStage.fail },
                      ].map((row) => (
                        <div key={row.k} className="space-y-0.5">
                          <div className="font-medium" style={{ color: 'var(--text-primary)' }}>
                            {row.k}
                          </div>
                          <div className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                            {row.v}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB 2: UI 与字体 ==================== */}
      {activeTab === 'library' && (
        <div className="space-y-8">
          {/* Section 1: 16 3D/2D × Landscape/Portrait UI Paradigms */}
          <section className="space-y-4">
            <div className="flex items-end justify-between gap-4 flex-wrap px-0.5">
              <div>
                <h2 className="text-[18px] font-bold tracking-tight">
                  3D 与 2D 平面 UI 视觉范式（横屏 + 竖屏）
                </h2>
                <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                  覆盖 3D 立体与 2D 平面、横屏 16:9 与竖屏 9:16 单手全场景共 {paradigmItems.length} 套纯中文实图范式，立项任选 1 套锁定基线与 Token。
                </p>
              </div>
              <div className="flex items-center gap-2.5 flex-wrap shrink-0">
                <div
                  className="inline-flex p-0.5 rounded-lg border text-xs"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {(
                    [
                      { id: 'all', label: `全部 (${paradigmItems.length})` },
                      { id: '3d', label: '3D 立体' },
                      { id: '2d', label: '2D 平面' },
                    ] as const
                  ).map((f) => {
                    const active = paradigmDimFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        onClick={() => setParadigmDimFilter(f.id)}
                        className="px-2.5 py-1 rounded-md font-medium cursor-pointer transition-all"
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
                        {f.label}
                      </button>
                    );
                  })}
                </div>

                <div
                  className="inline-flex p-0.5 rounded-lg border text-xs"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {(
                    [
                      { id: 'all', label: '全方向' },
                      { id: 'landscape', label: '横屏 16:9' },
                      { id: 'portrait', label: '竖屏 9:16' },
                    ] as const
                  ).map((o) => {
                    const active = paradigmOrientFilter === o.id;
                    return (
                      <button
                        key={o.id}
                        onClick={() => setParadigmOrientFilter(o.id)}
                        className="px-2.5 py-1 rounded-md font-medium cursor-pointer transition-all"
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

                <button
                  onClick={() =>
                    openDocById(
                      paradigmDimFilter === '2d'
                        ? 'docs/规范/2D平面与美术交互.md'
                        : 'docs/规范/3D界面与交互.md'
                    )
                  }
                  className="text-xs font-medium cursor-pointer hover:underline inline-flex items-center gap-1"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  <span>{paradigmDimFilter === '2d' ? '2D 规范' : 'UI 规范'}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Landscape 16:9 Gallery */}
            {landscapeParadigms.length > 0 && (
              <div className="space-y-2.5">
                {portraitParadigms.length > 0 && (
                  <div className="text-xs font-medium px-0.5" style={{ color: 'var(--text-muted)' }}>
                    横屏 16:9 范式（{landscapeParadigms.length}）
                  </div>
                )}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {landscapeParadigms.map((item) => {
                    const previewSrc = item.previewExists ? sopAssetUrl(item.previewPath) : null;
                    const tokenEntries = item.tokens ? Object.entries(item.tokens) : [];
                    const dimLabel = item.dimension === '2d' ? '2D 平面 · 横屏' : '3D 立体 · 横屏';
                    const copyTokenPayload = [
                      `【${dimLabel} UI 视觉基线 · ${item.title}】`,
                      `适用题材：${item.tag || ''}`,
                      `推荐字体：${item.recommendedFonts || ''}`,
                      `核心色板与圆角：${tokenEntries.map(([k, v]) => `${k}=${v}`).join(' | ')}`,
                      `HUD 布局法则：`,
                      ...(item.layoutRules || []).map((r, i) => `${i + 1}. ${r}`),
                    ].join('\n');

                    return (
                      <div
                        key={item.id}
                        className="glass-card rounded-2xl overflow-hidden flex flex-col justify-between"
                      >
                        <div>
                          {previewSrc && (
                            <div
                              onClick={() =>
                                setLightbox({
                                  src: previewSrc,
                                  title: item.title,
                                  subtitle: `${item.tag || ''} · 推荐字体：${item.recommendedFonts || ''}`,
                                })
                              }
                              className="relative group cursor-zoom-in overflow-hidden bg-slate-950 aspect-[16/9]"
                            >
                              <img
                                src={previewSrc}
                                alt={item.title}
                                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.015]"
                              />
                              <div className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-black/60 text-white backdrop-blur-md inline-flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                <Maximize2 className="w-3 h-3" />
                                <span>放大查看</span>
                              </div>
                            </div>
                          )}

                          <div className="p-4.5 space-y-2.5">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <h3 className="text-[15px] font-semibold leading-snug">{item.title}</h3>
                                <div
                                  className="text-[11.5px] mt-0.5 truncate"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {[item.tag, item.recommendedFonts].filter(Boolean).join(' · ')}
                                </div>
                              </div>
                              <button
                                onClick={() =>
                                  copyText(
                                    `paradigm-${item.id}`,
                                    copyTokenPayload,
                                    `已复制「${item.title}」基线`
                                  )
                                }
                                className="h-7 px-2.5 rounded-lg text-[11.5px] font-medium border inline-flex items-center gap-1 cursor-pointer hover:opacity-85 shrink-0"
                                style={{
                                  backgroundColor: 'var(--bg-surface-strong)',
                                  borderColor: 'var(--border-subtle)',
                                  color:
                                    copiedKey === `paradigm-${item.id}`
                                      ? '#10B981'
                                      : 'var(--text-primary)',
                                }}
                              >
                                {copiedKey === `paradigm-${item.id}` ? (
                                  <Check className="w-3 h-3" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                <span>{copiedKey === `paradigm-${item.id}` ? '已复制' : '复制基线'}</span>
                              </button>
                            </div>

                            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                              {item.usage}
                            </p>

                            {item.layoutRules && item.layoutRules.length > 0 && (
                              <ul className="space-y-1 pt-0.5">
                                {item.layoutRules.map((rule, ri) => (
                                  <li
                                    key={ri}
                                    className="flex items-start gap-2 text-[11.5px] leading-relaxed"
                                    style={{ color: 'var(--text-muted)' }}
                                  >
                                    <span
                                      className="mt-2 w-1 h-1 rounded-full shrink-0"
                                      style={{ backgroundColor: 'var(--text-muted)' }}
                                    />
                                    <span>{rule}</span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </div>

                        <div
                          className="px-4.5 py-2.5 border-t flex items-center gap-2 flex-wrap"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          {tokenEntries
                            .filter(([, v]) => v.startsWith('#'))
                            .map(([k, hex]) => (
                              <button
                                key={k}
                                onClick={() =>
                                  copyText(`swatch-${item.id}-${k}`, hex, `已复制色值 ${hex}`)
                                }
                                title={`点击复制 ${hex}`}
                                className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-md text-[10.5px] font-mono cursor-pointer hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                <span
                                  className="w-3 h-3 rounded-full border border-black/15 shrink-0"
                                  style={{ backgroundColor: hex }}
                                />
                                <span>{hex}</span>
                              </button>
                            ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Portrait 9:16 Single-Hand Gallery (4-Column Crisp Phone Cards!) */}
            {portraitParadigms.length > 0 && (
              <div className="space-y-2.5 pt-1">
                {landscapeParadigms.length > 0 && (
                  <div className="text-xs font-medium px-0.5" style={{ color: 'var(--text-muted)' }}>
                    竖屏 9:16 单手范式（{portraitParadigms.length}）
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {portraitParadigms.map((item) => {
                    const previewSrc = item.previewExists ? sopAssetUrl(item.previewPath) : null;
                    const tokenEntries = item.tokens ? Object.entries(item.tokens) : [];
                    const dimLabel = item.dimension === '2d' ? '2D 平面 · 竖屏' : '3D 立体 · 竖屏';
                    const copyTokenPayload = [
                      `【${dimLabel} UI 视觉基线 · ${item.title}】`,
                      `适用题材：${item.tag || ''}`,
                      `推荐字体：${item.recommendedFonts || ''}`,
                      `核心色板与圆角：${tokenEntries.map(([k, v]) => `${k}=${v}`).join(' | ')}`,
                      `竖屏单手 HUD 布局法则：`,
                      ...(item.layoutRules || []).map((r, i) => `${i + 1}. ${r}`),
                    ].join('\n');

                    return (
                      <div
                        key={item.id}
                        className="glass-card rounded-2xl overflow-hidden flex flex-col justify-between"
                      >
                        <div>
                          {previewSrc && (
                            <div
                              onClick={() =>
                                setLightbox({
                                  src: previewSrc,
                                  title: item.title,
                                  subtitle: `${item.tag || ''} · 推荐字体：${item.recommendedFonts || ''}`,
                                })
                              }
                              className="relative group cursor-zoom-in overflow-hidden bg-slate-950 aspect-[9/16]"
                            >
                              <img
                                src={previewSrc}
                                alt={item.title}
                                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.015]"
                              />
                              <div className="absolute bottom-2.5 right-2.5 px-2 py-1 rounded-lg text-[11px] font-medium bg-black/60 text-white backdrop-blur-md inline-flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                                <Maximize2 className="w-3 h-3" />
                                <span>放大</span>
                              </div>
                            </div>
                          )}

                          <div className="p-3.5 space-y-2">
                            <div>
                              <h3 className="text-[13.5px] font-semibold leading-snug">{item.title}</h3>
                              <div
                                className="text-[11px] mt-0.5 truncate"
                                style={{ color: 'var(--text-muted)' }}
                              >
                                {item.tag}
                              </div>
                            </div>
                            <p
                              className="text-[11.5px] leading-relaxed line-clamp-3"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              {item.usage}
                            </p>
                          </div>
                        </div>

                        <div
                          className="px-3.5 py-2.5 border-t flex items-center justify-between gap-2"
                          style={{ borderColor: 'var(--border-subtle)' }}
                        >
                          <div className="flex items-center gap-1.5">
                            {tokenEntries
                              .filter(([, v]) => v.startsWith('#'))
                              .slice(0, 4)
                              .map(([k, hex]) => (
                                <button
                                  key={k}
                                  onClick={() =>
                                    copyText(`swatch-${item.id}-${k}`, hex, `已复制色值 ${hex}`)
                                  }
                                  title={`点击复制 ${hex}`}
                                  className="w-3.5 h-3.5 rounded-full border border-black/20 cursor-pointer hover:scale-110 transition-transform"
                                  style={{ backgroundColor: hex }}
                                />
                              ))}
                          </div>
                          <button
                            onClick={() =>
                              copyText(
                                `paradigm-${item.id}`,
                                copyTokenPayload,
                                `已复制「${item.title}」基线`
                              )
                            }
                            className="h-6 px-2 rounded-md text-[11px] font-medium border inline-flex items-center gap-1 cursor-pointer hover:opacity-85 shrink-0"
                            style={{
                              backgroundColor: 'var(--bg-surface-strong)',
                              borderColor: 'var(--border-subtle)',
                              color:
                                copiedKey === `paradigm-${item.id}`
                                  ? '#10B981'
                                  : 'var(--text-primary)',
                            }}
                          >
                            {copiedKey === `paradigm-${item.id}` ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>{copiedKey === `paradigm-${item.id}` ? '已复制' : '复制'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Section 2: Interactive Live Font Specimen Playground */}
          <section className="space-y-3.5">
            <div className="flex items-end justify-between gap-3 flex-wrap px-0.5">
              <div>
                <h2 className="text-[18px] font-bold tracking-tight">
                  开源商用字体实验室
                </h2>
                <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
                  6 款风格化中文主力 + 2 款超轻仪表盘数字体（SIL OFL-1.1 免费商用），支持切换 3D 暗景与描边实测。
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {library?.fontSpecimensAvailable && (
                  <button
                    onClick={() =>
                      setLightbox({
                        src: sopAssetUrl('library/font-specimens.png') || '',
                        title: '8 款 3D 游戏开源字体暗底总览样张',
                        subtitle: 'SIL OFL-1.1 免费商用 · 实测 0 缺字',
                      })
                    }
                    className="h-8 px-3 rounded-lg text-xs font-medium border cursor-pointer hover:opacity-85 inline-flex items-center gap-1.5"
                    style={{
                      backgroundColor: 'var(--bg-surface-strong)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    <Maximize2 className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} />
                    <span>总览样张</span>
                  </button>
                )}

                {library && library.fontInstalledCount < library.fontTotalCount && (
                  <button
                    disabled={downloadingFonts}
                    onClick={handleDownloadFonts}
                    className="h-8 px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 text-white cursor-pointer hover:opacity-90 disabled:opacity-60"
                    style={{ backgroundColor: '#2563EB' }}
                  >
                    {downloadingFonts ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {downloadingFonts
                        ? fontProgress?.label || '正在下载...'
                        : `下载缺失字体 (${library.fontTotalCount - library.fontInstalledCount})`}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {downloadingFonts && fontProgress && (
              <div className="glass-card rounded-2xl p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span>{fontProgress.label}</span>
                  <span className="font-mono tabular-nums" style={{ color: 'var(--text-muted)' }}>
                    {fontProgress.current}/{fontProgress.total}
                  </span>
                </div>
                <div
                  className="h-1.5 rounded-full overflow-hidden"
                  style={{ backgroundColor: 'var(--bg-elevated)' }}
                >
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${Math.round(
                        (fontProgress.current / Math.max(1, fontProgress.total)) * 100
                      )}%`,
                      backgroundColor: '#2563EB',
                    }}
                  />
                </div>
              </div>
            )}

            {/* Clean Specimen Control Bar */}
            <div className="glass-card rounded-2xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {FONT_PRESETS.map((preset) => {
                    const active = fontSampleText === preset.text;
                    return (
                      <button
                        key={preset.label}
                        onClick={() => setFontSampleText(preset.text)}
                        className="px-2.5 py-1 rounded-lg text-[11.5px] font-medium cursor-pointer transition-colors"
                        style={{
                          backgroundColor: active
                            ? 'var(--bg-surface-strong)'
                            : 'transparent',
                          color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                          border: active
                            ? '1px solid var(--border-strong)'
                            : '1px solid transparent',
                        }}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <div
                  className="inline-flex p-0.5 rounded-lg border text-[11.5px]"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {(
                    [
                      { id: 'hud-dark', label: '暗景 HUD' },
                      { id: 'hud-stroke', label: '强光描边' },
                      { id: 'card', label: '常规弹窗' },
                    ] as { id: FontPreviewBg; label: string }[]
                  ).map((mode) => {
                    const active = fontPreviewBg === mode.id;
                    return (
                      <button
                        key={mode.id}
                        onClick={() => setFontPreviewBg(mode.id)}
                        className="px-2.5 py-1 rounded-md font-medium cursor-pointer transition-all"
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
                        {mode.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <input
                type="text"
                value={fontSampleText}
                onChange={(e) => setFontSampleText(e.target.value)}
                placeholder="输入游戏名、按钮、金额或任务提示，实时对比全部 8 款字体..."
                className="w-full h-9 rounded-xl px-3 text-[13px] outline-none border"
                style={{
                  backgroundColor: 'var(--bg-surface-strong)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            {/* 8 Clean Font Cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {fontItems.map((item) => {
                const isLatinNum = item.script === 'latin-num';
                const fontFamilyStyle =
                  item.installed && item.family
                    ? isLatinNum
                      ? `"SopFont_${item.family}", "SopFont_NotoSC-Bold", sans-serif`
                      : `"SopFont_${item.family}", sans-serif`
                    : undefined;
                const mainBytes = item.files[0]?.bytes || 0;
                const sizeLabel =
                  mainBytes >= 1024 * 1024
                    ? `${(mainBytes / 1024 / 1024).toFixed(1)} MB`
                    : mainBytes > 0
                    ? `${Math.round(mainBytes / 1024)} KB`
                    : '';

                const previewBoxStyle: React.CSSProperties =
                  fontPreviewBg === 'hud-dark'
                    ? {
                        background: 'linear-gradient(135deg, #0B1220 0%, #152036 100%)',
                        color: '#F8FAFC',
                        borderColor: 'rgba(255,255,255,0.08)',
                        fontFamily: fontFamilyStyle,
                      }
                    : fontPreviewBg === 'hud-stroke'
                    ? {
                        background: 'linear-gradient(135deg, #38BDF8 0%, #F59E0B 100%)',
                        color: '#FFFFFF',
                        textShadow:
                          '-1.5px -1.5px 0 #0F172A, 1.5px -1.5px 0 #0F172A, -1.5px 1.5px 0 #0F172A, 1.5px 1.5px 0 #0F172A, 0 3px 6px rgba(0,0,0,0.45)',
                        borderColor: 'rgba(15,23,42,0.18)',
                        fontFamily: fontFamilyStyle,
                      }
                    : {
                        backgroundColor: 'var(--bg-surface-strong)',
                        color: 'var(--text-primary)',
                        borderColor: 'var(--border-subtle)',
                        fontFamily: fontFamilyStyle,
                      };

                return (
                  <div
                    key={item.id}
                    className="glass-card rounded-2xl p-4 flex flex-col justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="text-[14.5px] font-semibold truncate">{item.title}</h3>
                        <span
                          className="text-[11px] font-mono shrink-0"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {[item.role || (isLatinNum ? 'HUD 数字' : '中文主力'), sizeLabel]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </div>
                      <p
                        className="text-[11.5px] mt-0.5 leading-relaxed"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {item.usage}
                      </p>

                      {item.installed ? (
                        <div
                          className="mt-3 p-3.5 rounded-xl border space-y-1.5 select-text transition-all"
                          style={previewBoxStyle}
                        >
                          <div className="text-[22px] leading-snug break-words">
                            {isLatinNum
                              ? 'SPEED 186 KM/H · POWER 98%'
                              : fontSampleText || '请输入预览文案'}
                          </div>
                          <div
                            className="text-[17px] tracking-wide"
                            style={{
                              color:
                                fontPreviewBg === 'hud-dark'
                                  ? isLatinNum
                                    ? '#7DD3FC'
                                    : '#FDE68A'
                                  : undefined,
                            }}
                          >
                            ￥128,450　LV.12　00:59　COMBO x24
                          </div>
                          <div className="text-[12.5px] opacity-80">
                            {isLatinNum
                              ? '超轻英数体（搭配思源黑体 / 寒蝉圆体回退中文）'
                              : '余额不足，请先完成当前 3D 工位装配任务。'}
                          </div>
                        </div>
                      ) : (
                        <div
                          className="mt-3 p-4 rounded-xl border border-dashed text-xs text-center"
                          style={{ borderColor: 'var(--border-strong)', color: 'var(--text-muted)' }}
                        >
                          点击上方「下载缺失字体」后即可实时预览
                        </div>
                      )}
                    </div>

                    <div
                      className="pt-2 border-t flex items-center justify-between gap-2 text-[11px]"
                      style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
                    >
                      <span className="truncate">
                        {item.fontCheck?.glyphs
                          ? `${item.fontCheck.glyphs.toLocaleString()} 字形`
                          : item.license || 'OFL-1.1'}
                        {item.recommendFor ? ` · ${item.recommendFor}` : ''}
                      </span>
                      <div className="flex items-center gap-3 shrink-0">
                        {item.installed && item.fontPath && (
                          <button
                            onClick={() => window.gameHub.openSopAsset(item.fontPath!)}
                            className="font-medium cursor-pointer hover:underline"
                            style={{ color: 'var(--accent-primary)' }}
                          >
                            文件
                          </button>
                        )}
                        <button
                          onClick={() => window.gameHub.openExternal(item.source)}
                          className="inline-flex items-center gap-0.5 cursor-pointer hover:underline"
                        >
                          <span>仓库</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Quiet Note Bar */}
            <div className="glass-card rounded-xl px-4 py-3 text-xs flex items-center justify-between gap-3 flex-wrap">
              <span style={{ color: 'var(--text-secondary)' }}>
                配字建议：1 款中文主力 + 1 款标题或超轻数字体（76~108KB）；3D 叠字加暗透底或描边，得意黑仅用于短标题。
              </span>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  onClick={() => openDocById('docs/规范/字体与声音.md')}
                  className="font-medium cursor-pointer hover:underline"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  字体规范
                </button>
                <button
                  onClick={() => openDocById('library/使用与授权.md')}
                  className="font-medium cursor-pointer hover:underline"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  授权说明
                </button>
              </div>
            </div>
          </section>

          {/* Section 3: External CC0 3D Asset & UI Links */}
          {referenceItems.length > 0 && (
            <section className="space-y-3">
              <div className="px-0.5">
                <h3 className="text-[15px] font-semibold flex items-center gap-2">
                  <Box className="w-4 h-4" style={{ color: 'var(--text-muted)' }} />
                  <span>外部 3D 白模与 UI 参考</span>
                </h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                {referenceItems.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => window.gameHub.openExternal(item.source)}
                    className="glass-card-interactive rounded-xl p-4 text-left flex flex-col justify-between gap-2.5 cursor-pointer"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13.5px] font-semibold">{item.title}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                      </div>
                      <p className="text-[11.5px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                        {item.usage}
                      </p>
                    </div>
                    <span className="text-[10.5px] font-mono" style={{ color: 'var(--text-muted)' }}>
                      {item.license || item.version}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* ==================== TAB 3: 视觉样板（3D + 2D 平面双轨） ==================== */}
      {activeTab === 'samples' && (
        <div className="space-y-5">
          {/* Clean Header Row with 3D / 2D Switcher */}
          <div className="flex items-end justify-between gap-4 flex-wrap px-0.5">
            <div className="max-w-[720px] space-y-2">
              <div
                className="inline-flex p-0.5 rounded-lg border text-xs"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {(
                  [
                    { id: '3d', label: '3D 立体样板（霓虹快修站）' },
                    { id: '2d', label: '2D 平面样板（花屿茶屋）' },
                  ] as const
                ).map((s) => {
                  const active = sampleDim === s.id;
                  return (
                    <button
                      key={s.id}
                      onClick={() => {
                        setSampleDim(s.id);
                        setShowLuaToken(false);
                        setShowRawPlan(false);
                        setExpandedPromptId(null);
                      }}
                      className="px-3 py-1 rounded-md font-medium cursor-pointer transition-all"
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
                      {s.label}
                    </button>
                  );
                })}
              </div>

              <div>
                <h2 className="text-[18px] font-bold tracking-tight">
                  {activeSamplePlan?.theme ||
                    (sampleDim === '2d'
                      ? '《花屿茶屋 2D》2D 平面全链路视觉与切图样板'
                      : '《霓虹快修站 3D》全链路资源与 HUD 样板')}
                </h2>
                <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {activeSamplePlan?.styleAnchor ||
                    '全套可视化样板 + 冻结 Lua Design Token + 可复用 MCP 提示词，示范最短美术与 UI 生产闭环。'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() =>
                  openDocById(
                    sampleDim === '2d'
                      ? 'samples/teahouse2d/样例说明.md'
                      : 'samples/garage3d/样例说明.md'
                  )
                }
                className="h-8 px-3 rounded-lg text-xs font-medium border cursor-pointer hover:opacity-85"
                style={{
                  backgroundColor: 'var(--bg-surface-strong)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                样例说明
              </button>
              {activeSamplePlan?.designTokenLua && (
                <button
                  onClick={() => setShowLuaToken((v) => !v)}
                  className="h-8 px-3 rounded-lg text-xs font-medium border inline-flex items-center gap-1.5 cursor-pointer hover:opacity-85"
                  style={{
                    backgroundColor: showLuaToken ? '#2563EB' : 'var(--bg-surface-strong)',
                    borderColor: showLuaToken ? '#2563EB' : 'var(--border-subtle)',
                    color: showLuaToken ? '#FFFFFF' : 'var(--text-primary)',
                  }}
                >
                  <Code2 className="w-3.5 h-3.5" />
                  <span>
                    {showLuaToken
                      ? '收起 Token'
                      : sampleDim === '2d'
                      ? '查看 ui_theme_2d.lua'
                      : '查看 ui_theme.lua'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {showLuaToken && activeSamplePlan?.designTokenLua && (
            <div className="glass-card rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                  {sampleDim === '2d'
                    ? 'scripts/ui_theme_2d.lua 冻结 2D 色板、逻辑尺寸与九宫格示例'
                    : 'scripts/ui_theme.lua 冻结 3D 色板与字体 Token 示例'}
                </span>
                <button
                  onClick={() =>
                    copyText(
                      `lua-token-${sampleDim}`,
                      activeSamplePlan.designTokenLua!,
                      `已复制 ${sampleDim === '2d' ? 'ui_theme_2d.lua' : 'ui_theme.lua'}`
                    )
                  }
                  className="h-7 px-2.5 rounded-lg text-xs font-medium border inline-flex items-center gap-1 cursor-pointer hover:opacity-85"
                  style={{
                    backgroundColor: 'var(--bg-surface-strong)',
                    borderColor: 'var(--border-subtle)',
                  }}
                >
                  {copiedKey === `lua-token-${sampleDim}` ? (
                    <Check className="w-3 h-3 text-emerald-500" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>复制代码</span>
                </button>
              </div>
              <pre
                className="p-3.5 rounded-xl text-[11.5px] font-mono overflow-x-auto border select-text leading-relaxed"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                {activeSamplePlan.designTokenLua}
              </pre>
            </div>
          )}

          {/* Visual Artifacts Gallery */}
          {activeSamplePlan?.visualArtifacts &&
            activeSamplePlan.visualArtifacts.length > 0 && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {activeSamplePlan.visualArtifacts.map((art, idx) => {
                  const src = art.exists ? sopAssetUrl(art.path) : null;
                  const isHero = idx === 0 && activeSamplePlan.visualArtifacts.length % 2 === 1;
                  return (
                    <div
                      key={art.id}
                      className={`glass-card rounded-2xl overflow-hidden flex flex-col justify-between ${
                        isHero ? 'lg:col-span-2' : ''
                      }`}
                    >
                      {src && (
                        <div
                          onClick={() =>
                            setLightbox({
                              src,
                              title: `${art.step} · ${art.title}`,
                              subtitle: art.summary,
                            })
                          }
                          className={`relative group cursor-zoom-in overflow-hidden bg-[#0B1220] ${
                            isHero ? 'aspect-[21/9]' : 'aspect-[16/9]'
                          }`}
                        >
                          <img
                            src={src}
                            alt={art.title}
                            className="w-full h-full object-contain transition-transform duration-300 group-hover:scale-[1.012]"
                          />
                          <div className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-lg text-[11px] font-medium bg-black/60 text-white backdrop-blur-md">
                            {art.step} · {art.badge}
                          </div>
                          <div className="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-lg text-[11px] font-medium bg-black/60 text-white backdrop-blur-md inline-flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            <Maximize2 className="w-3 h-3" />
                            <span>高清查看</span>
                          </div>
                        </div>
                      )}
                      <div className="p-4 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-[14px] font-semibold">{art.title}</h3>
                          <span
                            className="text-[10.5px] font-mono"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {art.path.split('/').pop()}
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                          {art.summary}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

          {/* Reusable MCP Prompts Accordion */}
          {activeSamplePlan && (
            <div className="glass-card rounded-2xl overflow-hidden">
              <div
                className="px-5 py-3.5 border-b flex items-center justify-between gap-2 flex-wrap"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div>
                  <h3 className="text-sm font-semibold">
                    可复用 {sampleDim === '2d' ? '2D 平面' : '3D'} 美术与音效 Prompt 套件
                  </h3>
                  <p className="text-[11.5px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
                    替换括号内题材词即可直接传给 Maker MCP 工具
                  </p>
                </div>
                <button
                  onClick={() => setShowRawPlan((v) => !v)}
                  className="text-xs font-medium cursor-pointer hover:underline"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  {showRawPlan ? '收起 JSON' : '查看 JSON'}
                </button>
              </div>

              <div className="divide-y" style={{ borderColor: 'var(--border-subtle)' }}>
                {activeSamplePlan.remaining.map((item) => {
                  const open = expandedPromptId === item.id;
                  const copyPayload =
                    item.prompt ||
                    (item.sounds
                      ? item.sounds.map((s) => `[${s.name} / ${s.duration}s] ${s.text}`).join('\n')
                      : '');
                  return (
                    <div key={item.id}>
                      <button
                        onClick={() => setExpandedPromptId(open ? null : item.id)}
                        className="w-full px-5 py-3 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-black/[0.02] dark:hover:bg-white/[0.02]"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
                          <span className="text-[13px] font-medium truncate">
                            {item.title || item.id}
                          </span>
                          <code
                            className="text-[11px] font-mono"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {item.tool}
                            {item.targetSize ? ` · ${item.targetSize}` : ''}
                          </code>
                        </div>
                        <ChevronDown
                          className={`w-4 h-4 shrink-0 transition-transform ${
                            open ? 'rotate-180' : ''
                          }`}
                          style={{ color: 'var(--text-muted)' }}
                        />
                      </button>

                      {open && (
                        <div className="px-5 pb-4 pt-1 space-y-2.5">
                          {item.prompt && (
                            <p
                              className="text-xs leading-relaxed select-text p-3 rounded-xl"
                              style={{
                                backgroundColor: 'var(--bg-elevated)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              {item.prompt}
                            </p>
                          )}
                          {item.sounds && (
                            <div
                              className="p-3 rounded-xl space-y-1.5"
                              style={{ backgroundColor: 'var(--bg-elevated)' }}
                            >
                              {item.sounds.map((s) => (
                                <div
                                  key={s.name}
                                  className="text-xs"
                                  style={{ color: 'var(--text-secondary)' }}
                                >
                                  <span
                                    className="font-mono font-medium mr-2"
                                    style={{ color: 'var(--text-primary)' }}
                                  >
                                    {s.name} ({s.duration}s)
                                  </span>
                                  <span>{s.text}</span>
                                </div>
                              ))}
                            </div>
                          )}
                          {copyPayload && (
                            <button
                              onClick={() =>
                                copyText(`gp-${item.id}`, copyPayload, '已复制提示词模板')
                              }
                              className="h-7 px-2.5 rounded-lg text-xs font-medium border inline-flex items-center gap-1 cursor-pointer hover:opacity-85"
                              style={{
                                backgroundColor: 'var(--bg-surface-strong)',
                                borderColor: 'var(--border-subtle)',
                              }}
                            >
                              {copiedKey === `gp-${item.id}` ? (
                                <Check className="w-3 h-3 text-emerald-500" />
                              ) : (
                                <Copy className="w-3 h-3" />
                              )}
                              <span>复制提示词</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {showRawPlan && (
                <div className="p-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <pre
                    className="p-3.5 rounded-xl text-[11px] font-mono overflow-x-auto max-h-72 select-text"
                    style={{ backgroundColor: 'var(--bg-elevated)' }}
                  >
                    {activeSamplePlan.rawJson}
                  </pre>
                </div>
              )}
            </div>
          )}

          {/* Quiet Pipeline Summary */}
          <div className="glass-card rounded-2xl px-5 py-4 flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap text-xs">
              {(sampleDim === '2d'
                ? [
                    '1. 色块布局与安全区',
                    '2. 2D 锚点主画定调',
                    '3. 九宫格与精灵切图',
                    '4. 音效与对象池飘字',
                    '5. 官方 .meta 入库测 60FPS',
                  ]
                : [
                    '1. 平面动线与白模',
                    '2. 锚点图定光向',
                    '3. 三视图转低模',
                    '4. 透明图标与音效',
                    '5. 官方 .meta 入库测 60FPS',
                  ]
              ).map((step, si) => (
                <React.Fragment key={step}>
                  <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                    {step}
                  </span>
                  {si < 4 && (
                    <ChevronRight className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
                  )}
                </React.Fragment>
              ))}
            </div>
            <div className="flex items-center gap-3 text-xs shrink-0">
              <button
                onClick={() =>
                  openDocById(
                    sampleDim === '2d'
                      ? 'docs/规范/2D平面与美术交互.md'
                      : 'docs/规范/3D场景与美术.md'
                  )
                }
                className="font-medium cursor-pointer hover:underline"
                style={{ color: 'var(--accent-primary)' }}
              >
                {sampleDim === '2d' ? '2D 平面规范' : '3D 美术规范'}
              </button>
              <button
                onClick={() => openDocById('docs/规范/字体与声音.md')}
                className="font-medium cursor-pointer hover:underline"
                style={{ color: 'var(--text-secondary)' }}
              >
                声音规范
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 4: 手册（常驻双栏沉浸阅读器） ==================== */}
      {activeTab === 'manual' && (
        <div className="glass-card rounded-[22px] overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[620px]">
          {/* Left Minimal Directory */}
          <aside
            className="lg:col-span-3 p-4 border-b lg:border-b-0 lg:border-r flex flex-col gap-3"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--bg-elevated)',
            }}
          >
            {/* Compact Category Filter */}
            <div className="flex items-center gap-1 flex-wrap">
              {(
                [
                  { id: 'all', label: '全部' },
                  { id: 'flow', label: '流程' },
                  { id: 'spec', label: '规范' },
                  { id: 'template', label: '模板' },
                ] as const
              ).map((c) => {
                const active = catFilter === c.id;
                return (
                  <button
                    key={c.id}
                    onClick={() => setCatFilter(c.id)}
                    className="px-2 py-1 rounded-md text-[11.5px] font-medium cursor-pointer transition-colors"
                    style={{
                      backgroundColor: active ? 'var(--bg-surface-strong)' : 'transparent',
                      color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                      boxShadow: active ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                    }}
                  >
                    {c.label}
                  </button>
                );
              })}
            </div>

            <div className="max-h-[620px] overflow-y-auto space-y-3 pr-1">
              {catFilter === 'all' ? (
                (['flow', 'spec', 'template', 'overview'] as const).map((cat) => {
                  const group = (library?.docs || []).filter((d) => d.category === cat);
                  if (group.length === 0) return null;
                  return (
                    <div key={cat} className="space-y-0.5">
                      <div
                        className="px-2.5 py-1 text-[11px] font-medium"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {CAT_LABELS[cat]}
                      </div>
                      {group.map((doc) => {
                        const active = selectedDoc?.id === doc.id;
                        return (
                          <button
                            key={doc.id}
                            onClick={() => setSelectedDoc(doc)}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg text-[12.5px] truncate cursor-pointer transition-colors"
                            style={{
                              backgroundColor: active ? 'var(--bg-surface-strong)' : 'transparent',
                              color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                              fontWeight: active ? 600 : 400,
                              boxShadow: active ? 'var(--card-shadow)' : 'none',
                            }}
                          >
                            {doc.title}
                          </button>
                        );
                      })}
                    </div>
                  );
                })
              ) : (
                <div className="space-y-0.5">
                  {filteredManualDocs.map((doc) => {
                    const active = selectedDoc?.id === doc.id;
                    return (
                      <button
                        key={doc.id}
                        onClick={() => setSelectedDoc(doc)}
                        className="w-full text-left px-2.5 py-1.5 rounded-lg text-[12.5px] truncate cursor-pointer transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--bg-surface-strong)' : 'transparent',
                          color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                          fontWeight: active ? 600 : 400,
                          boxShadow: active ? 'var(--card-shadow)' : 'none',
                        }}
                      >
                        {doc.title}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>

          {/* Right Article Reader */}
          <section className="lg:col-span-9 flex flex-col min-w-0">
            {selectedDoc ? (
              <>
                <div
                  className="px-6 py-3.5 border-b flex items-center justify-between gap-3 flex-wrap"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText
                      className="w-4 h-4 shrink-0"
                      style={{ color: 'var(--text-muted)' }}
                    />
                    <span className="text-[14.5px] font-semibold truncate">
                      {selectedDoc.title}
                    </span>
                    <span
                      className="text-[11px] font-mono hidden sm:inline truncate"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {selectedDoc.relativePath}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() =>
                        copyText(
                          'doc-ai',
                          `请严格按照以下小游戏开发 SOP 规范执行当前任务（来源：${selectedDoc.relativePath}）：\n\n${docContent}`,
                          '已复制当前规范给 AI'
                        )
                      }
                      className="h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border cursor-pointer hover:opacity-85"
                      style={{
                        backgroundColor: 'var(--bg-surface-strong)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      {copiedKey === 'doc-ai' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Bot className="w-3.5 h-3.5" style={{ color: 'var(--accent-primary)' }} />
                      )}
                      <span>{copiedKey === 'doc-ai' ? '已复制' : '复制给 AI'}</span>
                    </button>
                    <button
                      onClick={() => window.gameHub.openFolder(selectedDoc.absPath)}
                      className="h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 border cursor-pointer hover:opacity-80"
                      style={{
                        backgroundColor: 'var(--bg-surface-strong)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>原文件</span>
                    </button>
                  </div>
                </div>

                <div className="px-6 sm:px-8 py-6 overflow-y-auto max-h-[660px] select-text">
                  {docLoading ? (
                    <div className="py-20 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                      正在加载文档...
                    </div>
                  ) : (
                    <RichMarkdown
                      content={docContent}
                      currentRelPath={selectedDoc.relativePath}
                      theme={theme}
                      onNavigateLink={handleNavigateMarkdownLink}
                    />
                  )}
                </div>
              </>
            ) : (
              <div className="py-24 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                请从左侧选择一篇文档阅读
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================== TAB 5: 技能与接入 ==================== */}
      {activeTab === 'start' && (
        <div className="space-y-6">
          {/* 1. Native 4-Skill Suite Installer (Clean macOS Settings style, ZERO neon purple/sparkles) */}
          {library && library.bundledSkills && library.bundledSkills.length > 0 && (
            <section className="glass-card rounded-[20px] overflow-hidden">
              <div
                className="px-5 py-4 border-b flex items-center justify-between gap-4 flex-wrap"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                <div>
                  <h2 className="text-[15.5px] font-semibold tracking-tight">
                    AI 开发技能套件
                  </h2>
                  <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                    内置 SOP、QA 体检、运营文案与数据诊断 4 套技能，安装时自动写入本机路径。
                  </p>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <div
                    className="inline-flex flex-wrap p-0.5 rounded-lg border"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-subtle)',
                    }}
                  >
                    {SKILL_CLIENT_OPTIONS.map((c) => {
                      const active = skillClient === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          title={`安装路径：${c.pathHint}`}
                          onClick={() => setSkillClient(c.id)}
                          className="h-7 px-2.5 rounded-md text-[11.5px] font-medium cursor-pointer transition-all"
                          style={{
                            backgroundColor: active ? 'var(--bg-surface-strong)' : 'transparent',
                            color: active ? 'var(--text-primary)' : 'var(--text-muted)',
                            boxShadow: active ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                          }}
                        >
                          {c.label}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    disabled={installingSkill}
                    onClick={() => handleInstallSkills()}
                    className="h-8 px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 text-white cursor-pointer hover:opacity-90 disabled:opacity-60"
                    style={{ backgroundColor: '#2563EB' }}
                  >
                    {installingSkill ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {installingSkill ? '同步中...' : `安装全部到 ${activeClientLabel}`}
                    </span>
                  </button>
                </div>
              </div>

              <div
                className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                {library.bundledSkills.map((sk, idx) => {
                  const status = sk.installedTargets[skillClient];
                  const busy = installingSkill || installingSkillId === sk.id;
                  const statusDotColor =
                    status === 'installed'
                      ? '#10B981'
                      : status === 'outdated'
                      ? '#F59E0B'
                      : 'var(--text-muted)';
                  const statusText =
                    status === 'installed'
                      ? '已最新'
                      : status === 'outdated'
                      ? '可更新'
                      : '未安装';

                  return (
                    <div
                      key={sk.id}
                      className={`p-4.5 flex flex-col justify-between gap-3 ${
                        idx >= 2 ? 'md:border-t' : ''
                      } ${idx % 2 === 1 ? 'md:border-l' : ''}`}
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-[13.5px] font-semibold truncate">{sk.title}</span>
                            <code
                              className="text-[11px] font-mono shrink-0"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              ${sk.id}
                            </code>
                          </div>
                          <span
                            className="inline-flex items-center gap-1.5 text-[11px] shrink-0"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <span
                              className="w-1.5 h-1.5 rounded-full"
                              style={{ backgroundColor: statusDotColor }}
                            />
                            <span>{statusText}</span>
                          </span>
                        </div>
                        <p
                          className="text-xs leading-relaxed"
                          style={{ color: 'var(--text-secondary)' }}
                        >
                          {sk.description}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span style={{ color: 'var(--text-muted)' }}>
                          {sk.stageBadge} · {sk.fileCount} 个文件
                        </span>
                        <button
                          disabled={busy}
                          onClick={() => handleInstallSkills([sk.id])}
                          className="h-7 px-2.5 rounded-lg text-[11.5px] font-medium border inline-flex items-center gap-1 cursor-pointer hover:opacity-85 disabled:opacity-50"
                          style={{
                            backgroundColor: 'var(--bg-surface-strong)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-primary)',
                          }}
                        >
                          {installingSkillId === sk.id ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : null}
                          <span>
                            {status === 'installed'
                              ? '重新同步'
                              : status === 'outdated'
                              ? '更新'
                              : '安装'}
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 2. Local Projects One-Click Connect */}
          <section className="glass-card rounded-[20px] overflow-hidden">
            <div
              className="px-5 py-4 border-b flex items-center justify-between gap-3 flex-wrap"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div>
                <div className="flex items-center gap-2.5">
                  <h2 className="text-[15.5px] font-semibold tracking-tight">本地项目接入</h2>
                  <span
                    className="text-xs font-mono tabular-nums"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {sopConnected.length} / {activeProjects.length}
                  </span>
                </div>
                <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                  自动创建 <code className="font-mono">.sop/</code> 并在{' '}
                  <code className="font-mono">AGENTS.md</code> 末尾安全追加边界块，绝不覆盖现有规则与正式存档。
                </p>
              </div>
              <button
                onClick={() => window.gameHub.openSopFolder()}
                className="h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border cursor-pointer hover:opacity-85"
                style={{
                  backgroundColor: 'var(--bg-surface-strong)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <FolderOpen className="w-3.5 h-3.5" style={{ color: 'var(--text-secondary)' }} />
                <span>打开 SOP 目录</span>
              </button>
            </div>

            {activeProjects.length === 0 ? (
              <div className="p-8 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                暂未扫描到活跃游戏项目，请先在首页添加游戏目录。
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2">
                {activeProjects.map((p, idx) => {
                  const busyNew = connectingKey === `${p.id}:new`;
                  const busyExisting = connectingKey === `${p.id}:existing`;
                  const thumb = mediaUrl(p.coverPath);
                  return (
                    <div
                      key={p.id}
                      className={`px-5 py-3 flex items-center justify-between gap-3 ${
                        idx >= 2 ? 'md:border-t' : idx > 0 ? 'border-t md:border-t-0' : ''
                      } ${idx % 2 === 1 ? 'md:border-l' : ''}`}
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      <button
                        onClick={() => onSelectProject(p.id)}
                        className="min-w-0 text-left flex items-center gap-2.5 cursor-pointer group"
                      >
                        <div
                          className="w-8 h-8 rounded-lg overflow-hidden shrink-0 flex items-center justify-center border"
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
                          <div className="text-[13px] font-medium truncate group-hover:underline">
                            {p.name}
                          </div>
                          <div
                            className="text-[11px] font-mono truncate"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            {p.folderName}
                          </div>
                        </div>
                      </button>

                      {p.sop.hasSop ? (
                        <button
                          onClick={() => {
                            setWorkbenchProjectId(p.id);
                            setActiveTab('home');
                          }}
                          className="h-7 px-2.5 rounded-lg text-[11.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer hover:opacity-80 shrink-0"
                          style={{ color: 'var(--accent-primary)' }}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                          <span>进入推进台</span>
                        </button>
                      ) : (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            disabled={busyNew || busyExisting}
                            onClick={() => handleConnectProject(p, 'existing')}
                            className="h-7 px-2.5 rounded-lg text-[11.5px] font-medium border cursor-pointer hover:opacity-85 disabled:opacity-50"
                            style={{
                              backgroundColor: 'var(--bg-surface-strong)',
                              borderColor: 'var(--border-subtle)',
                            }}
                          >
                            {busyExisting ? '接入中...' : '老项目'}
                          </button>
                          <button
                            disabled={busyNew || busyExisting}
                            onClick={() => handleConnectProject(p, 'new')}
                            className="h-7 px-2.5 rounded-lg text-[11.5px] font-medium text-white cursor-pointer hover:opacity-90 disabled:opacity-50"
                            style={{ backgroundColor: '#2563EB' }}
                          >
                            {busyNew ? '接入中...' : '新项目'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 3. Quick AI Prompts */}
          <section className="space-y-3">
            <div className="px-0.5">
              <h3 className="text-[15px] font-semibold">常用 AI 启动指令</h3>
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-muted)' }}>
                已自动代入当前 SOP 路径，复制即可在 Antigravity / Codex / Claude Code / Cursor / DeepSeek Harness 中使用。
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {aiPrompts.map((p) => (
                <div
                  key={p.key}
                  className="glass-card rounded-2xl p-4.5 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-[14px] font-semibold">{p.title}</h4>
                      <span
                        className="text-[11px] shrink-0"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {p.tag}
                      </span>
                    </div>
                    <div
                      className="p-3 rounded-xl text-xs leading-relaxed select-text break-words"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {p.text}
                    </div>
                  </div>
                  <div>
                    <button
                      onClick={() =>
                        copyText(`prompt-${p.key}`, p.text, `已复制「${p.tag}」指令`)
                      }
                      className="h-7 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border cursor-pointer hover:opacity-85"
                      style={{
                        backgroundColor: 'var(--bg-surface-strong)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      {copiedKey === `prompt-${p.key}` ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedKey === `prompt-${p.key}` ? '已复制' : '复制指令'}</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 4. Boundaries & Local Reports */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div className="glass-card rounded-2xl p-5 flex flex-col justify-between gap-3">
              <div className="space-y-1.5">
                <h3 className="text-sm font-semibold">六级证据与安全接入边界</h3>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  严格区分静态扫描、隔离模拟、单资源、Lua 校验、本地预览与真机平台 6 级证据；接入绝不覆盖老项目玩法与存档，未授权绝不自动构建上传。
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <button
                  onClick={() => openDocById('docs/规范/QA发布与双驱迭代.md')}
                  className="font-medium cursor-pointer hover:underline"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  QA 与 6 级证据 →
                </button>
                <button
                  onClick={() => openDocById('docs/流程/项目接入.md')}
                  className="font-medium cursor-pointer hover:underline"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  项目接入说明
                </button>
              </div>
            </div>

            <div className="glass-card rounded-2xl p-5 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">本地 QA 与诊断看板</h3>
                <span className="text-xs font-mono" style={{ color: 'var(--text-muted)' }}>
                  {library?.reports.length ?? 0}
                </span>
              </div>
              {library && library.reports.length > 0 ? (
                <div
                  className="divide-y max-h-40 overflow-y-auto"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  {library.reports.slice(0, 8).map((rep) => (
                    <button
                      key={rep.id}
                      onClick={() => window.gameHub.openFolder(rep.absPath)}
                      className="w-full py-2 flex items-center justify-between gap-2 text-left text-xs cursor-pointer hover:opacity-80"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <FileBarChart2
                          className="w-3.5 h-3.5 shrink-0"
                          style={{ color: 'var(--text-muted)' }}
                        />
                        <span className="truncate font-medium">{rep.title}</span>
                      </div>
                      <span
                        className="text-[11px] font-mono shrink-0"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        {formatShortDate(rep.updatedAt)}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                  使用 QA 检测或游戏诊断生成的 HTML 报告放入{' '}
                  <code className="font-mono">qa-reports/</code> 或{' '}
                  <code className="font-mono">diagnosis-reports/</code> 即可在此打开。
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Image Lightbox */}
      {lightbox && (
        <div
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-50 bg-black/82 backdrop-blur-md flex items-center justify-center p-5"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-[92vw] max-h-[90vh] flex flex-col rounded-2xl overflow-hidden border border-white/15 bg-[#0B1220] shadow-2xl"
          >
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-white truncate">{lightbox.title}</div>
                {lightbox.subtitle && (
                  <div className="text-[11px] text-slate-300 truncate mt-0.5">
                    {lightbox.subtitle}
                  </div>
                )}
              </div>
              <button
                onClick={() => setLightbox(null)}
                className="w-8 h-8 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer shrink-0"
                title="关闭 (Esc)"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 overflow-auto flex items-center justify-center bg-[#060B14]">
              <img
                src={lightbox.src}
                alt={lightbox.title}
                className="max-w-full max-h-[78vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}

      {/* Subtle Floating Toast */}
      {toastMsg && (
        <div
          className="fixed bottom-6 left-1/2 -translate-x-1/2 px-4 py-2 rounded-full text-xs font-medium shadow-xl z-50 flex items-center gap-2 text-white border border-white/12 backdrop-blur-md"
          style={{
            backgroundColor:
              toastMsg.kind === 'err' ? 'rgba(220, 38, 38, 0.92)' : 'rgba(15, 23, 42, 0.9)',
          }}
        >
          {toastMsg.kind === 'ok' ? (
            <Check className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <ShieldAlert className="w-3.5 h-3.5 text-white" />
          )}
          <span>{toastMsg.text}</span>
        </div>
      )}
    </div>
  );
};
