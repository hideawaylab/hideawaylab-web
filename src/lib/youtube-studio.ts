import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { GoogleGenAI } from "@google/genai";
import {
  addAgentLog,
  createYoutubeRenderJob,
  createYoutubeVideoRecord,
  DEFAULT_YOUTUBE_AUDIO_MIX,
  DEFAULT_YOUTUBE_SUBTITLE_STYLE,
  getTaskWithLogs,
  getYoutubeClip,
  getYoutubeDraft,
  getYoutubeSharedBgm,
  listYoutubeClips,
  listYoutubeSharedBgms,
  updateYoutubeRenderJob,
  upsertYoutubeDraft,
  upsertYoutubeSharedBgm,
  type YoutubeAspectRatio,
  type YoutubeAudioMixConfig,
  type YoutubeClipKind,
  type YoutubeClipRecord,
  type YoutubeDraftRecord,
  type YoutubeEditableScene,
  type YoutubeRenderJobRecord,
  type YoutubeScenePlan,
  type YoutubeSeoPack,
  type YoutubeSharedBgmRecord,
  type YoutubeSubtitleStyleConfig,
  type YoutubeVideoRecord,
  type YoutubeVoiceId,
} from "./db";
import {
  callExternalProvider,
  isPaidModelId,
  isProviderConfigured,
  resolveExternalModelSpec,
  supportsGeminiThinkingLevel,
  synthesizeOpenAiSpeech,
  type ExternalProviderImage,
} from "./ai-providers";

const execFileAsync = promisify(execFile);

export interface YoutubeRenderEnvironment {
  ffmpegAvailable: boolean;
  ffprobeAvailable: boolean;
  edgeTtsAvailable: boolean;
  detectedFontName: string;
  installHint: string;
}

export interface UploadedYoutubeMedia {
  index: number;
  originalName: string;
  kind: "image" | "video";
  mimeType: string;
  filePath: string;
  base64Preview?: string;
}

export type YoutubeVoiceChoice = YoutubeVoiceId;

const YOUTUBE_DATA_ROOT = path.join(process.cwd(), "data", "youtube");

export function getYoutubeSharedBgmDir(): string {
  return path.join(YOUTUBE_DATA_ROOT, "bgm-library");
}

export function getYoutubeSharedBgmFilePath(fileName: string): string {
  return path.join(getYoutubeSharedBgmDir(), path.basename(fileName));
}

export function getYoutubeVoicesDir(taskId: string): string {
  return path.join(getYoutubeProjectDir(taskId), "voices");
}

export function getYoutubeVoiceFilePath(
  taskId: string,
  fileName: string
): string {
  return path.join(getYoutubeVoicesDir(taskId), path.basename(fileName));
}

/**
 * Ensures 3 gentle, 100% copyright-free built-in ambient mood BGM loops exist
 * in the Shared BGM Library so the CEO can test BGM immediately without hunting files.
 */
export async function ensureBuiltinSharedBgms(): Promise<
  YoutubeSharedBgmRecord[]
> {
  const existing = listYoutubeSharedBgms();
  const dir = getYoutubeSharedBgmDir();
  fs.mkdirSync(dir, { recursive: true });

  const builtins: Array<{
    fileName: string;
    title: string;
    mood: string;
    expr: string;
  }> = [
    {
      fileName: "builtin_morning_warm.mp3",
      title: "☀️ 따뜻한 아침 앰비언트 (내장 무료 · 저작권 0%)",
      mood: "밝음·힐링",
      // Soft Cmaj7 warm harmonic pad (C4 + E4 + G4 + B4 gentle slow tremolo)
      expr: "0.14*sin(2*PI*261.63*t)+0.11*sin(2*PI*329.63*t)+0.10*sin(2*PI*392.00*t)+0.07*sin(2*PI*493.88*t)*(0.7+0.3*sin(2*PI*0.25*t))",
    },
    {
      fileName: "builtin_sunset_chill.mp3",
      title: "🌅 노을 감성 로파이 패드 (내장 무료 · 저작권 0%)",
      mood: "감성·차분",
      // Soft Fmaj7 dreamy sunset pad
      expr: "0.14*sin(2*PI*174.61*t)+0.11*sin(2*PI*220.00*t)+0.10*sin(2*PI*261.63*t)+0.07*sin(2*PI*329.63*t)*(0.75+0.25*sin(2*PI*0.2*t))",
    },
    {
      fileName: "builtin_breeze_minimal.mp3",
      title: "🌊 산뜻한 바다 브리즈 (내장 무료 · 저작권 0%)",
      mood: "여행·산뜻",
      // Soft Gmaj9 airy pad
      expr: "0.13*sin(2*PI*196.00*t)+0.11*sin(2*PI*246.94*t)+0.09*sin(2*PI*293.66*t)+0.07*sin(2*PI*369.99*t)*(0.7+0.3*sin(2*PI*0.33*t))",
    },
  ];

  const hasFfmpeg = await checkBinaryExists("ffmpeg", ["-version"]);
  if (hasFfmpeg) {
    for (const item of builtins) {
      const targetPath = getYoutubeSharedBgmFilePath(item.fileName);
      if (!fs.existsSync(targetPath)) {
        try {
          await execFileAsync(
            "ffmpeg",
            [
              "-y",
              "-f",
              "lavfi",
              "-i",
              `aevalsrc=${item.expr}:s=44100:d=20`,
              "-af",
              "lowpass=f=1200,afade=t=in:st=0:d=1.5,afade=t=out:st=18.5:d=1.5",
              "-ac",
              "2",
              "-b:a",
              "128k",
              targetPath,
            ],
            { timeout: 20_000 }
          );
        } catch {
          // Ignore synthesis failure
        }
      }
      if (fs.existsSync(targetPath)) {
        const stat = fs.statSync(targetPath);
        upsertYoutubeSharedBgm({
          title: item.title,
          mood: item.mood,
          fileName: item.fileName,
          durationSec: 20,
          sizeBytes: stat.size,
          isBuiltin: true,
        });
      }
    }
    return listYoutubeSharedBgms();
  }

  return existing;
}

export function getYoutubeProjectDir(taskId: string): string {
  const safeId = taskId.replace(/[^a-zA-Z0-9_-]/g, "");
  return path.join(YOUTUBE_DATA_ROOT, safeId);
}

export function getYoutubeVideoFilePath(
  taskId: string,
  fileName: string
): string {
  const safeFile = path.basename(fileName);
  return path.join(getYoutubeProjectDir(taskId), safeFile);
}

export function getYoutubeClipsDir(taskId: string): string {
  return path.join(getYoutubeProjectDir(taskId), "clips");
}

export function getYoutubeClipFilePath(
  taskId: string,
  fileName: string
): string {
  const safeFile = path.basename(fileName);
  return path.join(getYoutubeClipsDir(taskId), safeFile);
}

export function getYoutubeClipsDiskUsageBytes(taskId: string): number {
  const dir = getYoutubeClipsDir(taskId);
  if (!fs.existsSync(dir)) return 0;
  let total = 0;
  try {
    for (const entry of fs.readdirSync(dir)) {
      const full = path.join(dir, entry);
      const stat = fs.statSync(full);
      if (stat.isFile()) {
        total += stat.size;
      }
    }
  } catch {
    return total;
  }
  return total;
}

export function deleteYoutubeClipFilesFromDisk(
  taskId: string,
  fileName: string,
  thumbFileName?: string | null
): void {
  try {
    const mainPath = getYoutubeClipFilePath(taskId, fileName);
    if (fs.existsSync(mainPath)) fs.unlinkSync(mainPath);
  } catch {
    // Ignore file cleanup errors
  }
  if (thumbFileName) {
    try {
      const thumbPath = getYoutubeClipFilePath(taskId, thumbFileName);
      if (fs.existsSync(thumbPath)) fs.unlinkSync(thumbPath);
    } catch {
      // Ignore thumb cleanup errors
    }
  }
}

export function clearYoutubeClipsDirFromDisk(taskId: string): void {
  try {
    const dir = getYoutubeClipsDir(taskId);
    if (fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  } catch {
    // Ignore cleanup errors
  }
}

export async function probeMediaFileMetadata(
  filePath: string,
  mediaKind: YoutubeClipKind
): Promise<{
  durationSec: number;
  width: number;
  height: number;
  hasAudio: boolean;
}> {
  if (mediaKind === "image") {
    return { durationSec: 4, width: 0, height: 0, hasAudio: false };
  }
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration:stream=codec_type,width,height",
        "-of",
        "json",
        filePath,
      ],
      { timeout: 12_000 }
    );
    const parsed = JSON.parse(stdout) as {
      format?: { duration?: string };
      streams?: Array<{
        codec_type?: string;
        width?: number;
        height?: number;
      }>;
    };
    const durationRaw = Number.parseFloat(parsed.format?.duration ?? "0");
    const durationSec =
      Number.isFinite(durationRaw) && durationRaw > 0
        ? Math.round(durationRaw * 10) / 10
        : mediaKind === "video"
          ? 6
          : 30;
    const videoStream = parsed.streams?.find((s) => s.codec_type === "video");
    const hasAudio = Boolean(
      parsed.streams?.some((s) => s.codec_type === "audio")
    );
    return {
      durationSec,
      width: videoStream?.width ?? 0,
      height: videoStream?.height ?? 0,
      hasAudio,
    };
  } catch {
    return {
      durationSec: mediaKind === "video" ? 6 : 30,
      width: 0,
      height: 0,
      hasAudio: mediaKind === "audio",
    };
  }
}

export async function extractClipThumbnail(params: {
  filePath: string;
  mediaKind: YoutubeClipKind;
  durationSec: number;
  outputThumbPath: string;
}): Promise<boolean> {
  if (params.mediaKind === "audio") return false;
  try {
    const args: string[] = ["-y"];
    if (params.mediaKind === "video") {
      const seekSec = Math.min(Math.max(params.durationSec * 0.25, 0.3), 3);
      args.push("-ss", seekSec.toFixed(2));
    }
    args.push(
      "-i",
      params.filePath,
      "-frames:v",
      "1",
      "-vf",
      "scale=360:-2",
      "-q:v",
      "4",
      params.outputThumbPath
    );
    await execFileAsync("ffmpeg", args, { timeout: 15_000 });
    return fs.existsSync(params.outputThumbPath);
  } catch {
    return false;
  }
}

async function checkBinaryExists(
  cmd: string,
  args: string[]
): Promise<boolean> {
  try {
    await execFileAsync(cmd, args, { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

function detectKoreanFontName(): string {
  const candidates: Array<{ file: string; fontName: string }> = [
    {
      file: "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
      fontName: "Noto Sans CJK KR",
    },
    {
      file: "/usr/share/fonts/truetype/noto/NotoSansCJK-Bold.ttc",
      fontName: "Noto Sans CJK KR",
    },
    {
      file: "/usr/share/fonts/truetype/nanum/NanumGothicBold.ttf",
      fontName: "NanumGothic",
    },
    {
      file: "/usr/share/fonts/truetype/nanum/NanumBarunGothicBold.ttf",
      fontName: "NanumBarunGothic",
    },
    {
      file: "C:\\Windows\\Fonts\\malgunbd.ttf",
      fontName: "Malgun Gothic",
    },
  ];
  for (const c of candidates) {
    if (fs.existsSync(c.file)) {
      return c.fontName;
    }
  }
  return "Noto Sans CJK KR";
}

export async function checkYoutubeRenderEnv(): Promise<YoutubeRenderEnvironment> {
  const [ffmpegAvailable, ffprobeAvailable, edgeTtsAvailable] =
    await Promise.all([
      checkBinaryExists("ffmpeg", ["-version"]),
      checkBinaryExists("ffprobe", ["-version"]),
      checkBinaryExists("edge-tts", ["--version"]),
    ]);

  return {
    ffmpegAvailable,
    ffprobeAvailable,
    edgeTtsAvailable,
    detectedFontName: detectKoreanFontName(),
    installHint:
      "sudo apt update && sudo apt install -y ffmpeg fonts-noto-cjk && pip3 install --break-system-packages edge-tts",
  };
}

function formatSrtTime(totalSec: number): string {
  const msTotal = Math.max(0, Math.round(totalSec * 1000));
  const hours = Math.floor(msTotal / 3_600_000);
  const mins = Math.floor((msTotal % 3_600_000) / 60_000);
  const secs = Math.floor((msTotal % 60_000) / 1000);
  const ms = msTotal % 1000;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")},${String(ms).padStart(3, "0")}`;
}

function formatAssTime(totalSec: number): string {
  const csTotal = Math.max(0, Math.round(totalSec * 100));
  const hours = Math.floor(csTotal / 360_000);
  const mins = Math.floor((csTotal % 360_000) / 6_000);
  const secs = Math.floor((csTotal % 6_000) / 100);
  const cs = csTotal % 100;
  return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function wrapSubtitleLines(text: string, maxCharsPerLine: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxCharsPerLine) return clean;
  const words = clean.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = w;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 2).join("\n");
}

export function generateSrtContent(scenes: YoutubeScenePlan[]): string {
  return scenes
    .map((scene, idx) => {
      const text = wrapSubtitleLines(scene.subtitle || scene.narration, 22);
      return [
        String(idx + 1),
        `${formatSrtTime(scene.startSec)} --> ${formatSrtTime(scene.endSec)}`,
        text,
        "",
      ].join("\n");
    })
    .join("\n");
}

/**
 * Converts a CSS `#RRGGBB` hex string to ASS `&HAA BB GG RR` color format.
 */
export function hexToAssColor(hex: string, alphaHex = "00"): string {
  const clean = (hex || "#FFFFFF").replace(/[^0-9a-fA-F]/g, "");
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean.length === 6
        ? clean
        : "FFFFFF";
  const rr = full.slice(0, 2).toUpperCase();
  const gg = full.slice(2, 4).toUpperCase();
  const bb = full.slice(4, 6).toUpperCase();
  return `&H${alphaHex.toUpperCase()}${bb}${gg}${rr}`;
}

/**
 * Splits a scene's subtitle into rhythmic 2~3 second short-form beats so viewers
 * experience snappy YouTube Shorts pacing instead of a single static block.
 */
export function splitSubtitleRhythmically(
  text: string,
  startSec: number,
  endSec: number,
  maxBeatChars = 15
): Array<{ text: string; startSec: number; endSec: number }> {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const totalDur = Math.max(0.5, endSec - startSec);
  if (totalDur < 3.4 || clean.length <= maxBeatChars) {
    return [{ text: clean, startSec, endSec }];
  }

  // First try splitting by explicit clause breaks or punctuation
  const rawParts = clean
    .split(/(?<=[.!?·,/~])\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const beats: string[] = [];
  if (rawParts.length >= 2) {
    for (const part of rawParts) {
      if (beats.length > 0 && beats[beats.length - 1].length + part.length + 1 <= maxBeatChars) {
        beats[beats.length - 1] = `${beats[beats.length - 1]} ${part}`;
      } else {
        beats.push(part);
      }
    }
  } else {
    // Split evenly by word boundaries into 2~3 punchy beats
    const words = clean.split(" ");
    let current = "";
    for (const w of words) {
      if (current && current.length + w.length + 1 > maxBeatChars) {
        beats.push(current);
        current = w;
      } else {
        current = current ? `${current} ${w}` : w;
      }
    }
    if (current) beats.push(current);
  }

  if (beats.length <= 1) {
    return [{ text: clean, startSec, endSec }];
  }

  const totalChars = beats.reduce((sum, b) => sum + Math.max(1, b.length), 0);
  const out: Array<{ text: string; startSec: number; endSec: number }> = [];
  let cursor = startSec;
  for (let i = 0; i < beats.length; i += 1) {
    const share = Math.max(1, beats[i].length) / totalChars;
    const nextEnd =
      i === beats.length - 1
        ? endSec
        : Math.round((cursor + totalDur * share) * 100) / 100;
    out.push({ text: beats[i], startSec: cursor, endSec: nextEnd });
    cursor = nextEnd;
  }
  return out;
}

export function generateAssSubtitleContent(
  scenes: YoutubeScenePlan[],
  aspectRatio: YoutubeAspectRatio,
  fontName: string,
  styleOverride?: Partial<YoutubeSubtitleStyleConfig>
): string {
  const style: YoutubeSubtitleStyleConfig = {
    ...DEFAULT_YOUTUBE_SUBTITLE_STYLE,
    ...(styleOverride ?? {}),
  };
  const resolvedFont =
    style.fontFamily && style.fontFamily !== "auto"
      ? style.fontFamily
      : fontName;
  const isShorts = aspectRatio === "9:16";
  const resX = isShorts ? 1080 : 1920;
  const resY = isShorts ? 1920 : 1080;

  const baseFont = isShorts ? 66 : 56;
  const sizeMul =
    style.fontSize === "sm" ? 0.82 : style.fontSize === "lg" ? 1.2 : 1.0;
  const fontSize = Math.round(
    baseFont * sizeMul * (style.preset === "cinema" ? 0.9 : 1)
  );

  const alignment =
    style.position === "top" ? 8 : style.position === "middle" ? 5 : 2;
  const marginV =
    style.position === "top"
      ? isShorts
        ? 260
        : 70
      : style.position === "middle"
        ? 40
        : isShorts
          ? 290
          : 90;
  const maxChars = isShorts
    ? style.fontSize === "lg"
      ? 13
      : 16
    : style.fontSize === "lg"
      ? 22
      : 28;

  const useBox = style.bgBox || style.preset === "box";
  const borderStyle = useBox ? 3 : 1;
  const outlineWidth = useBox
    ? 10
    : style.preset === "shorts-bold"
      ? 6
      : style.preset === "cinema"
        ? 2
        : 4;
  const shadowDepth = useBox
    ? 0
    : style.preset === "shorts-bold"
      ? 3
      : style.preset === "cinema"
        ? 1
        : 2;

  const primaryHex =
    style.preset === "shorts-bold" && style.textColor === "#FFFFFF"
      ? "#FFE066"
      : style.textColor || "#FFFFFF";
  const primaryAss = hexToAssColor(primaryHex, "00");
  const outlineAss = useBox
    ? "&H88000000"
    : hexToAssColor(style.outlineColor || "#101010", "00");
  const backAss = useBox ? "&H88000000" : "&H96000000";
  const boldFlag = style.preset === "cinema" ? 0 : -1;

  const headerFontSize = isShorts ? 54 : 44;
  const headerMarginV = isShorts ? 140 : 48;

  const header = [
    "[Script Info]",
    "ScriptType: v4.00+",
    `PlayResX: ${resX}`,
    `PlayResY: ${resY}`,
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Default,${resolvedFont},${fontSize},${primaryAss},&H0000FFFF,${outlineAss},${backAss},${boldFlag},0,0,0,100,100,0,0,${borderStyle},${outlineWidth},${shadowDepth},${alignment},60,60,${marginV},1`,
    `Style: HeaderBar,${resolvedFont},${headerFontSize},&H0066E0FF,&H00FFFFFF,&HAA000000,&HAA000000,-1,0,0,0,100,100,0,0,3,12,0,8,50,50,${headerMarginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const events: string[] = [];

  // Optional pinned Shorts Top Title Header Bar across entire video
  if (
    style.headerEnabled &&
    style.headerText &&
    style.headerText.trim().length > 0 &&
    scenes.length > 0
  ) {
    const totalEnd = scenes[scenes.length - 1].endSec;
    const cleanHeader = style.headerText
      .trim()
      .replace(/\\/g, "")
      .replace(/[{}]/g, "");
    events.push(
      `Dialogue: 1,0:00:00.00,${formatAssTime(totalEnd)},HeaderBar,,0,0,0,,${cleanHeader}`
    );
  }

  for (const scene of scenes) {
    if (!(scene.subtitle || "").trim()) continue;
    const beats =
      style.rhythmicSplit !== false
        ? splitSubtitleRhythmically(
            scene.subtitle,
            scene.startSec,
            scene.endSec,
            isShorts ? 14 : 22
          )
        : [{ text: scene.subtitle, startSec: scene.startSec, endSec: scene.endSec }];

    for (const beat of beats) {
      const wrapped = wrapSubtitleLines(beat.text, maxChars)
        .replace(/\\/g, "")
        .replace(/[{}]/g, "")
        .replace(/\n/g, "\\N");
      events.push(
        `Dialogue: 0,${formatAssTime(beat.startSec)},${formatAssTime(beat.endSec)},Default,,0,0,0,,${wrapped}`
      );
    }
  }

  return [...header, ...events, ""].join("\n");
}

interface AiYoutubePlanJson {
  videoTitle?: string;
  description?: string;
  tags?: string[];
  thumbnailCopy?: string;
  scenes?: Array<{
    mediaIndex?: number;
    durationSec?: number;
    narration?: string;
    subtitle?: string;
    motion?: string;
  }>;
}

function parseJsonLoose<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(raw.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function planYoutubeScenesWithAi(params: {
  taskTitle: string;
  taskDirective: string;
  taskReport: string | null;
  prompt: string;
  aspectRatio: YoutubeAspectRatio;
  mediaList: UploadedYoutubeMedia[];
  isGuest: boolean;
}): Promise<{
  seo: YoutubeSeoPack;
  scenes: YoutubeScenePlan[];
  modelUsed: string;
}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY가 서버(.env.local)에 설정되지 않았습니다.");
  }

  const ai = new GoogleGenAI({ apiKey });
  const candidates = params.isGuest
    ? ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]
    : ["gemini-4-hydrogen", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"];

  const mediaSummary = params.mediaList
    .map(
      (m) =>
        `- mediaIndex ${m.index}: ${m.originalName} (${m.kind === "image" ? "사진" : "영상"})`
    )
    .join("\n");

  const promptText = [
    `[유튜브 영상 포맷] ${params.aspectRatio === "9:16" ? "9:16 유튜브 쇼츠 (세로형, 빠르고 강렬한 훅)" : "16:9 유튜브 롱폼 (가로형, 깔끔한 정보·스토리텔링)"}`,
    `[프로젝트 제목] ${params.taskTitle}`,
    `[원본 기획 지시]\n${params.taskDirective}`,
    params.taskReport
      ? `\n[기존 기획서 요약]\n${params.taskReport.slice(0, 2500)}`
      : "",
    `\n[업로드된 미디어 목록 (총 ${params.mediaList.length}개 — 모든 미디어를 순서대로 활용해 씬을 구성하세요)]\n${mediaSummary}`,
    `\n[대표자 추가 연출 지시]\n${params.prompt || "유튜브에 바로 올릴 수 있게 첫 3초 후킹과 자연스러운 흐름, 강렬한 한글 자막으로 구성해 줘"}`,
  ]
    .filter(Boolean)
    .join("\n");

  const inputBlocks: Array<
    | { type: "text"; text: string }
    | { type: "image"; data: string; mime_type: string }
  > = [{ type: "text", text: promptText }];

  // Attach up to 4 uploaded images directly so Gemini sees the actual visuals!
  let attachedImages = 0;
  for (const m of params.mediaList) {
    if (m.kind === "image" && m.base64Preview && attachedImages < 4) {
      inputBlocks.push({
        type: "image",
        data: m.base64Preview,
        mime_type: m.mimeType,
      });
      attachedImages += 1;
    }
  }

  const sysInstruction = [
    "당신은 구독자 100만 유튜브 채널의 수석 PD · 쇼츠 편집 감독 AI입니다.",
    "업로드된 사진/영상 목록(및 첨부 이미지)을 바탕으로 바로 유튜브에 업로드할 수 있는 수준의 씬별 나레이션 대본, 화면 자막, 유튜브 SEO 패키지를 JSON으로 설계하세요.",
    "규칙:",
    "1. 첫 번째 씬(mediaIndex: 0)의 자막과 나레이션은 3초 안에 시청자를 붙잡는 강력한 훅(Hook)으로 작성하세요.",
    "2. 업로드된 모든 미디어(0번부터 마지막까지)를 빠짐없이 scenes 배열에 포함하세요.",
    "3. 각 씬의 durationSec은 3~7초 사이(쇼츠는 3~5초 권장), subtitle은 화면에 1~2줄로 깔끔하게 들어가도록 24자 이내 핵심 카피로 작성하세요.",
    "4. narration은 자연스럽게 읽히는 한국어 구어체 1~2문장으로 작성하세요.",
  ].join("\n");

  let outputText = "";
  let usedModel = candidates[0];
  let lastErr: unknown;

  for (const model of candidates) {
    try {
      const interaction = await ai.interactions.create({
        model,
        store: false,
        system_instruction: sysInstruction,
        input: inputBlocks,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              videoTitle: { type: "string" },
              description: { type: "string" },
              tags: { type: "array", items: { type: "string" } },
              thumbnailCopy: { type: "string" },
              scenes: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    mediaIndex: { type: "number" },
                    durationSec: { type: "number" },
                    narration: { type: "string" },
                    subtitle: { type: "string" },
                    motion: {
                      type: "string",
                      enum: [
                        "zoom-in",
                        "zoom-out",
                        "pan-left",
                        "pan-right",
                        "static",
                      ],
                    },
                  },
                  required: ["mediaIndex", "durationSec", "narration", "subtitle"],
                },
              },
            },
            required: ["videoTitle", "description", "tags", "thumbnailCopy", "scenes"],
          },
        },
        generation_config: {
          max_output_tokens: 3000,
          ...(supportsGeminiThinkingLevel(model)
            ? { thinking_level: "high" }
            : {}),
        },
      });
      outputText = interaction.output_text?.trim() ?? "";
      usedModel = supportsGeminiThinkingLevel(model) ? `${model} (high)` : model;
      break;
    } catch (err) {
      lastErr = err;
      continue;
    }
  }

  if (!outputText && lastErr) {
    throw lastErr;
  }

  const parsed = parseJsonLoose<AiYoutubePlanJson>(outputText);
  const rawScenes = Array.isArray(parsed?.scenes) ? parsed.scenes : [];

  const scenes: YoutubeScenePlan[] = [];
  let cursorSec = 0;

  // Ensure every uploaded media gets a clean scene even if the model missed one
  const sourceScenes =
    rawScenes.length > 0
      ? rawScenes
      : params.mediaList.map((m) => ({
          mediaIndex: m.index,
          durationSec: 4,
          narration: `${params.taskTitle} 핵심 장면 ${m.index + 1}`,
          subtitle: `${params.taskTitle} #${m.index + 1}`,
          motion: "zoom-in",
        }));

  for (let i = 0; i < sourceScenes.length; i += 1) {
    const raw = sourceScenes[i];
    const mIdx =
      typeof raw.mediaIndex === "number" &&
      raw.mediaIndex >= 0 &&
      raw.mediaIndex < params.mediaList.length
        ? Math.floor(raw.mediaIndex)
        : i % params.mediaList.length;
    const media = params.mediaList[mIdx];
    const dur =
      typeof raw.durationSec === "number" && Number.isFinite(raw.durationSec)
        ? Math.max(2.5, Math.min(12, Math.round(raw.durationSec * 10) / 10))
        : 4;
    const motion =
      raw.motion === "zoom-out" ||
      raw.motion === "pan-left" ||
      raw.motion === "pan-right" ||
      raw.motion === "static"
        ? raw.motion
        : "zoom-in";

    const startSec = Math.round(cursorSec * 100) / 100;
    const endSec = Math.round((cursorSec + dur) * 100) / 100;
    cursorSec = endSec;

    scenes.push({
      sceneIndex: i + 1,
      mediaIndex: media.index,
      mediaName: media.originalName,
      mediaKind: media.kind,
      durationSec: dur,
      startSec,
      endSec,
      narration:
        typeof raw.narration === "string" && raw.narration.trim()
          ? raw.narration.trim()
          : `${params.taskTitle} 장면 ${i + 1}`,
      subtitle:
        typeof raw.subtitle === "string" && raw.subtitle.trim()
          ? raw.subtitle.trim()
          : `${params.taskTitle} #${i + 1}`,
      motion,
    });
  }

  const seo: YoutubeSeoPack = {
    videoTitle: parsed?.videoTitle?.trim() || params.taskTitle,
    description:
      parsed?.description?.trim() ||
      `${params.taskTitle}\n\n#유튜브 #쇼츠 #하이드어웨이랩`,
    tags: Array.isArray(parsed?.tags)
      ? parsed.tags
          .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
          .map((t) => t.trim().replace(/^#/, ""))
          .slice(0, 15)
      : ["유튜브", "쇼츠", "AI제작"],
    thumbnailCopy:
      parsed?.thumbnailCopy?.trim() || params.taskTitle.slice(0, 24),
  };

  return { seo, scenes, modelUsed: usedModel };
}

async function probeAudioDurationSec(filePath: string): Promise<number | null> {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        filePath,
      ],
      { timeout: 8000 }
    );
    const val = Number.parseFloat(stdout.trim());
    return Number.isFinite(val) && val > 0 ? val : null;
  } catch {
    return null;
  }
}

async function probeHasAudioStream(filePath: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "error",
        "-select_streams",
        "a",
        "-show_entries",
        "stream=codec_type",
        "-of",
        "csv=p=0",
        filePath,
      ],
      { timeout: 8000 }
    );
    return stdout.trim().length > 0;
  } catch {
    return false;
  }
}

/**
 * End-to-end YouTube Video Production Pipeline:
 * 1) Multimodal AI plans hook, scene narration, subtitles & YouTube SEO pack
 * 2) Optional free Korean AI TTS (`edge-tts`) synthesizes voiceover per scene
 * 3) Server `ffmpeg` composites images/videos (blurred backdrop fill, 1080p 30fps H.264),
 *    burns in styled Korean ASS subtitles, muxes audio, and outputs a YouTube-ready MP4 + SRT.
 */
export async function produceYoutubeVideo(params: {
  taskId: string;
  aspectRatio: YoutubeAspectRatio;
  prompt: string;
  voice: YoutubeVoiceChoice;
  mediaList: UploadedYoutubeMedia[];
  isGuest: boolean;
}): Promise<{
  video: YoutubeVideoRecord;
  renderEnv: YoutubeRenderEnvironment;
}> {
  const task = getTaskWithLogs(params.taskId);
  if (!task) {
    throw new Error("해당 프로젝트를 찾을 수 없습니다.");
  }

  const renderEnv = await checkYoutubeRenderEnv();
  const projectDir = getYoutubeProjectDir(task.id);
  fs.mkdirSync(projectDir, { recursive: true });

  const { seo, scenes, modelUsed } = await planYoutubeScenesWithAi({
    taskTitle: task.title,
    taskDirective: task.directive,
    taskReport: task.finalReport,
    prompt: params.prompt,
    aspectRatio: params.aspectRatio,
    mediaList: params.mediaList,
    isGuest: params.isGuest,
  });

  if (!renderEnv.ffmpegAvailable) {
    const srtContent = generateSrtContent(scenes);
    const totalDuration = scenes.reduce((sum, s) => sum + s.durationSec, 0);
    const saved = createYoutubeVideoRecord({
      taskId: task.id,
      title: seo.videoTitle,
      aspectRatio: params.aspectRatio,
      status: "error",
      durationSec: Math.round(totalDuration * 10) / 10,
      fileName: "",
      srtContent,
      scenes,
      seo,
      hasAudio: false,
      modelUsed,
      errorMessage: `서버에 ffmpeg가 설치되어 있지 않아 대본·자막(SRT)·SEO 패키지만 먼저 생성되었습니다. 오라클 서버에서 아래 명령어 1줄을 실행하면 MP4 자동 렌더링이 즉시 활성화됩니다: ${renderEnv.installHint}`,
    });

    addAgentLog({
      taskId: task.id,
      agentRole: "개발 AI",
      stepTitle: `유튜브 대본·자막 패키지 생성 (MP4 렌더링은 ffmpeg 설치 필요)`,
      content: `**영상 제목**: ${seo.videoTitle}\n**씬 구성**: ${scenes.length}개 씬 (총 ${Math.round(totalDuration)}초)\n**안내**: 서버에 \`ffmpeg\`를 설치하면 업로드한 사진/영상으로 즉시 MP4 파일이 합성됩니다.`,
    });

    return { video: saved, renderEnv };
  }

  const workDir = path.join(projectDir, `job_${Date.now()}`);
  fs.mkdirSync(workDir, { recursive: true });

  const isShorts = params.aspectRatio === "9:16";
  const width = isShorts ? 1080 : 1920;
  const height = isShorts ? 1920 : 1080;

  let anyAudioGenerated = false;
  const segmentFiles: string[] = [];

  try {
    // Optional TTS synthesis per scene using free `edge-tts` if installed on the server
    const ttsVoice =
      params.voice === "male"
        ? "ko-KR-InJoonNeural"
        : params.voice === "female"
          ? "ko-KR-SunHiNeural"
          : null;

    const sceneAudioPaths: Array<string | null> = [];
    let runningTime = 0;

    for (let i = 0; i < scenes.length; i += 1) {
      const scene = scenes[i];
      let audioPath: string | null = null;

      if (renderEnv.edgeTtsAvailable && ttsVoice && scene.narration.trim()) {
        const outMp3 = path.join(workDir, `tts_${i}.mp3`);
        try {
          await execFileAsync(
            "edge-tts",
            [
              "--voice",
              ttsVoice,
              "--text",
              scene.narration,
              "--write-media",
              outMp3,
            ],
            { timeout: 20_000 }
          );
          const audioDur = await probeAudioDurationSec(outMp3);
          if (audioDur && audioDur > 0.3) {
            audioPath = outMp3;
            anyAudioGenerated = true;
            scene.durationSec = Math.max(
              scene.durationSec,
              Math.round((audioDur + 0.45) * 10) / 10
            );
          }
        } catch {
          audioPath = null;
        }
      }

      scene.startSec = Math.round(runningTime * 100) / 100;
      scene.endSec = Math.round((runningTime + scene.durationSec) * 100) / 100;
      runningTime = scene.endSec;
      sceneAudioPaths.push(audioPath);
    }

    // Render each scene clip normalized to exact WxH, 30fps, yuv420p, 44.1kHz stereo AAC
    const filterBackdropFill = `[0:v]split=2[bg][fg];[bg]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},boxblur=20:5[bg2];[fg]scale=${width}:${height}:force_original_aspect_ratio=decrease[fg2];[bg2][fg2]overlay=(W-w)/2:(H-h)/2,fps=30,format=yuv420p[vout]`;

    for (let i = 0; i < scenes.length; i += 1) {
      const scene = scenes[i];
      const media = params.mediaList[scene.mediaIndex] ?? params.mediaList[0];
      const ttsPath = sceneAudioPaths[i];
      const segFile = `seg_${String(i).padStart(2, "0")}.mp4`;
      const segAbsPath = path.join(workDir, segFile);
      const durStr = scene.durationSec.toFixed(2);

      const args: string[] = ["-y"];

      if (media.kind === "image") {
        args.push("-loop", "1", "-t", durStr, "-i", media.filePath);
      } else {
        args.push("-stream_loop", "-1", "-t", durStr, "-i", media.filePath);
      }

      let audioMapIndex = "1:a";
      if (ttsPath) {
        args.push("-i", ttsPath);
        audioMapIndex = "1:a";
      } else if (
        media.kind === "video" &&
        renderEnv.ffprobeAvailable &&
        (await probeHasAudioStream(media.filePath))
      ) {
        audioMapIndex = "0:a";
        anyAudioGenerated = true;
      } else {
        args.push(
          "-f",
          "lavfi",
          "-t",
          durStr,
          "-i",
          "anullsrc=channel_layout=stereo:sample_rate=44100"
        );
        audioMapIndex = "1:a";
      }

      args.push(
        "-filter_complex",
        filterBackdropFill,
        "-map",
        "[vout]",
        "-map",
        audioMapIndex,
        "-t",
        durStr,
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "23",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-ar",
        "44100",
        "-ac",
        "2",
        "-b:a",
        "128k",
        "-shortest",
        segAbsPath
      );

      await execFileAsync("ffmpeg", args, { cwd: workDir, timeout: 90_000 });
      segmentFiles.push(segFile);
    }

    // Write concat list + ASS & SRT captions
    const concatListPath = path.join(workDir, "concat.txt");
    fs.writeFileSync(
      concatListPath,
      segmentFiles.map((f) => `file '${f}'`).join("\n"),
      "utf8"
    );

    const srtContent = generateSrtContent(scenes);
    const assContent = generateAssSubtitleContent(
      scenes,
      params.aspectRatio,
      renderEnv.detectedFontName
    );
    fs.writeFileSync(path.join(workDir, "captions.ass"), assContent, "utf8");

    const rawMergedPath = path.join(workDir, "merged.mp4");
    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        "concat.txt",
        "-c",
        "copy",
        rawMergedPath,
      ],
      { cwd: workDir, timeout: 60_000 }
    );

    const finalFileName = `yt_${task.id.toLowerCase()}_${Date.now()}.mp4`;
    const finalMp4Path = path.join(projectDir, finalFileName);

    // Burn in styled Korean ASS subtitles (fallback to clean merged video if libass is missing)
    try {
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-i",
          rawMergedPath,
          "-vf",
          "ass=captions.ass",
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-crf",
          "22",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "copy",
          "-movflags",
          "+faststart",
          finalMp4Path,
        ],
        { cwd: workDir, timeout: 120_000 }
      );
    } catch {
      // Fallback: copy merged MP4 with faststart if libass filter is unavailable on host
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-i",
          rawMergedPath,
          "-c",
          "copy",
          "-movflags",
          "+faststart",
          finalMp4Path,
        ],
        { cwd: workDir, timeout: 60_000 }
      );
    }

    const totalDuration = Math.round(runningTime * 10) / 10;

    const saved = createYoutubeVideoRecord({
      taskId: task.id,
      title: seo.videoTitle,
      aspectRatio: params.aspectRatio,
      status: "ready",
      durationSec: totalDuration,
      fileName: finalFileName,
      srtContent,
      scenes,
      seo,
      hasAudio: anyAudioGenerated,
      modelUsed,
    });

    addAgentLog({
      taskId: task.id,
      agentRole: "개발 AI",
      stepTitle: `유튜브 MP4 영상 v${saved.version} 렌더링 완료 (${params.aspectRatio} · ${totalDuration}초)`,
      content: [
        `**영상 제목**: ${saved.title}`,
        `**포맷**: ${params.aspectRatio === "9:16" ? "9:16 쇼츠 (1080×1920)" : "16:9 롱폼 (1920×1080)"}`,
        `**길이**: ${totalDuration}초 (${scenes.length}개 씬)`,
        `**음성 나레이션**: ${anyAudioGenerated ? "포함됨" : "자막 전용 (edge-tts 설치 시 무료 AI 한국어 음성 자동 포함)"}`,
        `**기획 모델**: ${modelUsed}`,
      ].join("\n"),
    });

    return { video: saved, renderEnv };
  } finally {
    // Always clean up temporary intermediate files & uploaded raw clips
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }
}

// ============================================================================
// YouTube Studio Pro v2: Clip Bin + Editable Storyboard + BGM + Subtitle Style
// + Async Background Rendering with Real-Time Progress
// ============================================================================

async function callYoutubeAiJson(params: {
  systemInstruction: string;
  promptText: string;
  images: ExternalProviderImage[];
  schema: Record<string, unknown>;
  modelOverride?: string;
  isGuest: boolean;
}): Promise<{ outputText: string; modelUsed: string }> {
  const canUsePaid = !params.isGuest;
  const requested =
    params.isGuest
      ? "gemini-3.5-flash-lite"
      : params.modelOverride || "gemini-4-hydrogen";

  const extSpec =
    canUsePaid && isPaidModelId(requested)
      ? resolveExternalModelSpec(requested)
      : null;

  if (extSpec && isProviderConfigured(extSpec.provider)) {
    const schemaGuide = `\n\n[필수 출력 형식 — 순수 JSON 객체만 출력]\n${JSON.stringify(params.schema)}`;
    try {
      const ext = await callExternalProvider({
        provider: extSpec.provider,
        model: extSpec.model,
        systemInstruction: `${params.systemInstruction}${schemaGuide}`,
        prompt: params.promptText,
        images: params.images.length > 0 ? params.images : undefined,
        jsonMode: true,
        maxOutputTokens: 3600,
        timeoutMs: 90_000,
      });
      if (ext.outputText.trim().length > 0) {
        return { outputText: ext.outputText, modelUsed: ext.modelUsed };
      }
    } catch {
      // Fall through cleanly to Gemini if configured
    }
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("AI API 키가 서버(.env.local)에 설정되지 않았습니다.");
  }

  const ai = new GoogleGenAI({ apiKey });
  const candidates = params.isGuest
    ? ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite"]
    : [
        requested.startsWith("gemini-") ? requested : "gemini-4-hydrogen",
        "gemini-3.5-flash-lite",
        "gemini-3.1-flash-lite",
      ];

  const inputBlocks: Array<
    | { type: "text"; text: string }
    | { type: "image"; data: string; mime_type: string }
  > = [{ type: "text", text: params.promptText }];

  for (const img of params.images) {
    inputBlocks.push({
      type: "image",
      data: img.base64Data,
      mime_type: img.mimeType,
    });
  }

  let lastErr: unknown;
  for (const model of candidates) {
    try {
      const interaction = await ai.interactions.create({
        model,
        store: false,
        system_instruction: params.systemInstruction,
        input: inputBlocks,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: params.schema,
        },
        generation_config: {
          max_output_tokens: 3600,
          ...(supportsGeminiThinkingLevel(model)
            ? { thinking_level: "high" }
            : {}),
        },
      });
      return {
        outputText: interaction.output_text?.trim() ?? "",
        modelUsed: supportsGeminiThinkingLevel(model)
          ? `${model} (high)`
          : model,
      };
    } catch (err) {
      lastErr = err;
    }
  }

  throw lastErr ?? new Error("유튜브 AI 스토리보드 초안 생성에 실패했습니다.");
}

/**
 * Generates an editable AI storyboard + SEO draft from the project's Clip Bin.
 * Does NOT run heavy ffmpeg rendering yet so the CEO can inspect & customize
 * titles, subtitles, narration, clip trims, BGM, and subtitle styling first!
 */
/**
 * Detects whether the user requested a narration-free / quiet / BGM+subtitle-only video
 * in Korean or English (e.g. "나레이션 없는 조용한 컨셉", "나래이션 빼줘", "성우 없이 자막만").
 */
export function isSilentNarrationRequested(text: string | undefined | null): boolean {
  if (!text) return false;
  const normalized = text.trim();
  if (!normalized) return false;
  return (
    /(나레이션|나래이션|내레이션|성우|음성|목소리|더빙).{0,12}(없|제거|빼|끄|말|안\s*넣|금지|off|mute)/i.test(
      normalized
    ) ||
    /(무나레이션|무나래이션|무음성|무성우|자막만|bgm만|배경음악만|조용한\s*(컨셉|쇼츠|영상|분위기|브이로그)|no\s*narration|no\s*voiceover|without\s*narration|silent\s*(concept|vlog|shorts))/i.test(
      normalized
    )
  );
}

export async function generateYoutubeDraftWithAi(params: {
  taskId: string;
  aspectRatio: YoutubeAspectRatio;
  voice: YoutubeVoiceChoice;
  prompt: string;
  modelOverride?: string;
  isGuest: boolean;
}): Promise<YoutubeDraftRecord> {
  const task = getTaskWithLogs(params.taskId);
  if (!task) {
    throw new Error("해당 프로젝트를 찾을 수 없습니다.");
  }

  const clips = listYoutubeClips(params.taskId, "visual");
  if (clips.length === 0) {
    throw new Error(
      "먼저 클립 보관함에 여행 영상이나 사진을 1개 이상 업로드해 주세요."
    );
  }

  const existingDraft = getYoutubeDraft(params.taskId);
  const bgmClips = listYoutubeClips(params.taskId, "audio");
  const silentMode =
    params.voice === "none" ||
    isSilentNarrationRequested(params.prompt) ||
    isSilentNarrationRequested(task.directive);
  const effectiveVoice: YoutubeVoiceChoice = silentMode ? "none" : params.voice;

  // Load up to 6 clip thumbnails (works for BOTH photos AND extracted video frames!)
  const images: ExternalProviderImage[] = [];
  for (const clip of clips) {
    if (images.length >= 6) break;
    const candidateFile =
      clip.thumbFileName ?? (clip.mediaKind === "image" ? clip.fileName : null);
    if (!candidateFile) continue;
    const absPath = getYoutubeClipFilePath(params.taskId, candidateFile);
    try {
      if (fs.existsSync(absPath)) {
        const buf = fs.readFileSync(absPath);
        if (buf.length > 0 && buf.length <= 2_500_000) {
          images.push({
            mimeType: clip.thumbFileName ? "image/jpeg" : clip.mimeType,
            base64Data: buf.toString("base64"),
          });
        }
      }
    } catch {
      // Non-blocking thumbnail read
    }
  }

  const clipDigest = clips
    .map((c, idx) => {
      const trimNote =
        c.trimEndSec > c.trimStartSec
          ? ` [대표자 지정 구간: ${c.trimStartSec}초~${c.trimEndSec}초]`
          : "";
      return `- index ${idx} (clipId: ${c.id}): "${c.originalName}" | 유형: ${c.mediaKind === "video" ? "동영상" : "사진"} | 원본 길이: ${c.durationSec}초${trimNote}`;
    })
    .join("\n");

  const promptText = [
    `[유튜브 영상 포맷] ${params.aspectRatio === "9:16" ? "9:16 유튜브 쇼츠 (세로형)" : "16:9 유튜브 브이로그/롱폼 (가로형)"}`,
    `[프로젝트 제목] ${task.title}`,
    `[원본 지시]\n${task.directive}`,
    task.finalReport
      ? `\n[기존 기획서 요약]\n${task.finalReport.slice(0, 2200)}`
      : "",
    `\n[클립 보관함 (총 ${clips.length}개 — 모든 클립을 순서대로 scenes에 1:1 매핑하세요)]\n${clipDigest}`,
    `\n[대표자 연출 지시]\n${params.prompt || "여행·현장 분위기를 살려 3초 후킹 제목, 자연스러운 한글 자막, 담백한 나레이션, 유튜브 SEO 패키지를 초안으로 구성해 줘"}`,
  ]
    .filter(Boolean)
    .join("\n");

  const systemInstruction = [
    "당신은 구독자 100만 한국어 여행·일상 유튜브 쇼츠 & 브이로그 전문 PD입니다.",
    "업로드된 영상/사진 클립 목록과 첨부된 썸네일 이미지를 직접 보고, 시청자가 끝까지 보고 구독을 누르게 만드는 센스 있는 편집 초안을 JSON으로 작성하세요.",
    "절대 금지: 딱딱한 다큐멘터리 말투, 교과서 같은 설명체('~에 대해 알아보겠습니다', '아름다운 풍경을 감상할 수 있습니다'), 진부한 인사말 금지!",
    "필수 규칙:",
    "1. 모든 클립(0번부터 마지막까지)을 빠짐없이 순서대로 `scenes` 배열에 포함하세요.",
    "2. 첫 번째 씬(mediaIndex: 0)은 3초 안에 스크롤을 멈추게 하는 강력한 훅(예: '여기 아직도 모른다고요?', '진짜 현지인만 아는 숨은 뷰', '주말에 당장 떠나고 싶은 곳')으로 시작하세요.",
    "3. `subtitle`은 리듬감 있게 읽히도록 짧고 임팩트 있는 구어체(12~24자, 필요 시 마침표·쉼표로 2박자 호흡)로 작성하세요.",
    silentMode
      ? "4. [중요 — 무나레이션/조용한 컨셉 모드] 대표님이 나레이션 없는 조용한 쇼츠·영상을 요청했습니다. 모든 씬의 `narration`은 반드시 빈 문자열(\"\")로 비워 두고, 목소리 없이도 영상 분위기가 살아나는 감성적인 화면 자막(`subtitle`)에만 집중하세요."
      : "4. `narration`은 친구에게 추천하듯 자연스럽고 생동감 있는 한국어 구어체 1~2문장(너무 길지 않게!)으로 작성하세요.",
    "5. 동영상 클립은 원본 길이(또는 대표자 지정 구간)를 참고해 템포감 있는 `durationSec`(쇼츠는 2.5~6초, 롱폼은 4~15초, 사진은 3~4.5초)을 제안하세요.",
  ].join("\n");

  const schema = {
    type: "object",
    properties: {
      videoTitle: { type: "string" },
      description: { type: "string" },
      tags: { type: "array", items: { type: "string" } },
      thumbnailCopy: { type: "string" },
      scenes: {
        type: "array",
        items: {
          type: "object",
          properties: {
            mediaIndex: { type: "number" },
            durationSec: { type: "number" },
            narration: { type: "string" },
            subtitle: { type: "string" },
            motion: {
              type: "string",
              enum: ["zoom-in", "zoom-out", "pan-left", "pan-right", "static"],
            },
          },
          required: ["mediaIndex", "durationSec", "narration", "subtitle"],
        },
      },
    },
    required: ["videoTitle", "description", "tags", "thumbnailCopy", "scenes"],
  };

  const { outputText, modelUsed } = await callYoutubeAiJson({
    systemInstruction,
    promptText,
    images,
    schema,
    modelOverride: params.modelOverride,
    isGuest: params.isGuest,
  });

  const parsed = parseJsonLoose<AiYoutubePlanJson>(outputText);
  const rawScenes = Array.isArray(parsed?.scenes) ? parsed.scenes : [];

  const editableScenes: YoutubeEditableScene[] = clips.map((clip, idx) => {
    const match =
      rawScenes.find((s) => Math.floor(Number(s.mediaIndex)) === idx) ??
      rawScenes[idx];
    const hasCustomTrim = clip.trimEndSec > clip.trimStartSec;
    const defaultClipDur =
      clip.mediaKind === "video"
        ? hasCustomTrim
          ? Math.round((clip.trimEndSec - clip.trimStartSec) * 10) / 10
          : Math.min(15, Math.max(3, clip.durationSec || 6))
        : 4;
    const suggestedDur =
      typeof match?.durationSec === "number" &&
      Number.isFinite(match.durationSec)
        ? Math.max(2, Math.min(30, Math.round(match.durationSec * 10) / 10))
        : defaultClipDur;

    const finalDur = hasCustomTrim ? defaultClipDur : suggestedDur;
    const motion =
      match?.motion === "zoom-out" ||
      match?.motion === "pan-left" ||
      match?.motion === "pan-right" ||
      match?.motion === "static"
        ? match.motion
        : clip.mediaKind === "image"
          ? "zoom-in"
          : "static";

    return {
      id: `scene_${clip.id}_${idx}`,
      clipId: clip.id,
      enabled: true,
      durationSec: finalDur,
      trimStartSec: clip.trimStartSec,
      trimEndSec: clip.trimEndSec,
      subtitle:
        typeof match?.subtitle === "string" && match.subtitle.trim()
          ? match.subtitle.trim()
          : `${task.title} #${idx + 1}`,
      narration: silentMode
        ? ""
        : typeof match?.narration === "string"
          ? match.narration.trim()
          : `${task.title}의 ${idx + 1}번째 장면입니다.`,
      motion,
    };
  });

  const seo: YoutubeSeoPack = {
    videoTitle: parsed?.videoTitle?.trim() || task.title,
    description:
      parsed?.description?.trim() ||
      `${task.title}\n\n#유튜브 #브이로그 #하이드어웨이랩`,
    tags: Array.isArray(parsed?.tags)
      ? parsed.tags
          .filter(
            (t): t is string => typeof t === "string" && t.trim().length > 0
          )
          .map((t) => t.trim().replace(/^#/, ""))
          .slice(0, 15)
      : ["유튜브", "브이로그", "여행"],
    thumbnailCopy: parsed?.thumbnailCopy?.trim() || task.title.slice(0, 24),
  };

  const baseAudioMix: YoutubeAudioMixConfig = existingDraft?.audioMix
    ? {
        ...existingDraft.audioMix,
        bgmClipId:
          existingDraft.audioMix.bgmClipId ?? bgmClips[0]?.id ?? null,
      }
    : {
        ...DEFAULT_YOUTUBE_AUDIO_MIX,
        bgmClipId: bgmClips[0]?.id ?? null,
      };

  const audioMix: YoutubeAudioMixConfig = silentMode
    ? {
        ...baseAudioMix,
        narrationVolume: 0,
        originalAudioMode:
          baseAudioMix.originalAudioMode === "duck"
            ? "full"
            : baseAudioMix.originalAudioMode,
      }
    : baseAudioMix;

  const subtitleStyle: YoutubeSubtitleStyleConfig =
    existingDraft?.subtitleStyle ?? { ...DEFAULT_YOUTUBE_SUBTITLE_STYLE };

  return upsertYoutubeDraft({
    taskId: params.taskId,
    aspectRatio: params.aspectRatio,
    voice: effectiveVoice,
    audioMix,
    subtitleStyle,
    seo,
    scenes: editableScenes,
    modelUsed,
  });
}

/**
 * Polishes a single scene's subtitle and narration according to CEO's instruction.
 */
export async function rewriteYoutubeSceneWithAi(params: {
  taskId: string;
  currentSubtitle: string;
  currentNarration: string;
  clipName: string;
  instruction: string;
  modelOverride?: string;
  isGuest: boolean;
}): Promise<{ subtitle: string; narration: string; modelUsed: string }> {
  const schema = {
    type: "object",
    properties: {
      subtitle: { type: "string" },
      narration: { type: "string" },
    },
    required: ["subtitle", "narration"],
  };

  const { outputText, modelUsed } = await callYoutubeAiJson({
    systemInstruction:
      "당신은 유튜브 영상 자막·나레이션 전문 카피라이터입니다. 대표자의 수정 요청을 반영해 자막(16~26자 이내)과 자연스러운 구어체 나레이션(1~2문장)을 JSON으로 다시 써주세요.",
    promptText: [
      `클립 파일명: ${params.clipName}`,
      `기존 화면 자막: ${params.currentSubtitle}`,
      `기존 나레이션: ${params.currentNarration}`,
      `대표자 수정 지시: ${params.instruction || "좀 더 자연스럽고 시청자 몰입감이 높게 다듬어 줘"}`,
    ].join("\n"),
    images: [],
    schema,
    modelOverride: params.modelOverride,
    isGuest: params.isGuest,
  });

  const parsed = parseJsonLoose<{ subtitle?: string; narration?: string }>(
    outputText
  );
  const clearNarration = isSilentNarrationRequested(params.instruction);
  return {
    subtitle: parsed?.subtitle?.trim() || params.currentSubtitle,
    narration: clearNarration
      ? ""
      : typeof parsed?.narration === "string"
        ? parsed.narration.trim()
        : params.currentNarration,
    modelUsed,
  };
}

/**
 * Starts an asynchronous background MP4 render job from the CEO's edited draft.
 * Returns immediately with a job ID so long multi-clip travel videos never hit HTTP timeouts.
 */
export function startYoutubeRenderJob(params: {
  taskId: string;
  draft: YoutubeDraftRecord;
}): YoutubeRenderJobRecord {
  const job = createYoutubeRenderJob(
    params.taskId,
    "렌더링 작업 대기열 등록 완료..."
  );

  // Fire-and-forget async execution inside Node process (tracks progress in SQLite)
  void executeYoutubeRenderJob(job.id, params.taskId, params.draft).catch(
    (err: unknown) => {
      const msg =
        err instanceof Error
          ? err.message
          : "영상 렌더링 중 알 수 없는 오류가 발생했습니다.";
      updateYoutubeRenderJob(job.id, {
        status: "error",
        stage: "렌더링 실패",
        errorMessage: msg.slice(0, 400),
      });
    }
  );

  return job;
}

async function executeYoutubeRenderJob(
  jobId: string,
  taskId: string,
  draft: YoutubeDraftRecord
): Promise<void> {
  const task = getTaskWithLogs(taskId);
  if (!task) {
    throw new Error("프로젝트를 찾을 수 없습니다.");
  }

  updateYoutubeRenderJob(jobId, {
    status: "running",
    progress: 3,
    stage: "서버 렌더링 환경(ffmpeg · edge-tts) 확인 중...",
  });

  const renderEnv = await checkYoutubeRenderEnv();
  if (!renderEnv.ffmpegAvailable) {
    throw new Error(
      `오라클 서버에 ffmpeg가 설치되어 있지 않습니다. 서버에서 먼저 설치해 주세요: ${renderEnv.installHint}`
    );
  }

  const activeScenes = draft.scenes.filter((s) => s.enabled);
  if (activeScenes.length === 0) {
    throw new Error("렌더링에 포함된 장면이 없습니다. 최소 1개 이상의 장면을 켜 주세요.");
  }

  const clipMap = new Map<number, YoutubeClipRecord>();
  for (const c of listYoutubeClips(taskId)) {
    clipMap.set(c.id, c);
  }

  const resolvedItems: Array<{
    editable: YoutubeEditableScene;
    clip: YoutubeClipRecord;
    filePath: string;
  }> = [];

  for (const sc of activeScenes) {
    const clip = clipMap.get(sc.clipId);
    if (!clip) continue;
    const filePath = getYoutubeClipFilePath(taskId, clip.fileName);
    if (!fs.existsSync(filePath)) continue;
    resolvedItems.push({ editable: sc, clip, filePath });
  }

  if (resolvedItems.length === 0) {
    throw new Error(
      "스토리보드에 연결된 클립 파일이 서버 보관함에 없습니다. 클립을 다시 업로드해 주세요."
    );
  }

  const projectDir = getYoutubeProjectDir(taskId);
  fs.mkdirSync(projectDir, { recursive: true });
  const workDir = path.join(projectDir, `render_${jobId}`);
  fs.mkdirSync(workDir, { recursive: true });

  const isShorts = draft.aspectRatio === "9:16";
  const width = isShorts ? 1080 : 1920;
  const height = isShorts ? 1920 : 1080;
  const audioMix = { ...DEFAULT_YOUTUBE_AUDIO_MIX, ...draft.audioMix };
  const subtitleStyle = {
    ...DEFAULT_YOUTUBE_SUBTITLE_STYLE,
    ...draft.subtitleStyle,
  };

  let anyAudioGenerated = false;
  const segmentFiles: string[] = [];

  try {
    // 1. Voiceover Synthesis (Ironclad skip when voice === "none" or narrationVolume <= 0)
    const narrationMuted = audioMix.narrationVolume <= 0;
    const aiVoiceDisabled = draft.voice === "none" || narrationMuted;
    const isOpenAiVoice =
      !aiVoiceDisabled &&
      task.ownerType === "ceo" &&
      draft.voice.startsWith("openai:") &&
      isProviderConfigured("openai");
    const openAiVoiceName = isOpenAiVoice ? draft.voice.slice(7) : null;
    const edgeTtsVoice = aiVoiceDisabled
      ? null
      : draft.voice === "male"
        ? "ko-KR-InJoonNeural"
        : draft.voice === "female"
          ? "ko-KR-SunHiNeural"
          : null;

    const plannedScenes: YoutubeScenePlan[] = [];
    const sceneTtsPaths: Array<string | null> = [];
    let runningTime = 0;

    for (let i = 0; i < resolvedItems.length; i += 1) {
      const { editable, clip } = resolvedItems[i];
      const pct = 5 + Math.round(((i + 1) / resolvedItems.length) * 23);
      updateYoutubeRenderJob(jobId, {
        progress: pct,
        stage: editable.voiceRecordingFile
          ? `대표자 직접 녹음 음성 불러오는 중 (${i + 1}/${resolvedItems.length})...`
          : isOpenAiVoice
            ? `OpenAI 자연스러운 AI 성우 합성 중 (${i + 1}/${resolvedItems.length})...`
            : edgeTtsVoice
              ? `무료 AI 한국어 나레이션 합성 중 (${i + 1}/${resolvedItems.length})...`
              : `장면 타임라인 계산 중 (${i + 1}/${resolvedItems.length})...`,
      });

      let dur = Math.max(1.5, Math.min(60, Number(editable.durationSec) || 4));
      if (
        clip.mediaKind === "video" &&
        editable.trimEndSec > editable.trimStartSec
      ) {
        dur = Math.max(
          1.5,
          Math.min(
            60,
            Math.round((editable.trimEndSec - editable.trimStartSec) * 10) / 10
          )
        );
      }

      let ttsPath: string | null = null;

      // Priority 1: CEO's direct recorded microphone voice clip for this scene
      if (editable.voiceRecordingFile && audioMix.narrationVolume > 0) {
        const recAbs = getYoutubeVoiceFilePath(
          taskId,
          editable.voiceRecordingFile
        );
        if (fs.existsSync(recAbs)) {
          const recDur = await probeAudioDurationSec(recAbs);
          ttsPath = recAbs;
          anyAudioGenerated = true;
          if (recDur && recDur > 0.25) {
            dur = Math.max(dur, Math.round((recDur + 0.35) * 10) / 10);
          }
        }
      }

      // Priority 2: OpenAI Natural TTS (CEO paid option, gpt-4o-mini-tts)
      if (
        !ttsPath &&
        isOpenAiVoice &&
        openAiVoiceName &&
        audioMix.narrationVolume > 0 &&
        editable.narration.trim().length > 0
      ) {
        const outMp3 = path.join(workDir, `tts_${i}.mp3`);
        try {
          const mp3Buf = await synthesizeOpenAiSpeech({
            text: editable.narration.trim(),
            voice: openAiVoiceName,
          });
          fs.writeFileSync(outMp3, mp3Buf);
          const audioDur = await probeAudioDurationSec(outMp3);
          if (audioDur && audioDur > 0.25) {
            ttsPath = outMp3;
            anyAudioGenerated = true;
            dur = Math.max(dur, Math.round((audioDur + 0.35) * 10) / 10);
          }
        } catch {
          ttsPath = null;
        }
      }

      // Priority 3: Free edge-tts (or fallback if OpenAI TTS failed)
      if (
        !ttsPath &&
        renderEnv.edgeTtsAvailable &&
        (edgeTtsVoice || isOpenAiVoice) &&
        audioMix.narrationVolume > 0 &&
        editable.narration.trim().length > 0
      ) {
        const outMp3 = path.join(workDir, `tts_${i}.mp3`);
        try {
          await execFileAsync(
            "edge-tts",
            [
              "--voice",
              edgeTtsVoice ?? "ko-KR-SunHiNeural",
              "--text",
              editable.narration.trim(),
              "--write-media",
              outMp3,
            ],
            { timeout: 25_000 }
          );
          const audioDur = await probeAudioDurationSec(outMp3);
          if (audioDur && audioDur > 0.25) {
            ttsPath = outMp3;
            anyAudioGenerated = true;
            dur = Math.max(dur, Math.round((audioDur + 0.4) * 10) / 10);
          }
        } catch {
          ttsPath = null;
        }
      }

      const startSec = Math.round(runningTime * 100) / 100;
      const endSec = Math.round((runningTime + dur) * 100) / 100;
      runningTime = endSec;

      plannedScenes.push({
        sceneIndex: i + 1,
        mediaIndex: i,
        mediaName: clip.originalName,
        mediaKind: clip.mediaKind === "video" ? "video" : "image",
        durationSec: dur,
        startSec,
        endSec,
        narration: editable.narration,
        subtitle: editable.subtitle,
        motion: editable.motion,
      });
      sceneTtsPaths.push(ttsPath);
    }

    // 2. Render each scene segment with trim + backdrop scaling + optional fade transition + Ken Burns (28% -> 72%)
    const useFadeTransition =
      subtitleStyle.transition !== "none" && resolvedItems.length >= 2;

    for (let i = 0; i < resolvedItems.length; i += 1) {
      const { editable, clip, filePath } = resolvedItems[i];
      const scene = plannedScenes[i];
      const ttsPath = sceneTtsPaths[i];
      const segFile = `seg_${String(i).padStart(2, "0")}.mp4`;
      const segAbsPath = path.join(workDir, segFile);
      const durStr = scene.durationSec.toFixed(2);
      const fadeOutStart = Math.max(0.1, scene.durationSec - 0.25).toFixed(2);

      // Build crisp blurred-backdrop filter (+ subtle Ken Burns motion on photos + smooth fade edges)
      const fadeChain = useFadeTransition
        ? `${i > 0 ? ",fade=t=in:st=0:d=0.22" : ""}${i < resolvedItems.length - 1 ? `,fade=t=out:st=${fadeOutStart}:d=0.22` : ""}`
        : "";
      const photoMotionFilter =
        clip.mediaKind === "image" && editable.motion === "zoom-in"
          ? `scale=${Math.round(width * 1.1)}:${Math.round(height * 1.1)}:force_original_aspect_ratio=increase,crop=${width}:${height},zoompan=z='min(zoom+0.0008,1.12)':d=${Math.max(30, Math.round(scene.durationSec * 30))}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${width}x${height}:fps=30,format=yuv420p${fadeChain}[vout]`
          : null;
      const baseVideoFilter = photoMotionFilter
        ? `[0:v]${photoMotionFilter}`
        : `[0:v]split=2[bg][fg];[bg]scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},boxblur=20:5[bg2];[fg]scale=${width}:${height}:force_original_aspect_ratio=decrease[fg2];[bg2][fg2]overlay=(W-w)/2:(H-h)/2,fps=30,format=yuv420p${fadeChain}[vout]`;

      const pct = 28 + Math.round(((i + 1) / resolvedItems.length) * 44);
      updateYoutubeRenderJob(jobId, {
        progress: pct,
        stage: `장면 클립 인코딩 중 (${i + 1}/${resolvedItems.length}: ${clip.originalName})...`,
      });

      const args: string[] = ["-y"];

      if (clip.mediaKind === "image") {
        args.push("-loop", "1", "-t", durStr, "-i", filePath);
      } else {
        const trimStart = Math.max(0, Number(editable.trimStartSec) || 0);
        if (trimStart > 0) {
          args.push("-ss", trimStart.toFixed(2));
        }
        // Only loop if the source clip is shorter than requested scene duration
        const availableDur = Math.max(0, (clip.durationSec || 0) - trimStart);
        if (availableDur > 0 && availableDur < scene.durationSec - 0.2) {
          args.push("-stream_loop", "-1");
        }
        args.push("-t", durStr, "-i", filePath);
      }

      const clipHasAudio =
        clip.mediaKind === "video" &&
        (clip.hasAudio ||
          (renderEnv.ffprobeAvailable && (await probeHasAudioStream(filePath))));
      const useOriginalAudio =
        clipHasAudio &&
        audioMix.originalAudioMode !== "mute" &&
        audioMix.originalVolume > 0;
      const useTtsAudio = Boolean(ttsPath) && audioMix.narrationVolume > 0;

      const origGain =
        audioMix.originalAudioMode === "duck" && useTtsAudio
          ? Math.max(0.05, Math.min(0.6, (audioMix.originalVolume / 100) * 0.45))
          : Math.max(0.05, Math.min(1.5, audioMix.originalVolume / 100));
      const narGain = Math.max(
        0.1,
        Math.min(1.5, audioMix.narrationVolume / 100)
      );

      let fullFilterComplex = baseVideoFilter;
      let audioMapTarget = "[aout]";

      if (useOriginalAudio && useTtsAudio && ttsPath) {
        args.push("-i", ttsPath);
        fullFilterComplex += `;[0:a]aresample=44100,aformat=channel_layouts=stereo,apad=whole_dur=${durStr},volume=${origGain.toFixed(3)}[aorig];[1:a]aresample=44100,aformat=channel_layouts=stereo,apad=whole_dur=${durStr},volume=${narGain.toFixed(3)}[anar];[aorig][anar]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aout]`;
        anyAudioGenerated = true;
      } else if (useTtsAudio && ttsPath) {
        args.push("-i", ttsPath);
        fullFilterComplex += `;[1:a]aresample=44100,aformat=channel_layouts=stereo,apad=whole_dur=${durStr},volume=${narGain.toFixed(3)}[aout]`;
        anyAudioGenerated = true;
      } else if (useOriginalAudio) {
        fullFilterComplex += `;[0:a]aresample=44100,aformat=channel_layouts=stereo,apad=whole_dur=${durStr},volume=${origGain.toFixed(3)}[aout]`;
        anyAudioGenerated = true;
      } else {
        args.push(
          "-f",
          "lavfi",
          "-t",
          durStr,
          "-i",
          "anullsrc=channel_layout=stereo:sample_rate=44100"
        );
        audioMapTarget = "1:a";
      }

      args.push(
        "-filter_complex",
        fullFilterComplex,
        "-map",
        "[vout]",
        "-map",
        audioMapTarget,
        "-t",
        durStr,
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "23",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-ar",
        "44100",
        "-ac",
        "2",
        "-b:a",
        "128k",
        segAbsPath
      );

      await execFileAsync("ffmpeg", args, { cwd: workDir, timeout: 180_000 });
      segmentFiles.push(segFile);
    }

    // 3. Concat segments (72% -> 82%)
    updateYoutubeRenderJob(jobId, {
      progress: 76,
      stage: "모든 장면 클립 이어붙이기 중...",
    });

    const concatListPath = path.join(workDir, "concat.txt");
    fs.writeFileSync(
      concatListPath,
      segmentFiles.map((f) => `file '${f}'`).join("\n"),
      "utf8"
    );

    const rawMergedPath = path.join(workDir, "merged.mp4");
    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        "concat.txt",
        "-c",
        "copy",
        rawMergedPath,
      ],
      { cwd: workDir, timeout: 120_000 }
    );

    // 4. Optional BGM Mix (82% -> 90%)
    const totalDuration = Math.round(runningTime * 10) / 10;
    const totalDurStr = Math.max(1, runningTime).toFixed(2);
    let currentVideoPath = rawMergedPath;

    const sharedBgm =
      audioMix.sharedBgmId && audioMix.bgmVolume > 0
        ? getYoutubeSharedBgm(audioMix.sharedBgmId)
        : null;
    const bgmClip =
      !sharedBgm && audioMix.bgmClipId && audioMix.bgmVolume > 0
        ? getYoutubeClip(audioMix.bgmClipId, taskId)
        : null;
    const bgmLabel = sharedBgm?.title ?? bgmClip?.originalName ?? null;
    const bgmAbsPath = sharedBgm
      ? getYoutubeSharedBgmFilePath(sharedBgm.fileName)
      : bgmClip
        ? getYoutubeClipFilePath(taskId, bgmClip.fileName)
        : null;

    if (bgmAbsPath && fs.existsSync(bgmAbsPath)) {
      updateYoutubeRenderJob(jobId, {
        progress: 85,
        stage: `배경음악(BGM: ${bgmLabel}) 볼륨 밸런스 믹싱 중...`,
      });
      const bgmMergedPath = path.join(workDir, "merged_bgm.mp4");
      const bgmGain = Math.max(
        0.02,
        Math.min(0.8, (audioMix.bgmVolume / 100) * 0.5)
      );
      const fadeStart = Math.max(0, runningTime - 1.5).toFixed(2);
      const bgmFilter = `[0:a]aresample=44100,aformat=channel_layouts=stereo[amain];[1:a]atrim=0:${totalDurStr},asetpts=PTS-STARTPTS,aresample=44100,aformat=channel_layouts=stereo,volume=${bgmGain.toFixed(3)},afade=t=out:st=${fadeStart}:d=1.5[abgm];[amain][abgm]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[afinal]`;

      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-i",
          currentVideoPath,
          "-stream_loop",
          "-1",
          "-i",
          bgmAbsPath,
          "-filter_complex",
          bgmFilter,
          "-map",
          "0:v",
          "-map",
          "[afinal]",
          "-t",
          totalDurStr,
          "-c:v",
          "copy",
          "-c:a",
          "aac",
          "-ar",
          "44100",
          "-ac",
          "2",
          "-b:a",
          "160k",
          bgmMergedPath,
        ],
        { cwd: workDir, timeout: 180_000 }
      );
      currentVideoPath = bgmMergedPath;
      anyAudioGenerated = true;
    }

    // 5. Styled Subtitle Burn-in + Final Faststart MP4 (90% -> 98%)
    const srtContent = generateSrtContent(plannedScenes);
    const finalFileName = `yt_${taskId.toLowerCase()}_${Date.now()}.mp4`;
    const finalMp4Path = path.join(projectDir, finalFileName);

    if (subtitleStyle.enabled) {
      updateYoutubeRenderJob(jobId, {
        progress: 92,
        stage: "맞춤 한글 자막 스타일 합성 및 최종 MP4 인코딩 중...",
      });
      const assContent = generateAssSubtitleContent(
        plannedScenes,
        draft.aspectRatio,
        renderEnv.detectedFontName,
        subtitleStyle
      );
      fs.writeFileSync(path.join(workDir, "captions.ass"), assContent, "utf8");

      try {
        await execFileAsync(
          "ffmpeg",
          [
            "-y",
            "-i",
            currentVideoPath,
            "-vf",
            "ass=captions.ass",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "22",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "copy",
            "-movflags",
            "+faststart",
            finalMp4Path,
          ],
          { cwd: workDir, timeout: 300_000 }
        );
      } catch {
        await execFileAsync(
          "ffmpeg",
          [
            "-y",
            "-i",
            currentVideoPath,
            "-c",
            "copy",
            "-movflags",
            "+faststart",
            finalMp4Path,
          ],
          { cwd: workDir, timeout: 120_000 }
        );
      }
    } else {
      updateYoutubeRenderJob(jobId, {
        progress: 94,
        stage: "최종 MP4 패키징 중 (자막 굽기 꺼짐 · SRT 별도 제공)...",
      });
      await execFileAsync(
        "ffmpeg",
        [
          "-y",
          "-i",
          currentVideoPath,
          "-c",
          "copy",
          "-movflags",
          "+faststart",
          finalMp4Path,
        ],
        { cwd: workDir, timeout: 120_000 }
      );
    }

    const saved = createYoutubeVideoRecord({
      taskId,
      title: draft.seo.videoTitle || task.title,
      aspectRatio: draft.aspectRatio,
      status: "ready",
      durationSec: totalDuration,
      fileName: finalFileName,
      srtContent,
      scenes: plannedScenes,
      seo: draft.seo,
      hasAudio: anyAudioGenerated,
      modelUsed: draft.modelUsed || "Studio Pro v2",
    });

    addAgentLog({
      taskId,
      agentRole: "개발 AI",
      stepTitle: `유튜브 스튜디오 MP4 v${saved.version} 렌더링 완료 (${draft.aspectRatio} · ${totalDuration}초)`,
      content: [
        `**영상 제목**: ${saved.title}`,
        `**포맷**: ${draft.aspectRatio === "9:16" ? "9:16 쇼츠 (1080×1920)" : "16:9 롱폼 (1920×1080)"}`,
        `**길이**: ${totalDuration}초 (${plannedScenes.length}개 장면)`,
        `**오디오 구성**: 원본소리(${audioMix.originalAudioMode}/${audioMix.originalVolume}%) · 나레이션(${draft.voice}/${audioMix.narrationVolume}%) · BGM(${bgmLabel ? `${bgmLabel} ${audioMix.bgmVolume}%` : "없음"})`,
        `**자막 스타일**: ${subtitleStyle.enabled ? `${subtitleStyle.preset} · 위치 ${subtitleStyle.position} · 크기 ${subtitleStyle.fontSize}` : "화면 굽기 꺼짐 (SRT만 생성)"}`,
      ].join("\n"),
    });

    updateYoutubeRenderJob(jobId, {
      status: "done",
      progress: 100,
      stage: `렌더링 완료! (v${saved.version} · ${totalDuration}초 MP4 준비됨)`,
      videoId: saved.id,
      errorMessage: null,
    });
  } finally {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {
      // Non-blocking cleanup (keeps clips/ intact for future re-edits!)
    }
  }
}
