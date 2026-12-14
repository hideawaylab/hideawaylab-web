import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { AppLayerBlueprint } from "./app-layers";
import type { AppQaReport } from "./app-qa";

export type ProjectType = "general" | "app" | "youtube";
export type PipelineType = "app" | "youtube";
export type TaskOwnerType = "ceo" | "guest";
export type TaskMode = "fast" | "deep";
export type LeaderModelId =
  | "gemini-4-hydrogen"
  | "gemini-3.5-flash-lite"
  | "gemini-3.1-flash-lite"
  | "gemini-4-argon"
  | "gemini-4-neon"
  | "provider:openai"
  | "provider:openai-mini"
  | "provider:openai-astra"
  | "provider:openai-sol"
  | "provider:openai-terra"
  | "provider:openai-luna";
export type WorkerModelId =
  | "gemini-3.5-flash-lite"
  | "gemini-3.1-flash-lite"
  | "gemini-4-hydrogen"
  | "provider:openai"
  | "provider:openai-mini"
  | "provider:openai-astra"
  | "provider:openai-sol"
  | "provider:openai-terra"
  | "provider:openai-luna";
export type ReviewVerdict = "PASS" | "REJECT" | "MEETING";
export type TaskStatus = "진행 중" | "승인 대기" | "회의 소집" | "완료" | "오류";
export type TaskCategory =
  | "앱 · 서비스 개발"
  | "유튜브 · 영상 제작"
  | "신규 수익화 · 사업"
  | "일반 질문 · 리서치"
  | "마케팅 · 콘텐츠"
  | "재무 · 운영"
  | "기타";

export const TASK_CATEGORIES: readonly TaskCategory[] = [
  "앱 · 서비스 개발",
  "유튜브 · 영상 제작",
  "신규 수익화 · 사업",
  "일반 질문 · 리서치",
  "마케팅 · 콘텐츠",
  "재무 · 운영",
  "기타",
] as const;

export const GUEST_DAILY_LIMIT = 3;

export type AgentRoleName =
  | "총괄 PM AI"
  | "품질 리뷰어 AI"
  | "재무 분석가 AI"
  | "기획 · 리서치 AI"
  | "개발 AI"
  | "마케팅 · 카피 AI"
  | "AI 팀 토론"
  | "실무 도구"
  | "대표자";

export type ProposalStatus = "pending" | "approved" | "dismissed";

export interface AppUpdateProposal {
  bumpType: "patch" | "major";
  proposedVersion: string;
  title: string;
  changeSummary: string;
  buildInstruction: string;
}

export interface AgentLogRecord {
  id: number;
  taskId: string;
  agentRole: AgentRoleName;
  stepTitle: string;
  content: string;
  createdAt: string;
}

export interface TeamMeetingNote {
  role: AgentRoleName;
  opinion: string;
  modelUsed: string;
}

export interface ProjectMessageRecord {
  id: number;
  taskId: string;
  senderRole: AgentRoleName;
  targetAgent: string | null;
  content: string;
  modelUsed: string | null;
  proposal: AppUpdateProposal | null;
  proposalStatus: ProposalStatus | null;
  appliedAppId: number | null;
  teamNotes: TeamMeetingNote[];
  createdAt: string;
}

export interface GeneratedAppRecord {
  id: number;
  taskId: string;
  version: number;
  versionLabel: string;
  slug: string;
  appName: string;
  summary: string;
  featureManifest: string[];
  layers: AppLayerBlueprint | null;
  qaReport: AppQaReport | null;
  htmlCode: string;
  isPublished: boolean;
  promptUsed: string;
  modelUsed: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkspaceTaskRecord {
  id: string;
  title: string;
  projectType: ProjectType;
  pipelineType: PipelineType;
  ownerType: TaskOwnerType;
  guestSessionId: string | null;
  category: TaskCategory;
  directive: string;
  mode: TaskMode;
  model: string;
  leaderModel: LeaderModelId;
  workerModel: WorkerModelId;
  maxReviewRounds: number;
  reviewRounds: number;
  reviewScore: number | null;
  reviewVerdict: ReviewVerdict | null;
  referenceUrls: string[];
  attachmentName: string | null;
  attachmentMime: string | null;
  status: TaskStatus;
  finalReport: string | null;
  financeSummary: string | null;
  meetingAgenda: string | null;
  ceoFeedback: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  logs: AgentLogRecord[];
  messageCount?: number;
  appVersionCount?: number;
}

export type YoutubeAspectRatio = "9:16" | "16:9";
export type YoutubeClipKind = "image" | "video" | "audio";
export type YoutubeSubtitlePreset = "clean" | "box" | "shorts-bold" | "cinema";
export type YoutubeSubtitlePosition = "bottom" | "middle" | "top";
export type YoutubeSubtitleSize = "sm" | "md" | "lg";
export type YoutubeOriginalAudioMode = "mute" | "duck" | "full";
export type YoutubeRenderJobStatus = "queued" | "running" | "done" | "error";

export interface YoutubeClipRecord {
  id: number;
  taskId: string;
  sortOrder: number;
  mediaKind: YoutubeClipKind;
  originalName: string;
  fileName: string;
  thumbFileName: string | null;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
  hasAudio: boolean;
  trimStartSec: number;
  trimEndSec: number;
  createdAt: string;
}

export type YoutubeVoiceId =
  | "female"
  | "male"
  | "none"
  | "openai:coral"
  | "openai:nova"
  | "openai:alloy"
  | "openai:echo"
  | "openai:shimmer"
  | "openai:onyx";

export type YoutubeTransitionStyle = "none" | "fade";

export interface YoutubeSharedBgmRecord {
  id: number;
  title: string;
  mood: string;
  fileName: string;
  durationSec: number;
  sizeBytes: number;
  isBuiltin: boolean;
  createdAt: string;
}

export interface YoutubeOAuthRecord {
  channelId: string;
  channelTitle: string;
  channelHandle: string | null;
  refreshToken: string;
  accessToken: string | null;
  expiryMs: number;
  updatedAt: string;
}

export interface YoutubeAudioMixConfig {
  originalAudioMode: YoutubeOriginalAudioMode;
  originalVolume: number; // 0..100
  narrationVolume: number; // 0..100
  bgmClipId: number | null;
  sharedBgmId?: number | null;
  bgmVolume: number; // 0..100
}

export interface YoutubeSubtitleStyleConfig {
  enabled: boolean;
  preset: YoutubeSubtitlePreset;
  position: YoutubeSubtitlePosition;
  fontSize: YoutubeSubtitleSize;
  textColor: string; // #RRGGBB
  outlineColor: string; // #RRGGBB
  bgBox: boolean;
  fontFamily?: string;
  headerEnabled?: boolean;
  headerText?: string;
  rhythmicSplit?: boolean;
  transition?: YoutubeTransitionStyle;
}

export interface YoutubeEditableScene {
  id: string;
  clipId: number;
  enabled: boolean;
  durationSec: number;
  trimStartSec: number;
  trimEndSec: number;
  subtitle: string;
  narration: string;
  motion: "zoom-in" | "zoom-out" | "pan-left" | "pan-right" | "static";
  voiceRecordingFile?: string | null;
}

export interface YoutubeDraftRecord {
  taskId: string;
  aspectRatio: YoutubeAspectRatio;
  voice: YoutubeVoiceId;
  audioMix: YoutubeAudioMixConfig;
  subtitleStyle: YoutubeSubtitleStyleConfig;
  seo: YoutubeSeoPack;
  scenes: YoutubeEditableScene[];
  modelUsed: string | null;
  updatedAt: string;
}

export interface YoutubeRenderJobRecord {
  id: string;
  taskId: string;
  status: YoutubeRenderJobStatus;
  progress: number;
  stage: string;
  videoId: number | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export const DEFAULT_YOUTUBE_AUDIO_MIX: YoutubeAudioMixConfig = {
  originalAudioMode: "duck",
  originalVolume: 35,
  narrationVolume: 100,
  bgmClipId: null,
  sharedBgmId: null,
  bgmVolume: 22,
};

export const DEFAULT_YOUTUBE_SUBTITLE_STYLE: YoutubeSubtitleStyleConfig = {
  enabled: true,
  preset: "clean",
  position: "bottom",
  fontSize: "md",
  textColor: "#FFFFFF",
  outlineColor: "#000000",
  bgBox: false,
  fontFamily: "auto",
  headerEnabled: false,
  headerText: "",
  rhythmicSplit: true,
  transition: "fade",
};

export interface YoutubeScenePlan {
  sceneIndex: number;
  mediaIndex: number;
  mediaName: string;
  mediaKind: "image" | "video";
  durationSec: number;
  startSec: number;
  endSec: number;
  narration: string;
  subtitle: string;
  motion: "zoom-in" | "zoom-out" | "pan-left" | "pan-right" | "static";
}

export interface YoutubeSeoPack {
  videoTitle: string;
  description: string;
  tags: string[];
  thumbnailCopy: string;
}

export interface YoutubeVideoRecord {
  id: number;
  taskId: string;
  version: number;
  title: string;
  aspectRatio: YoutubeAspectRatio;
  status: "ready" | "error";
  durationSec: number;
  fileName: string;
  srtContent: string;
  scenes: YoutubeScenePlan[];
  seo: YoutubeSeoPack;
  hasAudio: boolean;
  modelUsed: string;
  errorMessage: string | null;
  youtubeVideoId?: string | null;
  youtubeUrl?: string | null;
  youtubePrivacy?: string | null;
  createdAt: string;
}

export interface ProjectDetailBundle {
  task: WorkspaceTaskRecord;
  messages: ProjectMessageRecord[];
  apps: GeneratedAppRecord[];
  videos: YoutubeVideoRecord[];
}

interface RawTaskRow {
  id: string;
  title: string;
  project_type: string | null;
  pipeline_type: string | null;
  owner_type: string | null;
  guest_session_id: string | null;
  category: string | null;
  directive: string;
  mode: string;
  model: string;
  leader_model: string | null;
  worker_model: string | null;
  max_review_rounds: number | null;
  review_rounds: number | null;
  review_score: number | null;
  review_verdict: string | null;
  reference_urls: string | null;
  attachment_name: string | null;
  attachment_mime: string | null;
  status: string;
  final_report: string | null;
  finance_summary: string | null;
  meeting_agenda: string | null;
  ceo_feedback: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

interface RawLogRow {
  id: number;
  task_id: string;
  agent_role: string;
  step_title: string;
  content: string;
  created_at: string;
}

interface RawMessageRow {
  id: number;
  task_id: string;
  sender_role: string;
  target_agent: string | null;
  content: string;
  model_used: string | null;
  proposal_json: string | null;
  proposal_status: string | null;
  applied_app_id: number | null;
  team_notes_json: string | null;
  created_at: string;
}

interface RawAppRow {
  id: number;
  task_id: string;
  version: number;
  version_label: string | null;
  slug: string;
  app_name: string;
  summary: string;
  feature_manifest: string | null;
  layers_json: string | null;
  qa_report_json: string | null;
  html_code: string;
  is_published: number;
  prompt_used: string;
  model_used: string;
  created_at: string;
  updated_at: string;
}

interface RawYoutubeVideoRow {
  id: number;
  task_id: string;
  version: number;
  title: string;
  aspect_ratio: string;
  status: string;
  duration_sec: number;
  file_name: string;
  srt_content: string;
  scenes_json: string;
  seo_json: string;
  has_audio: number;
  model_used: string | null;
  error_message: string | null;
  youtube_video_id: string | null;
  youtube_url: string | null;
  youtube_privacy: string | null;
  created_at: string;
}

let dbInstance: DatabaseSync | null = null;

function ensureTableColumns(
  db: DatabaseSync,
  tableName: string,
  migrations: Array<{ name: string; sql: string }>
): void {
  const cols = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{
    name: string;
  }>;
  const existing = new Set(cols.map((c) => c.name));
  for (const m of migrations) {
    if (!existing.has(m.name)) {
      db.exec(m.sql);
    }
  }
}

function getDb(): DatabaseSync {
  if (dbInstance) {
    return dbInstance;
  }

  const dataDir = path.join(process.cwd(), "data");
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, "workspace.db");

  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      project_type TEXT NOT NULL DEFAULT 'app',
      category TEXT NOT NULL DEFAULT '앱 · 서비스 개발',
      directive TEXT NOT NULL,
      mode TEXT NOT NULL,
      model TEXT NOT NULL,
      leader_model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen',
      worker_model TEXT NOT NULL DEFAULT 'gemini-3.5-flash-lite',
      max_review_rounds INTEGER NOT NULL DEFAULT 2,
      review_rounds INTEGER NOT NULL DEFAULT 0,
      review_score INTEGER,
      review_verdict TEXT,
      reference_urls TEXT,
      attachment_name TEXT,
      attachment_mime TEXT,
      status TEXT NOT NULL,
      final_report TEXT,
      finance_summary TEXT,
      meeting_agenda TEXT,
      ceo_feedback TEXT,
      error_message TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS agent_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id TEXT NOT NULL,
      agent_role TEXT NOT NULL,
      step_title TEXT NOT NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS project_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id TEXT NOT NULL,
      sender_role TEXT NOT NULL,
      target_agent TEXT,
      content TEXT NOT NULL,
      model_used TEXT,
      proposal_json TEXT,
      proposal_status TEXT,
      applied_app_id INTEGER,
      team_notes_json TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS generated_apps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      version_label TEXT,
      slug TEXT UNIQUE NOT NULL,
      app_name TEXT NOT NULL,
      summary TEXT NOT NULL,
      feature_manifest TEXT,
      layers_json TEXT,
      qa_report_json TEXT,
      html_code TEXT NOT NULL,
      is_published INTEGER NOT NULL DEFAULT 0,
      prompt_used TEXT NOT NULL,
      model_used TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS guest_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      usage_date TEXT NOT NULL,
      session_id TEXT NOT NULL,
      ip_hash TEXT NOT NULL,
      action TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS youtube_videos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      title TEXT NOT NULL,
      aspect_ratio TEXT NOT NULL DEFAULT '9:16',
      status TEXT NOT NULL DEFAULT 'ready',
      duration_sec REAL NOT NULL DEFAULT 0,
      file_name TEXT NOT NULL,
      srt_content TEXT NOT NULL,
      scenes_json TEXT NOT NULL,
      seo_json TEXT NOT NULL,
      has_audio INTEGER NOT NULL DEFAULT 0,
      model_used TEXT,
      error_message TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS youtube_clips (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_id TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      media_kind TEXT NOT NULL,
      original_name TEXT NOT NULL,
      file_name TEXT NOT NULL,
      thumb_file_name TEXT,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      duration_sec REAL NOT NULL DEFAULT 0,
      width INTEGER NOT NULL DEFAULT 0,
      height INTEGER NOT NULL DEFAULT 0,
      has_audio INTEGER NOT NULL DEFAULT 0,
      trim_start_sec REAL NOT NULL DEFAULT 0,
      trim_end_sec REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS youtube_drafts (
      task_id TEXT PRIMARY KEY,
      aspect_ratio TEXT NOT NULL DEFAULT '16:9',
      voice TEXT NOT NULL DEFAULT 'female',
      audio_mix_json TEXT NOT NULL,
      subtitle_style_json TEXT NOT NULL,
      seo_json TEXT NOT NULL,
      scenes_json TEXT NOT NULL,
      model_used TEXT,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS youtube_render_jobs (
      id TEXT PRIMARY KEY,
      task_id TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      progress INTEGER NOT NULL DEFAULT 0,
      stage TEXT NOT NULL DEFAULT '렌더링 준비 중',
      video_id INTEGER,
      error_message TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS youtube_shared_bgm (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      mood TEXT NOT NULL DEFAULT '일반',
      file_name TEXT UNIQUE NOT NULL,
      duration_sec REAL NOT NULL DEFAULT 30,
      size_bytes INTEGER NOT NULL DEFAULT 0,
      is_builtin INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS youtube_oauth_tokens (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      channel_id TEXT NOT NULL,
      channel_title TEXT NOT NULL,
      channel_handle TEXT,
      refresh_token TEXT NOT NULL,
      access_token TEXT,
      expiry_ms INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_agent_logs_task_id ON agent_logs(task_id);
    CREATE INDEX IF NOT EXISTS idx_project_messages_task_id ON project_messages(task_id);
    CREATE INDEX IF NOT EXISTS idx_generated_apps_task_id ON generated_apps(task_id);
    CREATE INDEX IF NOT EXISTS idx_generated_apps_slug ON generated_apps(slug);
    CREATE INDEX IF NOT EXISTS idx_youtube_videos_task_id ON youtube_videos(task_id);
    CREATE INDEX IF NOT EXISTS idx_youtube_clips_task_id ON youtube_clips(task_id, sort_order);
    CREATE INDEX IF NOT EXISTS idx_youtube_render_jobs_task_id ON youtube_render_jobs(task_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_tasks_created_at ON tasks(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_guest_usage_date_session ON guest_usage(usage_date, session_id);
    CREATE INDEX IF NOT EXISTS idx_guest_usage_date_ip ON guest_usage(usage_date, ip_hash);
  `);

  ensureTableColumns(db, "tasks", [
    {
      name: "project_type",
      sql: "ALTER TABLE tasks ADD COLUMN project_type TEXT NOT NULL DEFAULT 'app'",
    },
    {
      name: "pipeline_type",
      sql: "ALTER TABLE tasks ADD COLUMN pipeline_type TEXT NOT NULL DEFAULT 'app'",
    },
    {
      name: "owner_type",
      sql: "ALTER TABLE tasks ADD COLUMN owner_type TEXT NOT NULL DEFAULT 'ceo'",
    },
    {
      name: "guest_session_id",
      sql: "ALTER TABLE tasks ADD COLUMN guest_session_id TEXT",
    },
    {
      name: "category",
      sql: "ALTER TABLE tasks ADD COLUMN category TEXT NOT NULL DEFAULT '앱 · 서비스 개발'",
    },
    {
      name: "leader_model",
      sql: "ALTER TABLE tasks ADD COLUMN leader_model TEXT NOT NULL DEFAULT 'gemini-4-hydrogen'",
    },
    {
      name: "worker_model",
      sql: "ALTER TABLE tasks ADD COLUMN worker_model TEXT NOT NULL DEFAULT 'gemini-3.5-flash-lite'",
    },
    {
      name: "max_review_rounds",
      sql: "ALTER TABLE tasks ADD COLUMN max_review_rounds INTEGER NOT NULL DEFAULT 2",
    },
    {
      name: "review_rounds",
      sql: "ALTER TABLE tasks ADD COLUMN review_rounds INTEGER NOT NULL DEFAULT 0",
    },
    {
      name: "review_score",
      sql: "ALTER TABLE tasks ADD COLUMN review_score INTEGER",
    },
    {
      name: "review_verdict",
      sql: "ALTER TABLE tasks ADD COLUMN review_verdict TEXT",
    },
    {
      name: "reference_urls",
      sql: "ALTER TABLE tasks ADD COLUMN reference_urls TEXT",
    },
    {
      name: "attachment_name",
      sql: "ALTER TABLE tasks ADD COLUMN attachment_name TEXT",
    },
    {
      name: "attachment_mime",
      sql: "ALTER TABLE tasks ADD COLUMN attachment_mime TEXT",
    },
    {
      name: "finance_summary",
      sql: "ALTER TABLE tasks ADD COLUMN finance_summary TEXT",
    },
    {
      name: "meeting_agenda",
      sql: "ALTER TABLE tasks ADD COLUMN meeting_agenda TEXT",
    },
  ]);

  ensureTableColumns(db, "project_messages", [
    {
      name: "proposal_json",
      sql: "ALTER TABLE project_messages ADD COLUMN proposal_json TEXT",
    },
    {
      name: "proposal_status",
      sql: "ALTER TABLE project_messages ADD COLUMN proposal_status TEXT",
    },
    {
      name: "applied_app_id",
      sql: "ALTER TABLE project_messages ADD COLUMN applied_app_id INTEGER",
    },
    {
      name: "team_notes_json",
      sql: "ALTER TABLE project_messages ADD COLUMN team_notes_json TEXT",
    },
  ]);

  ensureTableColumns(db, "generated_apps", [
    {
      name: "version_label",
      sql: "ALTER TABLE generated_apps ADD COLUMN version_label TEXT",
    },
    {
      name: "feature_manifest",
      sql: "ALTER TABLE generated_apps ADD COLUMN feature_manifest TEXT",
    },
    {
      name: "layers_json",
      sql: "ALTER TABLE generated_apps ADD COLUMN layers_json TEXT",
    },
    {
      name: "qa_report_json",
      sql: "ALTER TABLE generated_apps ADD COLUMN qa_report_json TEXT",
    },
  ]);

  ensureTableColumns(db, "youtube_videos", [
    {
      name: "youtube_video_id",
      sql: "ALTER TABLE youtube_videos ADD COLUMN youtube_video_id TEXT",
    },
    {
      name: "youtube_url",
      sql: "ALTER TABLE youtube_videos ADD COLUMN youtube_url TEXT",
    },
    {
      name: "youtube_privacy",
      sql: "ALTER TABLE youtube_videos ADD COLUMN youtube_privacy TEXT",
    },
  ]);

  dbInstance = db;
  return db;
}

export function computeNextVersionLabel(
  currentLabel: string | null,
  bumpType: "patch" | "major"
): string {
  if (!currentLabel) {
    return "v1";
  }

  const match = currentLabel.trim().match(/^v?(\d+)(?:\.(\d+))?/i);
  if (!match) {
    return bumpType === "patch" ? "v1.1" : "v2";
  }

  const major = Number(match[1]);
  const minor = match[2] !== undefined ? Number(match[2]) : 0;

  if (bumpType === "patch") {
    return `v${major}.${minor + 1}`;
  }
  return `v${major + 1}`;
}

function parseReferenceUrls(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === "string")
      : [];
  } catch {
    return [];
  }
}

function parseProposal(raw: string | null): AppUpdateProposal | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AppUpdateProposal>;
    if (
      typeof parsed.proposedVersion === "string" &&
      typeof parsed.title === "string" &&
      typeof parsed.buildInstruction === "string"
    ) {
      return {
        bumpType: parsed.bumpType === "major" ? "major" : "patch",
        proposedVersion: parsed.proposedVersion,
        title: parsed.title,
        changeSummary:
          typeof parsed.changeSummary === "string" ? parsed.changeSummary : "",
        buildInstruction: parsed.buildInstruction,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function mapLogRow(row: RawLogRow): AgentLogRecord {
  return {
    id: row.id,
    taskId: row.task_id,
    agentRole: row.agent_role as AgentRoleName,
    stepTitle: row.step_title,
    content: row.content,
    createdAt: row.created_at,
  };
}

function parseTeamNotes(raw: string | null): TeamMeetingNote[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is TeamMeetingNote =>
        Boolean(item) &&
        typeof item === "object" &&
        typeof (item as TeamMeetingNote).role === "string" &&
        typeof (item as TeamMeetingNote).opinion === "string"
    );
  } catch {
    return [];
  }
}

function mapMessageRow(row: RawMessageRow): ProjectMessageRecord {
  return {
    id: row.id,
    taskId: row.task_id,
    senderRole: row.sender_role as AgentRoleName,
    targetAgent: row.target_agent,
    content: row.content,
    modelUsed: row.model_used,
    proposal: parseProposal(row.proposal_json),
    proposalStatus: (row.proposal_status as ProposalStatus | null) ?? null,
    appliedAppId: row.applied_app_id ?? null,
    teamNotes: parseTeamNotes(row.team_notes_json),
    createdAt: row.created_at,
  };
}

function parseFeatureManifest(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter(
        (v): v is string => typeof v === "string" && v.trim().length > 0
      );
    }
    return [];
  } catch {
    return [];
  }
}

function parseJsonObject<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as T) : null;
  } catch {
    return null;
  }
}

function mapAppRow(row: RawAppRow): GeneratedAppRecord {
  return {
    id: row.id,
    taskId: row.task_id,
    version: row.version,
    versionLabel: row.version_label?.trim() || `v${row.version}`,
    slug: row.slug,
    appName: row.app_name,
    summary: row.summary,
    featureManifest: parseFeatureManifest(row.feature_manifest),
    layers: parseJsonObject<AppLayerBlueprint>(row.layers_json),
    qaReport: parseJsonObject<AppQaReport>(row.qa_report_json),
    htmlCode: row.html_code,
    isPublished: row.is_published === 1,
    promptUsed: row.prompt_used,
    modelUsed: row.model_used,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapTaskRow(
  row: RawTaskRow,
  logs: AgentLogRecord[],
  extras?: { messageCount?: number; appVersionCount?: number }
): WorkspaceTaskRecord {
  const category = TASK_CATEGORIES.includes(row.category as TaskCategory)
    ? (row.category as TaskCategory)
    : "앱 · 서비스 개발";
  const projectType: ProjectType =
    row.project_type === "general"
      ? "general"
      : row.project_type === "youtube"
        ? "youtube"
        : "app";
  const pipelineType: PipelineType =
    row.pipeline_type === "youtube" || projectType === "youtube"
      ? "youtube"
      : "app";
  const ownerType: TaskOwnerType =
    row.owner_type === "guest" ? "guest" : "ceo";

  return {
    id: row.id,
    title: row.title,
    projectType,
    pipelineType,
    ownerType,
    guestSessionId: row.guest_session_id ?? null,
    category,
    directive: row.directive,
    mode: row.mode as TaskMode,
    model: row.model,
    leaderModel: (row.leader_model as LeaderModelId) || "gemini-4-hydrogen",
    workerModel: (row.worker_model as WorkerModelId) || "gemini-3.5-flash-lite",
    maxReviewRounds: row.max_review_rounds ?? 2,
    reviewRounds: row.review_rounds ?? 0,
    reviewScore: row.review_score ?? null,
    reviewVerdict: (row.review_verdict as ReviewVerdict | null) ?? null,
    referenceUrls: parseReferenceUrls(row.reference_urls),
    attachmentName: row.attachment_name ?? null,
    attachmentMime: row.attachment_mime ?? null,
    status: row.status as TaskStatus,
    finalReport: row.final_report,
    financeSummary: row.finance_summary ?? null,
    meetingAgenda: row.meeting_agenda ?? null,
    ceoFeedback: row.ceo_feedback,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    logs,
    messageCount: extras?.messageCount ?? 0,
    appVersionCount: extras?.appVersionCount ?? 0,
  };
}

function generateTaskId(db: DatabaseSync): string {
  const row = db
    .prepare("SELECT COUNT(*) as count FROM tasks")
    .get() as { count: number };
  const nextNumber = (row?.count ?? 0) + 1;
  const suffix = String(nextNumber).padStart(3, "0");
  const candidate = `TASK-${suffix}`;
  const exists = db
    .prepare("SELECT 1 FROM tasks WHERE id = ?")
    .get(candidate);
  if (!exists) {
    return candidate;
  }
  return `TASK-${Date.now().toString().slice(-6)}`;
}

export interface TaskListFilter {
  ownerType?: TaskOwnerType;
  guestSessionId?: string;
  includeAllOwners?: boolean;
  pipelineType?: PipelineType;
}

export function listTasksWithLogs(
  filter?: TaskListFilter
): WorkspaceTaskRecord[] {
  const db = getDb();
  const clauses: string[] = [];
  const params: Array<string> = [];

  if (filter?.guestSessionId) {
    clauses.push("owner_type = 'guest' AND guest_session_id = ?");
    params.push(filter.guestSessionId);
  } else if (!filter?.includeAllOwners) {
    const owner = filter?.ownerType ?? "ceo";
    clauses.push("COALESCE(owner_type, 'ceo') = ?");
    params.push(owner);
  }

  if (filter?.pipelineType) {
    clauses.push("COALESCE(pipeline_type, 'app') = ?");
    params.push(filter.pipelineType);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const taskRows = db
    .prepare(`SELECT * FROM tasks ${whereSql} ORDER BY updated_at DESC`)
    .all(...params) as unknown as RawTaskRow[];

  if (taskRows.length === 0) {
    return [];
  }

  const logRows = db
    .prepare("SELECT * FROM agent_logs ORDER BY id ASC")
    .all() as unknown as RawLogRow[];

  const msgCountRows = db
    .prepare(
      "SELECT task_id, COUNT(*) as cnt FROM project_messages GROUP BY task_id"
    )
    .all() as unknown as Array<{ task_id: string; cnt: number }>;

  const appCountRows = db
    .prepare(
      "SELECT task_id, COUNT(*) as cnt FROM generated_apps GROUP BY task_id"
    )
    .all() as unknown as Array<{ task_id: string; cnt: number }>;

  const msgCounts = new Map(msgCountRows.map((r) => [r.task_id, r.cnt]));
  const appCounts = new Map(appCountRows.map((r) => [r.task_id, r.cnt]));

  const logsByTask = new Map<string, AgentLogRecord[]>();
  for (const rawLog of logRows) {
    const mapped = mapLogRow(rawLog);
    const list = logsByTask.get(mapped.taskId);
    if (list) {
      list.push(mapped);
    } else {
      logsByTask.set(mapped.taskId, [mapped]);
    }
  }

  return taskRows.map((row) =>
    mapTaskRow(row, logsByTask.get(row.id) ?? [], {
      messageCount: msgCounts.get(row.id) ?? 0,
      appVersionCount: appCounts.get(row.id) ?? 0,
    })
  );
}

export function getTaskWithLogs(id: string): WorkspaceTaskRecord | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM tasks WHERE id = ?")
    .get(id) as unknown as RawTaskRow | undefined;

  if (!row) {
    return null;
  }

  const logRows = db
    .prepare("SELECT * FROM agent_logs WHERE task_id = ? ORDER BY id ASC")
    .all(id) as unknown as RawLogRow[];

  const msgCount = (
    db
      .prepare("SELECT COUNT(*) as cnt FROM project_messages WHERE task_id = ?")
      .get(id) as { cnt: number }
  )?.cnt;
  const appCount = (
    db
      .prepare("SELECT COUNT(*) as cnt FROM generated_apps WHERE task_id = ?")
      .get(id) as { cnt: number }
  )?.cnt;

  return mapTaskRow(row, logRows.map(mapLogRow), {
    messageCount: msgCount ?? 0,
    appVersionCount: appCount ?? 0,
  });
}

function mapYoutubeVideoRow(row: RawYoutubeVideoRow): YoutubeVideoRecord {
  const scenes = parseJsonObject<YoutubeScenePlan[]>(row.scenes_json);
  const seo = parseJsonObject<YoutubeSeoPack>(row.seo_json);
  return {
    id: row.id,
    taskId: row.task_id,
    version: row.version,
    title: row.title,
    aspectRatio: row.aspect_ratio === "16:9" ? "16:9" : "9:16",
    status: row.status === "error" ? "error" : "ready",
    durationSec: Number(row.duration_sec) || 0,
    fileName: row.file_name,
    srtContent: row.srt_content,
    scenes: Array.isArray(scenes) ? scenes : [],
    seo: seo ?? {
      videoTitle: row.title,
      description: "",
      tags: [],
      thumbnailCopy: "",
    },
    hasAudio: row.has_audio === 1,
    modelUsed: row.model_used ?? "gemini",
    errorMessage: row.error_message ?? null,
    youtubeVideoId: row.youtube_video_id ?? null,
    youtubeUrl: row.youtube_url ?? null,
    youtubePrivacy: row.youtube_privacy ?? null,
    createdAt: row.created_at,
  };
}

export function getProjectDetail(id: string): ProjectDetailBundle | null {
  const task = getTaskWithLogs(id);
  if (!task) {
    return null;
  }

  const db = getDb();
  const msgRows = db
    .prepare("SELECT * FROM project_messages WHERE task_id = ? ORDER BY id ASC")
    .all(id) as unknown as RawMessageRow[];

  const appRows = db
    .prepare(
      "SELECT * FROM generated_apps WHERE task_id = ? ORDER BY id DESC"
    )
    .all(id) as unknown as RawAppRow[];

  const videoRows = db
    .prepare(
      "SELECT * FROM youtube_videos WHERE task_id = ? ORDER BY id DESC"
    )
    .all(id) as unknown as RawYoutubeVideoRow[];

  return {
    task,
    messages: msgRows.map(mapMessageRow),
    apps: appRows.map(mapAppRow),
    videos: videoRows.map(mapYoutubeVideoRow),
  };
}

export function listYoutubeVideos(taskId: string): YoutubeVideoRecord[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM youtube_videos WHERE task_id = ? ORDER BY id DESC")
    .all(taskId) as unknown as RawYoutubeVideoRow[];
  return rows.map(mapYoutubeVideoRow);
}

export function getYoutubeVideo(
  videoId: number,
  taskId: string
): YoutubeVideoRecord | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM youtube_videos WHERE id = ? AND task_id = ?")
    .get(videoId, taskId) as unknown as RawYoutubeVideoRow | undefined;
  return row ? mapYoutubeVideoRow(row) : null;
}

export function createYoutubeVideoRecord(params: {
  taskId: string;
  title: string;
  aspectRatio: YoutubeAspectRatio;
  status: "ready" | "error";
  durationSec: number;
  fileName: string;
  srtContent: string;
  scenes: YoutubeScenePlan[];
  seo: YoutubeSeoPack;
  hasAudio: boolean;
  modelUsed: string;
  errorMessage?: string | null;
}): YoutubeVideoRecord {
  const db = getDb();
  const now = new Date().toISOString();
  const prev = db
    .prepare(
      "SELECT version FROM youtube_videos WHERE task_id = ? ORDER BY id DESC LIMIT 1"
    )
    .get(params.taskId) as { version: number } | undefined;
  const nextVersion = (prev?.version ?? 0) + 1;

  const result = db
    .prepare(
      `INSERT INTO youtube_videos (
        task_id, version, title, aspect_ratio, status, duration_sec,
        file_name, srt_content, scenes_json, seo_json, has_audio,
        model_used, error_message, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      params.taskId,
      nextVersion,
      params.title,
      params.aspectRatio,
      params.status,
      params.durationSec,
      params.fileName,
      params.srtContent,
      JSON.stringify(params.scenes),
      JSON.stringify(params.seo),
      params.hasAudio ? 1 : 0,
      params.modelUsed,
      params.errorMessage ?? null,
      now
    );

  db.prepare("UPDATE tasks SET updated_at = ? WHERE id = ?").run(
    now,
    params.taskId
  );

  const inserted = db
    .prepare("SELECT * FROM youtube_videos WHERE id = ?")
    .get(Number(result.lastInsertRowid)) as unknown as RawYoutubeVideoRow;
  return mapYoutubeVideoRow(inserted);
}

export function createTask(params: {
  directive: string;
  projectType: ProjectType;
  pipelineType?: PipelineType;
  ownerType?: TaskOwnerType;
  guestSessionId?: string | null;
  category: TaskCategory;
  mode: TaskMode;
  leaderModel: LeaderModelId;
  workerModel: WorkerModelId;
  maxReviewRounds: number;
  referenceUrls?: string[];
  attachmentName?: string | null;
  attachmentMime?: string | null;
}): WorkspaceTaskRecord {
  const db = getDb();
  const id = generateTaskId(db);
  const now = new Date().toISOString();
  const initialTitle =
    params.directive.length > 42
      ? `${params.directive.slice(0, 42)}…`
      : params.directive;
  const resolvedPipeline: PipelineType =
    params.pipelineType ?? (params.projectType === "youtube" ? "youtube" : "app");
  const resolvedOwner: TaskOwnerType = params.ownerType ?? "ceo";

  db.prepare(
    `INSERT INTO tasks (
      id, title, project_type, pipeline_type, owner_type, guest_session_id,
      category, directive, mode, model,
      leader_model, worker_model, max_review_rounds,
      review_rounds, reference_urls, attachment_name, attachment_mime,
      status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    initialTitle,
    params.projectType,
    resolvedPipeline,
    resolvedOwner,
    resolvedOwner === "guest" ? (params.guestSessionId ?? null) : null,
    params.category,
    params.directive,
    params.mode,
    `${params.leaderModel} / ${params.workerModel}`,
    params.leaderModel,
    params.workerModel,
    params.maxReviewRounds,
    params.referenceUrls && params.referenceUrls.length > 0
      ? JSON.stringify(params.referenceUrls)
      : null,
    params.attachmentName ?? null,
    params.attachmentMime ?? null,
    "진행 중",
    now,
    now
  );

  return getTaskWithLogs(id)!;
}

export function addAgentLog(params: {
  taskId: string;
  agentRole: AgentRoleName;
  stepTitle: string;
  content: string;
}): void {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO agent_logs (task_id, agent_role, step_title, content, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(params.taskId, params.agentRole, params.stepTitle, params.content, now);
  db.prepare("UPDATE tasks SET updated_at = ? WHERE id = ?").run(
    now,
    params.taskId
  );
}

export function addProjectMessage(params: {
  taskId: string;
  senderRole: AgentRoleName;
  targetAgent?: string | null;
  content: string;
  modelUsed?: string | null;
  proposal?: AppUpdateProposal | null;
  proposalStatus?: ProposalStatus | null;
  teamNotes?: TeamMeetingNote[] | null;
}): ProjectMessageRecord {
  const db = getDb();
  const now = new Date().toISOString();
  const result = db
    .prepare(
      `INSERT INTO project_messages (
        task_id, sender_role, target_agent, content, model_used,
        proposal_json, proposal_status, team_notes_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      params.taskId,
      params.senderRole,
      params.targetAgent ?? null,
      params.content,
      params.modelUsed ?? null,
      params.proposal ? JSON.stringify(params.proposal) : null,
      params.proposal ? (params.proposalStatus ?? "pending") : null,
      params.teamNotes && params.teamNotes.length > 0
        ? JSON.stringify(params.teamNotes)
        : null,
      now
    );

  db.prepare("UPDATE tasks SET updated_at = ? WHERE id = ?").run(
    now,
    params.taskId
  );

  const inserted = db
    .prepare("SELECT * FROM project_messages WHERE id = ?")
    .get(Number(result.lastInsertRowid)) as unknown as RawMessageRow;

  return mapMessageRow(inserted);
}

export function getProjectMessage(
  messageId: number,
  taskId: string
): ProjectMessageRecord | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM project_messages WHERE id = ? AND task_id = ?")
    .get(messageId, taskId) as unknown as RawMessageRow | undefined;
  return row ? mapMessageRow(row) : null;
}

export function updateProjectMessageProposal(params: {
  messageId: number;
  taskId: string;
  status: ProposalStatus;
  appliedAppId?: number | null;
}): ProjectMessageRecord | null {
  const db = getDb();
  const result = db
    .prepare(
      `UPDATE project_messages
       SET proposal_status = ?,
           applied_app_id = COALESCE(?, applied_app_id)
       WHERE id = ? AND task_id = ?`
    )
    .run(
      params.status,
      params.appliedAppId ?? null,
      params.messageId,
      params.taskId
    );

  if (Number(result.changes) === 0) {
    return null;
  }
  return getProjectMessage(params.messageId, params.taskId);
}

export function listProjectMessages(taskId: string): ProjectMessageRecord[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM project_messages WHERE task_id = ? ORDER BY id ASC")
    .all(taskId) as unknown as RawMessageRow[];
  return rows.map(mapMessageRow);
}

export function createGeneratedAppVersion(params: {
  taskId: string;
  appName: string;
  summary: string;
  featureManifest?: string[];
  layers?: AppLayerBlueprint | null;
  qaReport?: AppQaReport | null;
  htmlCode: string;
  promptUsed: string;
  modelUsed: string;
  versionLabel?: string;
  isPublished?: boolean;
}): GeneratedAppRecord {
  const db = getDb();
  const now = new Date().toISOString();

  const existingApps = db
    .prepare(
      "SELECT version, version_label FROM generated_apps WHERE task_id = ? ORDER BY id DESC"
    )
    .all(params.taskId) as unknown as Array<{
    version: number;
    version_label: string | null;
  }>;

  const nextVersion =
    existingApps.length > 0 ? existingApps[0].version + 1 : 1;
  const currentLatestLabel =
    existingApps.length > 0
      ? existingApps[0].version_label || `v${existingApps[0].version}`
      : null;

  const resolvedLabel =
    params.versionLabel?.trim() ||
    computeNextVersionLabel(currentLatestLabel, "major");

  const baseSlug = params.taskId.toLowerCase().replace(/[^a-z0-9-]/g, "");
  const labelSlugPart = resolvedLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  let slug = `${baseSlug}-${labelSlugPart}`;
  const slugTaken = db
    .prepare("SELECT 1 FROM generated_apps WHERE slug = ?")
    .get(slug);
  if (slugTaken) {
    slug = `${slug}-${Date.now().toString().slice(-4)}`;
  }

  const manifestJson =
    params.featureManifest && params.featureManifest.length > 0
      ? JSON.stringify(params.featureManifest)
      : null;
  const layersJson = params.layers ? JSON.stringify(params.layers) : null;
  const qaReportJson = params.qaReport ? JSON.stringify(params.qaReport) : null;

  const result = db
    .prepare(
      `INSERT INTO generated_apps (
        task_id, version, version_label, slug, app_name, summary, feature_manifest,
        layers_json, qa_report_json, html_code,
        is_published, prompt_used, model_used, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      params.taskId,
      nextVersion,
      resolvedLabel,
      slug,
      params.appName,
      params.summary,
      manifestJson,
      layersJson,
      qaReportJson,
      params.htmlCode,
      params.isPublished ? 1 : 0,
      params.promptUsed,
      params.modelUsed,
      now,
      now
    );

  db.prepare("UPDATE tasks SET updated_at = ? WHERE id = ?").run(
    now,
    params.taskId
  );

  const row = db
    .prepare("SELECT * FROM generated_apps WHERE id = ?")
    .get(Number(result.lastInsertRowid)) as unknown as RawAppRow;
  return mapAppRow(row);
}

export function listGeneratedApps(taskId: string): GeneratedAppRecord[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT * FROM generated_apps WHERE task_id = ? ORDER BY id DESC")
    .all(taskId) as unknown as RawAppRow[];
  return rows.map(mapAppRow);
}

export function setGeneratedAppPublished(
  appId: number,
  taskId: string,
  isPublished: boolean
): GeneratedAppRecord | null {
  const db = getDb();
  const now = new Date().toISOString();
  const result = db
    .prepare(
      "UPDATE generated_apps SET is_published = ?, updated_at = ? WHERE id = ? AND task_id = ?"
    )
    .run(isPublished ? 1 : 0, now, appId, taskId);

  if (Number(result.changes) === 0) {
    return null;
  }

  const row = db
    .prepare("SELECT * FROM generated_apps WHERE id = ?")
    .get(appId) as unknown as RawAppRow;
  return mapAppRow(row);
}

/**
 * Resolves either an exact version slug (e.g. `task-010-v3-1`) OR a stable project alias
 * (e.g. `task-010`), always serving the latest published version for stable project links.
 */
export function getPublishedAppBySlug(slug: string): GeneratedAppRecord | null {
  const db = getDb();
  const exact = db
    .prepare("SELECT * FROM generated_apps WHERE slug = ? AND is_published = 1")
    .get(slug) as unknown as RawAppRow | undefined;
  if (exact) {
    return mapAppRow(exact);
  }

  const latestByTask = db
    .prepare(
      `SELECT * FROM generated_apps
       WHERE LOWER(task_id) = LOWER(?) AND is_published = 1
       ORDER BY updated_at DESC, id DESC
       LIMIT 1`
    )
    .get(slug) as unknown as RawAppRow | undefined;
  return latestByTask ? mapAppRow(latestByTask) : null;
}

export function updateTask(
  id: string,
  updates: {
    title?: string;
    status?: TaskStatus;
    reviewRounds?: number;
    reviewScore?: number | null;
    reviewVerdict?: ReviewVerdict | null;
    finalReport?: string | null;
    financeSummary?: string | null;
    meetingAgenda?: string | null;
    ceoFeedback?: string | null;
    errorMessage?: string | null;
  }
): WorkspaceTaskRecord | null {
  const db = getDb();
  const existing = getTaskWithLogs(id);
  if (!existing) {
    return null;
  }

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE tasks
     SET title = ?,
         status = ?,
         review_rounds = ?,
         review_score = ?,
         review_verdict = ?,
         final_report = ?,
         finance_summary = ?,
         meeting_agenda = ?,
         ceo_feedback = ?,
         error_message = ?,
         updated_at = ?
     WHERE id = ?`
  ).run(
    updates.title ?? existing.title,
    updates.status ?? existing.status,
    updates.reviewRounds ?? existing.reviewRounds,
    updates.reviewScore !== undefined
      ? updates.reviewScore
      : existing.reviewScore,
    updates.reviewVerdict !== undefined
      ? updates.reviewVerdict
      : existing.reviewVerdict,
    updates.finalReport !== undefined
      ? updates.finalReport
      : existing.finalReport,
    updates.financeSummary !== undefined
      ? updates.financeSummary
      : existing.financeSummary,
    updates.meetingAgenda !== undefined
      ? updates.meetingAgenda
      : existing.meetingAgenda,
    updates.ceoFeedback !== undefined
      ? updates.ceoFeedback
      : existing.ceoFeedback,
    updates.errorMessage !== undefined
      ? updates.errorMessage
      : existing.errorMessage,
    now,
    id
  );

  return getTaskWithLogs(id);
}

export function deleteTask(id: string): boolean {
  const db = getDb();
  const result = db.prepare("DELETE FROM tasks WHERE id = ?").run(id);
  return Number(result.changes) > 0;
}

export function deleteTasksScoped(
  ids: string[],
  scope:
    | { ownerType: "ceo" }
    | { ownerType: "guest"; guestSessionId: string }
): number {
  const cleanIds = Array.from(
    new Set(ids.map((id) => id.trim()).filter((id) => id.length > 0))
  ).slice(0, 100);
  if (cleanIds.length === 0) return 0;

  const db = getDb();
  let deletedCount = 0;
  for (const id of cleanIds) {
    const res =
      scope.ownerType === "ceo"
        ? db.prepare("DELETE FROM tasks WHERE id = ?").run(id)
        : db
            .prepare(
              "DELETE FROM tasks WHERE id = ? AND owner_type = 'guest' AND guest_session_id = ?"
            )
            .run(id, scope.guestSessionId);
    deletedCount += Number(res.changes);
  }
  return deletedCount;
}

function getTodayKstDateString(): string {
  const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  return kst.toISOString().slice(0, 10);
}

export interface GuestQuotaStatus {
  used: number;
  limit: number;
  remaining: number;
}

export function getGuestDailyUsage(
  sessionId: string,
  ipHash: string
): GuestQuotaStatus {
  const db = getDb();
  const today = getTodayKstDateString();

  const bySession =
    (
      db
        .prepare(
          "SELECT COUNT(*) as cnt FROM guest_usage WHERE usage_date = ? AND session_id = ?"
        )
        .get(today, sessionId) as { cnt: number } | undefined
    )?.cnt ?? 0;

  const byIp =
    (
      db
        .prepare(
          "SELECT COUNT(*) as cnt FROM guest_usage WHERE usage_date = ? AND ip_hash = ?"
        )
        .get(today, ipHash) as { cnt: number } | undefined
    )?.cnt ?? 0;

  const used = Math.max(bySession, byIp);
  return {
    used,
    limit: GUEST_DAILY_LIMIT,
    remaining: Math.max(0, GUEST_DAILY_LIMIT - used),
  };
}

export function recordGuestUsage(
  sessionId: string,
  ipHash: string,
  action: string
): void {
  const db = getDb();
  const today = getTodayKstDateString();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO guest_usage (usage_date, session_id, ip_hash, action, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(today, sessionId, ipHash, action, now);
}

// === YouTube Studio Pro (Clip Bin, Editable Draft, Async Render Jobs) ===

interface RawYoutubeClipRow {
  id: number;
  task_id: string;
  sort_order: number;
  media_kind: string;
  original_name: string;
  file_name: string;
  thumb_file_name: string | null;
  mime_type: string;
  size_bytes: number;
  duration_sec: number;
  width: number;
  height: number;
  has_audio: number;
  trim_start_sec: number;
  trim_end_sec: number;
  created_at: string;
}

function mapYoutubeClipRow(row: RawYoutubeClipRow): YoutubeClipRecord {
  const kind: YoutubeClipKind =
    row.media_kind === "video" || row.media_kind === "audio"
      ? row.media_kind
      : "image";
  return {
    id: row.id,
    taskId: row.task_id,
    sortOrder: row.sort_order ?? 0,
    mediaKind: kind,
    originalName: row.original_name,
    fileName: row.file_name,
    thumbFileName: row.thumb_file_name ?? null,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes ?? 0,
    durationSec: row.duration_sec ?? 0,
    width: row.width ?? 0,
    height: row.height ?? 0,
    hasAudio: row.has_audio === 1,
    trimStartSec: row.trim_start_sec ?? 0,
    trimEndSec: row.trim_end_sec ?? 0,
    createdAt: row.created_at,
  };
}

export function listYoutubeClips(
  taskId: string,
  filterKind?: "visual" | "audio"
): YoutubeClipRecord[] {
  const db = getDb();
  const sql =
    filterKind === "audio"
      ? "SELECT * FROM youtube_clips WHERE task_id = ? AND media_kind = 'audio' ORDER BY sort_order ASC, id ASC"
      : filterKind === "visual"
        ? "SELECT * FROM youtube_clips WHERE task_id = ? AND media_kind != 'audio' ORDER BY sort_order ASC, id ASC"
        : "SELECT * FROM youtube_clips WHERE task_id = ? ORDER BY sort_order ASC, id ASC";
  const rows = db.prepare(sql).all(taskId) as unknown as RawYoutubeClipRow[];
  return rows.map(mapYoutubeClipRow);
}

export function getYoutubeClip(
  clipId: number,
  taskId: string
): YoutubeClipRecord | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM youtube_clips WHERE id = ? AND task_id = ?")
    .get(clipId, taskId) as RawYoutubeClipRow | undefined;
  return row ? mapYoutubeClipRow(row) : null;
}

export function addYoutubeClip(params: {
  taskId: string;
  mediaKind: YoutubeClipKind;
  originalName: string;
  fileName: string;
  thumbFileName?: string | null;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  width?: number;
  height?: number;
  hasAudio?: boolean;
}): YoutubeClipRecord {
  const db = getDb();
  const maxRow = db
    .prepare(
      "SELECT COALESCE(MAX(sort_order), -1) as max_order FROM youtube_clips WHERE task_id = ?"
    )
    .get(params.taskId) as { max_order: number } | undefined;
  const nextOrder = (maxRow?.max_order ?? -1) + 1;
  const now = new Date().toISOString();

  const res = db
    .prepare(
      `INSERT INTO youtube_clips (
        task_id, sort_order, media_kind, original_name, file_name,
        thumb_file_name, mime_type, size_bytes, duration_sec,
        width, height, has_audio, trim_start_sec, trim_end_sec, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`
    )
    .run(
      params.taskId,
      nextOrder,
      params.mediaKind,
      params.originalName,
      params.fileName,
      params.thumbFileName ?? null,
      params.mimeType,
      params.sizeBytes,
      params.durationSec,
      params.width ?? 0,
      params.height ?? 0,
      params.hasAudio ? 1 : 0,
      now
    );

  const insertedId = Number(res.lastInsertRowid);
  return getYoutubeClip(insertedId, params.taskId)!;
}

export function reorderYoutubeClips(taskId: string, clipIds: number[]): void {
  const db = getDb();
  const stmt = db.prepare(
    "UPDATE youtube_clips SET sort_order = ? WHERE id = ? AND task_id = ?"
  );
  for (let i = 0; i < clipIds.length; i += 1) {
    stmt.run(i, clipIds[i], taskId);
  }
}

export function updateYoutubeClipTrim(
  clipId: number,
  taskId: string,
  trimStartSec: number,
  trimEndSec: number
): YoutubeClipRecord | null {
  const db = getDb();
  db.prepare(
    "UPDATE youtube_clips SET trim_start_sec = ?, trim_end_sec = ? WHERE id = ? AND task_id = ?"
  ).run(
    Math.max(0, Number(trimStartSec) || 0),
    Math.max(0, Number(trimEndSec) || 0),
    clipId,
    taskId
  );
  return getYoutubeClip(clipId, taskId);
}

export function deleteYoutubeClip(clipId: number, taskId: string): boolean {
  const db = getDb();
  const res = db
    .prepare("DELETE FROM youtube_clips WHERE id = ? AND task_id = ?")
    .run(clipId, taskId);
  return Number(res.changes) > 0;
}

export function clearYoutubeClipsForTask(taskId: string): number {
  const db = getDb();
  const res = db
    .prepare("DELETE FROM youtube_clips WHERE task_id = ?")
    .run(taskId);
  return Number(res.changes);
}

interface RawYoutubeDraftRow {
  task_id: string;
  aspect_ratio: string;
  voice: string;
  audio_mix_json: string;
  subtitle_style_json: string;
  seo_json: string;
  scenes_json: string;
  model_used: string | null;
  updated_at: string;
}

const ALLOWED_YOUTUBE_VOICES = new Set<string>([
  "female",
  "male",
  "none",
  "openai:coral",
  "openai:nova",
  "openai:alloy",
  "openai:echo",
  "openai:shimmer",
  "openai:onyx",
]);

export function normalizeYoutubeVoiceId(raw: unknown): YoutubeVoiceId {
  if (typeof raw === "string" && ALLOWED_YOUTUBE_VOICES.has(raw)) {
    return raw as YoutubeVoiceId;
  }
  return "female";
}

export function getYoutubeDraft(taskId: string): YoutubeDraftRecord | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM youtube_drafts WHERE task_id = ?")
    .get(taskId) as RawYoutubeDraftRow | undefined;
  if (!row) return null;

  const audioMix = {
    ...DEFAULT_YOUTUBE_AUDIO_MIX,
    ...(parseJsonObject<Partial<YoutubeAudioMixConfig>>(row.audio_mix_json) ??
      {}),
  };
  const subtitleStyle = {
    ...DEFAULT_YOUTUBE_SUBTITLE_STYLE,
    ...(parseJsonObject<Partial<YoutubeSubtitleStyleConfig>>(
      row.subtitle_style_json
    ) ?? {}),
  };
  const seo = parseJsonObject<YoutubeSeoPack>(row.seo_json) ?? {
    videoTitle: "유튜브 영상",
    description: "",
    tags: [],
    thumbnailCopy: "",
  };
  let scenes: YoutubeEditableScene[] = [];
  try {
    const parsed = JSON.parse(row.scenes_json);
    if (Array.isArray(parsed)) {
      scenes = parsed as YoutubeEditableScene[];
    }
  } catch {
    scenes = [];
  }

  return {
    taskId: row.task_id,
    aspectRatio: row.aspect_ratio === "9:16" ? "9:16" : "16:9",
    voice: normalizeYoutubeVoiceId(row.voice),
    audioMix,
    subtitleStyle,
    seo,
    scenes,
    modelUsed: row.model_used ?? null,
    updatedAt: row.updated_at,
  };
}

export function upsertYoutubeDraft(params: {
  taskId: string;
  aspectRatio: YoutubeAspectRatio;
  voice: YoutubeVoiceId;
  audioMix: YoutubeAudioMixConfig;
  subtitleStyle: YoutubeSubtitleStyleConfig;
  seo: YoutubeSeoPack;
  scenes: YoutubeEditableScene[];
  modelUsed?: string | null;
}): YoutubeDraftRecord {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO youtube_drafts (
      task_id, aspect_ratio, voice, audio_mix_json, subtitle_style_json,
      seo_json, scenes_json, model_used, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(task_id) DO UPDATE SET
      aspect_ratio = excluded.aspect_ratio,
      voice = excluded.voice,
      audio_mix_json = excluded.audio_mix_json,
      subtitle_style_json = excluded.subtitle_style_json,
      seo_json = excluded.seo_json,
      scenes_json = excluded.scenes_json,
      model_used = COALESCE(excluded.model_used, youtube_drafts.model_used),
      updated_at = excluded.updated_at`
  ).run(
    params.taskId,
    params.aspectRatio,
    params.voice,
    JSON.stringify(params.audioMix),
    JSON.stringify(params.subtitleStyle),
    JSON.stringify(params.seo),
    JSON.stringify(params.scenes),
    params.modelUsed ?? null,
    now
  );

  return getYoutubeDraft(params.taskId)!;
}

interface RawYoutubeRenderJobRow {
  id: string;
  task_id: string;
  status: string;
  progress: number;
  stage: string;
  video_id: number | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

function mapRenderJobRow(row: RawYoutubeRenderJobRow): YoutubeRenderJobRecord {
  const status: YoutubeRenderJobStatus =
    row.status === "running" ||
    row.status === "done" ||
    row.status === "error"
      ? row.status
      : "queued";
  return {
    id: row.id,
    taskId: row.task_id,
    status,
    progress: Math.max(0, Math.min(100, row.progress ?? 0)),
    stage: row.stage || "",
    videoId: row.video_id ?? null,
    errorMessage: row.error_message ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createYoutubeRenderJob(
  taskId: string,
  stage = "렌더링 대기 중..."
): YoutubeRenderJobRecord {
  const db = getDb();
  const id = `job_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO youtube_render_jobs (
      id, task_id, status, progress, stage, video_id, error_message, created_at, updated_at
    ) VALUES (?, ?, 'queued', 0, ?, NULL, NULL, ?, ?)`
  ).run(id, taskId, stage, now, now);
  return getYoutubeRenderJob(id, taskId)!;
}

export function updateYoutubeRenderJob(
  jobId: string,
  updates: {
    status?: YoutubeRenderJobStatus;
    progress?: number;
    stage?: string;
    videoId?: number | null;
    errorMessage?: string | null;
  }
): void {
  const db = getDb();
  const existing = db
    .prepare("SELECT * FROM youtube_render_jobs WHERE id = ?")
    .get(jobId) as RawYoutubeRenderJobRow | undefined;
  if (!existing) return;

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE youtube_render_jobs
     SET status = ?, progress = ?, stage = ?, video_id = ?, error_message = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    updates.status ?? existing.status,
    updates.progress !== undefined
      ? Math.max(0, Math.min(100, Math.round(updates.progress)))
      : existing.progress,
    updates.stage ?? existing.stage,
    updates.videoId !== undefined ? updates.videoId : existing.video_id,
    updates.errorMessage !== undefined
      ? updates.errorMessage
      : existing.error_message,
    now,
    jobId
  );
}

export function getYoutubeRenderJob(
  jobId: string,
  taskId: string
): YoutubeRenderJobRecord | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM youtube_render_jobs WHERE id = ? AND task_id = ?")
    .get(jobId, taskId) as RawYoutubeRenderJobRow | undefined;
  return row ? mapRenderJobRow(row) : null;
}

export function getLatestYoutubeRenderJob(
  taskId: string
): YoutubeRenderJobRecord | null {
  const db = getDb();
  const row = db
    .prepare(
      "SELECT * FROM youtube_render_jobs WHERE task_id = ? ORDER BY created_at DESC LIMIT 1"
    )
    .get(taskId) as RawYoutubeRenderJobRow | undefined;
  return row ? mapRenderJobRow(row) : null;
}

export function markYoutubeVideoUploaded(params: {
  videoId: number;
  taskId: string;
  youtubeVideoId: string;
  youtubeUrl: string;
  youtubePrivacy: string;
}): YoutubeVideoRecord | null {
  const db = getDb();
  db.prepare(
    `UPDATE youtube_videos
     SET youtube_video_id = ?, youtube_url = ?, youtube_privacy = ?
     WHERE id = ? AND task_id = ?`
  ).run(
    params.youtubeVideoId,
    params.youtubeUrl,
    params.youtubePrivacy,
    params.videoId,
    params.taskId
  );
  const row = db
    .prepare("SELECT * FROM youtube_videos WHERE id = ? AND task_id = ?")
    .get(params.videoId, params.taskId) as RawYoutubeVideoRow | undefined;
  return row ? mapYoutubeVideoRow(row) : null;
}

// === Shared BGM Library ===

interface RawSharedBgmRow {
  id: number;
  title: string;
  mood: string;
  file_name: string;
  duration_sec: number;
  size_bytes: number;
  is_builtin: number;
  created_at: string;
}

function mapSharedBgmRow(row: RawSharedBgmRow): YoutubeSharedBgmRecord {
  return {
    id: row.id,
    title: row.title,
    mood: row.mood,
    fileName: row.file_name,
    durationSec: row.duration_sec ?? 30,
    sizeBytes: row.size_bytes ?? 0,
    isBuiltin: row.is_builtin === 1,
    createdAt: row.created_at,
  };
}

export function listYoutubeSharedBgms(): YoutubeSharedBgmRecord[] {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT * FROM youtube_shared_bgm ORDER BY is_builtin ASC, id DESC"
    )
    .all() as unknown as RawSharedBgmRow[];
  return rows.map(mapSharedBgmRow);
}

export function getYoutubeSharedBgm(
  id: number
): YoutubeSharedBgmRecord | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM youtube_shared_bgm WHERE id = ?")
    .get(id) as RawSharedBgmRow | undefined;
  return row ? mapSharedBgmRow(row) : null;
}

export function upsertYoutubeSharedBgm(params: {
  title: string;
  mood: string;
  fileName: string;
  durationSec: number;
  sizeBytes: number;
  isBuiltin?: boolean;
}): YoutubeSharedBgmRecord {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO youtube_shared_bgm (title, mood, file_name, duration_sec, size_bytes, is_builtin, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(file_name) DO UPDATE SET
       title = excluded.title,
       mood = excluded.mood,
       duration_sec = excluded.duration_sec,
       size_bytes = excluded.size_bytes`
  ).run(
    params.title,
    params.mood,
    params.fileName,
    params.durationSec,
    params.sizeBytes,
    params.isBuiltin ? 1 : 0,
    now
  );
  const row = db
    .prepare("SELECT * FROM youtube_shared_bgm WHERE file_name = ?")
    .get(params.fileName) as unknown as RawSharedBgmRow;
  return mapSharedBgmRow(row);
}

export function deleteYoutubeSharedBgm(id: number): boolean {
  const db = getDb();
  const res = db
    .prepare("DELETE FROM youtube_shared_bgm WHERE id = ?")
    .run(id);
  return Number(res.changes) > 0;
}

// === YouTube Channel OAuth 2.0 (CEO-only server-side token store) ===

interface RawYoutubeOAuthRow {
  id: number;
  channel_id: string;
  channel_title: string;
  channel_handle: string | null;
  refresh_token: string;
  access_token: string | null;
  expiry_ms: number;
  updated_at: string;
}

export function getYoutubeOAuthToken(): YoutubeOAuthRecord | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM youtube_oauth_tokens WHERE id = 1")
    .get() as RawYoutubeOAuthRow | undefined;
  if (!row) return null;
  return {
    channelId: row.channel_id,
    channelTitle: row.channel_title,
    channelHandle: row.channel_handle ?? null,
    refreshToken: row.refresh_token,
    accessToken: row.access_token ?? null,
    expiryMs: row.expiry_ms ?? 0,
    updatedAt: row.updated_at,
  };
}

export function saveYoutubeOAuthToken(params: {
  channelId: string;
  channelTitle: string;
  channelHandle?: string | null;
  refreshToken: string;
  accessToken?: string | null;
  expiryMs?: number;
}): YoutubeOAuthRecord {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO youtube_oauth_tokens (
      id, channel_id, channel_title, channel_handle, refresh_token, access_token, expiry_ms, updated_at
    ) VALUES (1, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      channel_id = excluded.channel_id,
      channel_title = excluded.channel_title,
      channel_handle = excluded.channel_handle,
      refresh_token = COALESCE(NULLIF(excluded.refresh_token, ''), youtube_oauth_tokens.refresh_token),
      access_token = excluded.access_token,
      expiry_ms = excluded.expiry_ms,
      updated_at = excluded.updated_at`
  ).run(
    params.channelId,
    params.channelTitle,
    params.channelHandle ?? null,
    params.refreshToken,
    params.accessToken ?? null,
    params.expiryMs ?? 0,
    now
  );
  return getYoutubeOAuthToken()!;
}

export function clearYoutubeOAuthToken(): void {
  const db = getDb();
  db.prepare("DELETE FROM youtube_oauth_tokens WHERE id = 1").run();
}
