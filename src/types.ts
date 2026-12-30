export type LifecycleStageId =
  | 'concept'
  | 'prototype'
  | 'dev'
  | 'qa'
  | 'build'
  | 'public_test'
  | 'official';

export type BuildUploadStatus =
  | 'synced'
  | 'pending_upload'
  | 'pending_build'
  | 'none';

export type EngineType = 'taptap-maker' | 'web-h5' | 'other';

export type NoteTagId = 'idea' | 'art' | 'bug' | 'biz';

export interface QuickNoteItem {
  id: string;
  text: string;
  tag: NoteTagId;
  pinned?: boolean;
  createdAt: string;
}

export interface StageTodoItem {
  id: string;
  stage: LifecycleStageId;
  text: string;
  done: boolean;
  priority?: 'high' | 'normal';
  createdAt: string;
}

export interface BuildLogEntry {
  id: string;
  type: 'build' | 'upload';
  version: string;
  commitHash?: string;
  commitShort?: string;
  platform?: string;
  note?: string;
  timestamp: string;
  source: 'manual' | 'sop';
}

export interface ProjectExternalLink {
  id: string;
  label: string;
  url: string;
}

export interface ProjectUserMeta {
  pinned?: boolean;
  archived?: boolean;
  removed?: boolean;
  sprintFocus?: boolean;
  targetDate?: string;
  targetGoal?: string;
  stage?: LifecycleStageId;
  displayName?: string;
  customCover?: string;
  todos: StageTodoItem[];
  notes: QuickNoteItem[];
  buildLogs: BuildLogEntry[];
  customLinks?: ProjectExternalLink[];
  taptapFeedback?: TapTapFeedbackSnapshot;
  taptapStats?: TapTapStatsSnapshot;
}

export type GlassBackdropId =
  | 'aurora'
  | 'sakura'
  | 'mint'
  | 'sunset'
  | 'violet'
  | 'snow';

export type GlassIntensityId = 'clear' | 'balanced' | 'frosted';
export type PreferredEditorId = 'auto' | 'cursor' | 'code' | 'trae';

export type AiReasoningEffort = 'none' | 'low' | 'high' | 'max';

export interface AiProviderConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  reasoningEffort?: AiReasoningEffort;
}

export type DefaultLandingPageId = 'creation' | 'radar' | 'all';

export interface AppSettings {
  backdrop: GlassBackdropId;
  glassIntensity: GlassIntensityId;
  defaultViewMode: 'grid' | 'table';
  defaultLandingPage?: DefaultLandingPageId;
  preferredEditor: PreferredEditorId;
  gitCommitLimit: number;
  gitHideSyncByDefault: boolean;
  autoArchiveCopies: boolean;
  autoCheckUpdate?: boolean;
  autoFetchTapTapStatsDaily?: boolean;
  autoRecordRadarEvery20m?: boolean;
  sopPath?: string;
  ai?: AiProviderConfig;
}

export interface HubPersistedState {
  roots: string[];
  theme: 'dark' | 'light';
  settings: AppSettings;
  globalNotes: QuickNoteItem[];
  projects: Record<string, ProjectUserMeta>;
}

export interface DirtyFileItem {
  status: string;
  path: string;
}

export interface GitSummary {
  isGit: boolean;
  branch: string;
  hasRemote: boolean;
  ahead: number;
  behind: number;
  dirtyCount: number;
  dirtyFiles: DirtyFileItem[];
  totalCommits: number;
  lastCommitHash: string;
  lastCommitShort: string;
  lastCommitDate: string;
  lastCommitSubject: string;
  detectedGitVersion: string | null;
  branches: string[];
}

export interface TapTapMeta {
  isTapTapMaker: boolean;
  publishTitle?: string;
  configVersion?: string;
  luaGameVersion?: string;
  releasePhase?: 'official' | 'public_test' | 'dev' | string;
  appId?: number | string;
  miniappId?: string;
  orientation?: string;
  category?: string;
}

export interface SopClue {
  hasSop: boolean;
  sopBuildLogs: BuildLogEntry[];
  suggestedTodos: string[];
  sopLatestBuildCommit?: string;
  sopHeaderSummary?: string;
}

export interface ProjectCardData {
  id: string;
  path: string;
  folderName: string;
  groupName?: string;
  name: string;
  engine: EngineType;
  coverPath: string | null;
  lastModified: string;
  pinned: boolean;
  archived: boolean;
  autoArchived: boolean;
  archiveReason?: string;
  stage: LifecycleStageId;
  stageIsManual: boolean;
  git: GitSummary;
  taptap: TapTapMeta;
  sop: SopClue;
  versionMismatch: boolean;
  displayVersion: string;
  buildStatus: BuildUploadStatus;
  latestBuildLog: BuildLogEntry | null;
  latestUploadLog: BuildLogEntry | null;
  allBuildLogs: BuildLogEntry[];
  todos: StageTodoItem[];
  notes: QuickNoteItem[];
  sprintFocus: boolean;
  targetDate?: string;
  targetGoal?: string;
  customLinks: ProjectExternalLink[];
  taptapStats?: TapTapStatsSnapshot | null;
}

export interface GitRefBadge {
  name: string;
  kind: 'head' | 'branch' | 'remote' | 'tag';
}

export interface GitGraphEdge {
  fromLane: number;
  toLane: number;
  toIndex: number;
  colorIndex: number;
  isMerge: boolean;
}

export interface GitGraphCommit {
  hash: string;
  shortHash: string;
  parents: string[];
  refs: GitRefBadge[];
  date: string;
  author: string;
  fullSubject: string;
  shortTitle: string;
  detectedVersion: string | null;
  isHead: boolean;
  isMerge: boolean;
  isMilestone: boolean;
  lane: number;
  colorIndex: number;
  edges: GitGraphEdge[];
}

export interface GitGraphData {
  isGit: boolean;
  maxLane: number;
  branches: string[];
  commits: GitGraphCommit[];
}

export interface CommitFileStat {
  path: string;
  added: number;
  deleted: number;
  binary: boolean;
}

export interface CommitDetailData {
  hash: string;
  shortHash: string;
  author: string;
  date: string;
  subject: string;
  body: string;
  files: CommitFileStat[];
  totalAdded: number;
  totalDeleted: number;
}

export interface ProjectDocLink {
  label: string;
  path: string;
  kind: 'sop' | 'report' | 'doc';
}

export interface ProjectTelemetry {
  scriptFiles: number;
  scriptLines: number;
  scriptBytes: number;
  imageFiles: number;
  imageBytes: number;
  modelFiles: number;
  modelBytes: number;
  audioFiles: number;
  audioBytes: number;
  totalAssetBytes: number;
  adEnabled: boolean;
  adSpaceCount: number;
  daily14: { dateLabel: string; count: number; isToday: boolean }[];
  commits14d: number;
  activeDays14d: number;
  quickDocs: ProjectDocLink[];
}

export interface HeatmapCell {
  dateKey: string;
  label: string;
  count: number;
  games: { name: string; count: number }[];
}

export interface StudioActivityItem {
  id: string;
  projectId: string;
  projectName: string;
  coverPath: string | null;
  hash: string;
  shortHash: string;
  date: string;
  title: string;
  version: string | null;
  kind: 'version' | 'feat' | 'fix' | 'opt' | 'normal';
}

export interface StudioPulseData {
  heatmap: HeatmapCell[];
  totalCommits140d: number;
  currentStreak: number;
  longestStreak: number;
  activeDays140d: number;
  bestDayCount: number;
  bestDayLabel: string;
  topGames: { id: string; name: string; commits: number; coverPath: string | null }[];
  recentActivity: StudioActivityItem[];
}

export interface SopDocItem {
  id: string;
  title: string;
  fileName: string;
  relativePath: string;
  absPath: string;
  category: 'overview' | 'flow' | 'spec' | 'template';
  excerpt: string;
  searchText: string;
}

export interface SopStageItem {
  index: number;
  name: string;
  input: string;
  work: string;
  pass: string;
  fail: string;
  requiresConfirm: boolean;
}

export interface SopBatchTaskItem {
  id: string;
  title: string;
  done: boolean;
}

export interface SopGateDecision {
  approved: boolean;
  approvedAt?: string;
  note?: string;
}

export type SopGameDimension = '3d' | '2d';

export type SopGamePerspective =
  | 'fpv-3d'
  | 'tps-3d'
  | 'iso-3d'
  | '2d-cozy'
  | '2d-casual'
  | '2d-card'
  | '2d-action'
  | '2d';

export interface SopInspirationRef {
  appId: string;
  title: string;
  icon?: string;
  boardLabel?: string;
  hits?: number;
  score?: string;
  tags?: string[];
  recText?: string;
}

export interface SopInspirationMeta {
  source: 'radar' | 'ai' | 'manual';
  tagline?: string;
  marketHook?: string;
  twist?: string;
  riskNote?: string;
  referenceGames?: SopInspirationRef[];
  createdAt?: string;
}

export interface SopProjectBoard {
  version: string;
  boardSchemaVersion?: number;
  updatedAt: string;
  currentStep: number; // 1..7
  dimension: SopGameDimension;
  perspective: SopGamePerspective;
  renderMode2d?: 'hybrid' | 'yoga' | 'nanovg';
  orientation: 'landscape' | 'portrait';
  gameName?: string;
  genre?: string;
  coreLoop: string;
  outOfScope: string;
  playtestNotes: string;
  inspiration?: SopInspirationMeta;
  paradigmId: string;
  fontPrimary: string;
  fontAccent: string;
  customColors: {
    surface: string;
    card: string;
    primary: string;
    accent: string;
  };
  checklist: Record<string, boolean>;
  gates: {
    gameplay: SopGateDecision;
    verticalSlice: SopGateDecision;
    releaseCandidate: SopGateDecision;
  };
  batches: SopBatchTaskItem[];
  stepNotes: Record<string, string>;
}

export interface SopDraftSummary {
  id: string;
  name: string;
  genre?: string;
  coreLoop?: string;
  dimension: SopGameDimension;
  perspective: SopGamePerspective;
  orientation?: 'landscape' | 'portrait';
  currentStep: number;
  doneChecks: number;
  totalChecks: number;
  updatedAt: string;
}

export interface SopCreateGameOptions {
  name: string;
  folderName?: string;
  parentDir?: string;
  board: SopProjectBoard;
  draftId?: string;
}

export interface SopCreateGameResult {
  ok: boolean;
  projectPath?: string;
  projectId?: string;
  created?: string[];
  error?: string;
}

export interface SopBoardSaveResult {
  ok: boolean;
  board?: SopProjectBoard;
  syncedDocs?: string[];
  error?: string;
}

export interface SopResourceFile {
  path: string;
  name: string;
  bytes: number;
  exists: boolean;
}

export interface SopLibraryResource {
  id: string;
  kind: 'paradigm' | 'reference' | 'font' | string;
  dimension?: SopGameDimension;
  orientation?: 'landscape' | 'portrait';
  title: string;
  tag?: string;
  role?: string;
  script?: string;
  recommendFor?: string;
  recommendedFonts?: string;
  layoutRules?: string[];
  tokens?: Record<string, string>;
  source: string;
  version: string;
  downloadUrl?: string;
  fontPath?: string;
  family?: string;
  usage: string;
  license?: string;
  previewPath?: string;
  previewExists?: boolean;
  verification?: string;
  fontCheck?: {
    status: string;
    glyphs?: number;
    scope?: string;
  };
  installed: boolean;
  files: SopResourceFile[];
}

export interface SopGenerationVisualArtifact {
  id: string;
  step: string;
  title: string;
  badge: string;
  path: string;
  exists: boolean;
  summary: string;
}

export interface SopGenerationRemainingItem {
  id: string;
  tool: string;
  targetSize?: string;
  transparent?: boolean;
  prompt?: string;
  title?: string;
  style?: string;
  sounds?: { name: string; duration: number; text: string }[];
}

export interface SopGenerationPlan {
  status: string;
  sopVersion?: string;
  date: string;
  theme?: string;
  subtitle?: string;
  styleAnchor?: string;
  decision?: string;
  visualArtifacts: SopGenerationVisualArtifact[];
  designTokenLua?: string;
  initialRequest?: {
    name: string;
    prompt: string;
    aspectRatio?: string;
    targetSize?: string;
  };
  remaining: SopGenerationRemainingItem[];
  rawJson: string;
}

export interface SopConnectResult {
  ok: boolean;
  project: string;
  mode: 'new' | 'existing';
  created: string[];
  unchanged: boolean;
  error?: string;
}

export type SkillClientId = 'antigravity' | 'codex' | 'claude' | 'cursor' | 'dsh';

export interface BundledSkillInfo {
  id: string;
  title: string;
  stageBadge: string;
  description: string;
  fileCount: number;
  installedTargets: Record<SkillClientId, 'installed' | 'outdated' | 'missing'>;
}

export interface SopSkillInstallOptions {
  target?: SkillClientId;
  skillIds?: string[];
  overwrite?: boolean;
}

export interface SopSkillInstallResult {
  ok: boolean;
  target?: SkillClientId;
  installedPath?: string;
  installedIds?: string[];
  skippedIds?: string[];
  files?: number;
  error?: string;
}

export interface SopFontDownloadProgress {
  current: number;
  total: number;
  label: string;
  status: 'downloading' | 'extracting' | 'done' | 'error';
  error?: string;
}

export interface SopReportItem {
  id: string;
  title: string;
  absPath: string;
  kind: 'qa' | 'diagnosis';
  updatedAt: string;
}

export interface SopLibraryData {
  sopVersion: string;
  rootPath: string;
  dataLibraryRoot: string;
  defaultWorkspaceRoot: string;
  source: 'custom' | 'local' | 'bundled';
  docs: SopDocItem[];
  stages: SopStageItem[];
  resources: SopLibraryResource[];
  generationPlan: SopGenerationPlan | null;
  generationPlan2d: SopGenerationPlan | null;
  fontSpecimensAvailable: boolean;
  fontInstalledCount: number;
  fontTotalCount: number;
  reports: SopReportItem[];
  bundledSkills: BundledSkillInfo[];
}

export type FeedbackCategoryId =
  | 'ad'
  | 'crash'
  | 'save'
  | 'balance'
  | 'ui'
  | 'praise'
  | 'other';

export interface TapTapRatingSummary {
  score: string;
  latestScore?: string;
  latestVersionScore?: string;
  totalReviews: number;
  latestVersionReviews?: number;
  feedCount?: number;
  voteDistribution: Record<'1' | '2' | '3' | '4' | '5', number>;
}

export interface TapTapReviewItem {
  id: string;
  author: string;
  score: number;
  text: string;
  device?: string;
  playedMinutes?: number;
  stageLabel?: string;
  ups: number;
  comments: number;
  createdAt: string;
  url: string;
  categories: FeedbackCategoryId[];
}

export interface TapTapForumPostItem {
  id: string;
  author: string;
  title: string;
  text: string;
  ups: number;
  comments: number;
  createdAt: string;
  url: string;
  categories: FeedbackCategoryId[];
}

export interface FeedbackCategoryStat {
  id: FeedbackCategoryId;
  label: string;
  count: number;
  lowStarCount: number;
}

export interface AiFeedbackIssueItem {
  id: string;
  priority: 'P0' | 'P1' | 'P2';
  category: FeedbackCategoryId;
  title: string;
  detail: string;
  evidenceCount: number;
  devices?: string[];
  suggestedAction: string;
}

export interface AiFeedbackSummary {
  generatedAt: string;
  model: string;
  scope?: 'all' | 'new';
  reasoningEffort?: AiReasoningEffort;
  durationMs?: number;
  analyzedReviews?: number;
  analyzedForumPosts?: number;
  overview: string;
  issues: AiFeedbackIssueItem[];
  highlights: string[];
}

export interface TapTapFeedbackProgress {
  projectPath: string;
  mode: 'full' | 'incremental';
  phase: 'rating' | 'reviews' | 'forum' | 'done';
  reviewsFetched: number;
  reviewsTotal?: number;
  forumFetched: number;
  forumTotal?: number;
}

export interface TapTapFeedbackSnapshot {
  appId: string;
  groupId?: string;
  appTitle?: string;
  fetchedAt: string;
  lastSyncMode?: 'full' | 'incremental';
  lastSyncNewReviewIds?: string[];
  lastSyncNewForumIds?: string[];
  hasMoreReviews?: boolean;
  hasMoreForumPosts?: boolean;
  rating: TapTapRatingSummary;
  reviews: TapTapReviewItem[];
  forumPosts: TapTapForumPostItem[];
  categoryStats: FeedbackCategoryStat[];
  warnings?: string[];
  aiSummary?: AiFeedbackSummary | null;
}

export interface TapTapFeedbackFetchResult {
  ok: boolean;
  data?: TapTapFeedbackSnapshot;
  error?: string;
}

export interface TapTapStatsHistoryPoint {
  dateKey: string;
  heat: number;
  fans: number;
  reserve?: number;
  score?: string;
  fetchedAt: string;
}

export interface TapTapStatsSnapshot {
  appId: string;
  heat: number;
  fans: number;
  reserve?: number;
  reviewCount?: number;
  score?: string;
  fetchedAt: string;
  lastDateKey: string;
  prevHeat?: number;
  prevFans?: number;
  history: TapTapStatsHistoryPoint[];
}

export interface TapTapStatsFetchResult {
  ok: boolean;
  data?: TapTapStatsSnapshot;
  skipped?: boolean;
  rateLimited?: boolean;
  error?: string;
}

export interface TapTapStatsBatchProgress {
  current: number;
  total: number;
  projectPath: string;
  projectName: string;
  stats?: TapTapStatsSnapshot;
  error?: string;
  done?: boolean;
  rateLimited?: boolean;
}

export interface TapTapStatsBatchResult {
  ok: boolean;
  totalTargets: number;
  updated: number;
  skipped: number;
  failed: number;
  rateLimited?: boolean;
  error?: string;
}

export interface AiFeedbackSummarizeResult {
  ok: boolean;
  summary?: AiFeedbackSummary;
  error?: string;
}

export interface AiConnectionTestResult {
  ok: boolean;
  model?: string;
  error?: string;
}

export interface AiModelsListResult {
  ok: boolean;
  models?: string[];
  error?: string;
}

export type UpdateInstallMode = 'installer' | 'portable' | 'dev';

export interface UpdateAssetInfo {
  name: string;
  downloadUrl: string;
  size: number;
  sha256?: string;
}

export interface UpdateCheckResult {
  ok: boolean;
  currentVersion: string;
  latestVersion?: string;
  hasUpdate: boolean;
  installMode: UpdateInstallMode;
  releaseName?: string;
  releaseNotes?: string;
  publishedAt?: string;
  releaseUrl?: string;
  installerAsset?: UpdateAssetInfo;
  portableAsset?: UpdateAssetInfo;
  error?: string;
}

export interface UpdateDownloadProgress {
  stage: 'backup' | 'downloading' | 'verifying' | 'extracting' | 'applying' | 'error';
  percent: number;
  downloadedBytes?: number;
  totalBytes?: number;
  message: string;
}

export interface UpdateApplyResult {
  ok: boolean;
  backupPath?: string;
  error?: string;
}

export type RadarBoardKey = 'hot' | 'new' | 'game_jam';
export type RadarPeriodId = 'h1' | 'day' | 'week';

export interface RadarGameItem {
  id: string;
  rank: number;
  board: RadarBoardKey;
  title: string;
  icon?: string;
  score?: string;
  hits: number;
  reviews: number;
  fans: number;
  labels: string[];
  tags: string[];
  recText?: string;
  description?: string;
  isMaker: boolean;
  isMiniApp: boolean;
  storeUrl: string;
}

export interface RadarCalendarItem {
  id: string;
  title: string;
  icon?: string;
  type: string;
  eventType: number;
  startTime: number;
  dateOnly: boolean;
  isMaker: boolean;
  tags: string[];
  devs: string[];
  reserve: number;
  fans: number;
  reviews: number;
  score?: string;
  storeUrl: string;
}

export interface RadarCalendarData {
  dateKey: string;
  total: number;
  items: RadarCalendarItem[];
  fetchedAt: string;
}

export interface RadarHistorySnapshot {
  ts: number;
  items: [string, number, number][];
}

export type CompetitorDimension = '3d' | '2d' | 'unknown';

export type SaturationVerdict =
  | 'blue_ocean'
  | 'dimension_gap'
  | 'moderate'
  | 'red_ocean'
  | 'unchecked';

export interface RadarCompetitorItem {
  id: string;
  title: string;
  icon?: string;
  hits: number;
  fans: number;
  score?: string;
  tags: string[];
  recText?: string;
  description?: string;
  isMaker: boolean;
  isMiniApp: boolean;
  detectedDimension: CompetitorDimension;
  dimensionEvidence?: string;
  storeUrl: string;
}

export interface RadarSaturationCheck {
  checkedAt: string;
  keywords: string[];
  targetDimension: SopGameDimension;
  verdict: SaturationVerdict;
  summary: string;
  totalMatched: number;
  sameDimCount: number;
  otherDimCount: number;
  unknownDimCount: number;
  makerCount: number;
  competitors: RadarCompetitorItem[];
  error?: string;
}

export interface RadarThemeIdea {
  id: string;
  createdAt: string;
  title: string;
  tagline: string;
  genreTags: string[];
  searchKeywords?: string[];
  dimension: SopGameDimension;
  perspective: SopGamePerspective;
  orientation: 'landscape' | 'portrait';
  coreLoop: string;
  marketHook: string;
  twist: string;
  outOfScope: string;
  riskNote: string;
  inspiredBy: SopInspirationRef[];
  saturation?: RadarSaturationCheck;
  saved?: boolean;
  model?: string;
}

export interface RadarCacheData {
  fetchedAt: string | null;
  boards: Record<RadarBoardKey, RadarGameItem[]>;
  calendar: RadarCalendarData | null;
  history: Record<RadarBoardKey, RadarHistorySnapshot[]>;
  savedIdeas: RadarThemeIdea[];
  warnings?: string[];
  rateLimitedUntil?: number;
}

export interface RadarFetchProgress {
  phase: RadarBoardKey | 'calendar' | 'done';
  current: number;
  total: number;
  label: string;
}

export interface RadarFetchResult {
  ok: boolean;
  data?: RadarCacheData;
  skipped?: boolean;
  rateLimited?: boolean;
  error?: string;
}

export interface RadarBrainstormRequest {
  references: SopInspirationRef[];
  focusTags?: string[];
  trendSummary?: string;
  dimensionPref: 'auto' | '2d' | '3d';
  orientationPref: 'auto' | 'landscape' | 'portrait';
  scopePref: '2weeks' | '1month';
  userIdeaHint?: string;
  reasoningEffort?: AiReasoningEffort;
  autoCheckTapTap?: boolean;
  autoExcludeSaturated?: boolean;
  excludeTopics?: string[];
}

export interface RadarBrainstormProgress {
  stage: 'generating' | 'checking' | 'regenerating' | 'done';
  message: string;
  current?: number;
  total?: number;
}

export interface RadarBrainstormResult {
  ok: boolean;
  ideas?: RadarThemeIdea[];
  excludedIdeas?: RadarThemeIdea[];
  model?: string;
  durationMs?: number;
  regeneratedCount?: number;
  error?: string;
}

export interface RadarTopicCheckRequest {
  keywords: string[];
  targetDimension: SopGameDimension;
  ideaId?: string;
}

export interface RadarTopicCheckResult {
  ok: boolean;
  check?: RadarSaturationCheck;
  error?: string;
}

export type QuickFilterId =
  | 'creation'
  | 'radar'
  | 'all'
  | 'pulse'
  | 'sop'
  | 'dirty'
  | 'mismatch'
  | 'pending_build'
  | 'sync'
  | 'archived'
  | 'board'
  | 'settings';

export interface GameHubBridge {
  scanAll: () => Promise<ProjectCardData[]>;
  refreshProject: (projectPath: string, groupName?: string) => Promise<ProjectCardData>;
  getGitGraph: (projectPath: string, limit?: number) => Promise<GitGraphData>;
  getCommitDetail: (projectPath: string, hash: string) => Promise<CommitDetailData | null>;
  getProjectTelemetry: (projectPath: string) => Promise<ProjectTelemetry>;
  getStudioPulse: () => Promise<StudioPulseData>;
  getCachedRadar: () => Promise<RadarCacheData>;
  fetchRadar: (options?: { force?: boolean }) => Promise<RadarFetchResult>;
  onRadarProgress: (cb: (p: RadarFetchProgress) => void) => () => void;
  brainstormRadarIdeas: (req: RadarBrainstormRequest) => Promise<RadarBrainstormResult>;
  onRadarBrainstormProgress: (cb: (p: RadarBrainstormProgress) => void) => () => void;
  checkRadarTopicSaturation: (req: RadarTopicCheckRequest) => Promise<RadarTopicCheckResult>;
  saveRadarIdea: (idea: RadarThemeIdea) => Promise<RadarThemeIdea[]>;
  deleteRadarIdea: (ideaId: string) => Promise<RadarThemeIdea[]>;
  getCachedTapTapFeedback: (projectPath: string) => Promise<TapTapFeedbackSnapshot | null>;
  fetchTapTapStats: (
    projectPath: string,
    appId: string | number,
    options?: { force?: boolean }
  ) => Promise<TapTapStatsFetchResult>;
  syncAllTapTapStats: (options?: { force?: boolean }) => Promise<TapTapStatsBatchResult>;
  onTapTapStatsProgress: (cb: (p: TapTapStatsBatchProgress) => void) => () => void;
  fetchTapTapFeedback: (
    projectPath: string,
    appId: string | number,
    options?: { forceFull?: boolean }
  ) => Promise<TapTapFeedbackFetchResult>;
  onTapTapFeedbackProgress: (cb: (p: TapTapFeedbackProgress) => void) => () => void;
  summarizeTapTapFeedback: (
    projectPath: string,
    projectName: string,
    version?: string,
    scope?: 'all' | 'new',
    reasoningEffort?: AiReasoningEffort
  ) => Promise<AiFeedbackSummarizeResult>;
  testAiConnection: (config: AiProviderConfig) => Promise<AiConnectionTestResult>;
  listAiModels: (config: AiProviderConfig) => Promise<AiModelsListResult>;
  getSopLibrary: () => Promise<SopLibraryData>;
  readSopDoc: (absPath: string) => Promise<string>;
  openSopFolder: () => Promise<void>;
  openSopAsset: (relPath: string) => Promise<boolean>;
  connectProjectSop: (projectPath: string, mode: 'new' | 'existing') => Promise<SopConnectResult>;
  getSopProjectBoard: (projectPath: string) => Promise<SopProjectBoard>;
  saveSopProjectBoard: (
    projectPath: string,
    board: SopProjectBoard,
    syncMarkdown?: boolean
  ) => Promise<SopBoardSaveResult>;
  listSopDrafts: () => Promise<SopDraftSummary[]>;
  getSopDraft: (draftId: string) => Promise<SopProjectBoard>;
  saveSopDraft: (draftId: string, board: SopProjectBoard) => Promise<SopBoardSaveResult>;
  deleteSopDraft: (draftId: string) => Promise<boolean>;
  createSopGameProject: (options: SopCreateGameOptions) => Promise<SopCreateGameResult>;
  installSopSkill: (options?: SopSkillInstallOptions) => Promise<SopSkillInstallResult>;
  downloadSopFonts: () => Promise<{ ok: boolean; installed: number; total: number; error?: string }>;
  onSopFontProgress: (cb: (p: SopFontDownloadProgress) => void) => () => void;
  getState: () => Promise<HubPersistedState>;
  setTheme: (theme: 'dark' | 'light') => Promise<HubPersistedState>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<HubPersistedState>;
  getLoginStartup: () => Promise<boolean>;
  setLoginStartup: (enabled: boolean) => Promise<boolean>;
  getAppVersion: () => Promise<string>;
  checkForUpdates: () => Promise<UpdateCheckResult>;
  applyAppUpdate: (info: UpdateCheckResult) => Promise<UpdateApplyResult>;
  onUpdateProgress: (cb: (p: UpdateDownloadProgress) => void) => () => void;
  getDataPath: () => Promise<string>;
  exportBackup: () => Promise<string | null>;
  importBackup: () => Promise<HubPersistedState | null>;
  addRoot: (rootPath: string) => Promise<HubPersistedState>;
  removeRoot: (rootPath: string) => Promise<HubPersistedState>;
  setGlobalNotes: (notes: QuickNoteItem[]) => Promise<HubPersistedState>;
  updateProjectMeta: (projectPath: string, patch: Partial<ProjectUserMeta>) => Promise<ProjectUserMeta>;
  removeProjectsFromHub: (projectPaths: string[]) => Promise<HubPersistedState>;
  restoreRemovedProjects: (projectPaths?: string[]) => Promise<HubPersistedState>;
  setProjectTodos: (projectPath: string, todos: StageTodoItem[]) => Promise<ProjectUserMeta>;
  setProjectNotes: (projectPath: string, notes: QuickNoteItem[]) => Promise<ProjectUserMeta>;
  addBuildLog: (
    projectPath: string,
    entry: Omit<BuildLogEntry, 'id' | 'timestamp' | 'source'>
  ) => Promise<ProjectUserMeta>;
  deleteBuildLog: (projectPath: string, logId: string) => Promise<ProjectUserMeta>;
  pickFolder: () => Promise<string | null>;
  pickImage: () => Promise<string | null>;
  getFilePath: (file: File) => string;
  openFolder: (targetPath: string) => Promise<void>;
  openTerminal: (targetPath: string) => Promise<void>;
  openEditor: (targetPath: string) => Promise<boolean>;
  openExternal: (url: string) => Promise<boolean>;
  winMinimize: () => Promise<void>;
  winMaximize: () => Promise<boolean>;
  winClose: () => Promise<void>;
  winIsMaximized: () => Promise<boolean>;
  onWindowState: (cb: (maximized: boolean) => void) => () => void;
}

declare global {
  interface Window {
    gameHub: GameHubBridge;
  }
}
