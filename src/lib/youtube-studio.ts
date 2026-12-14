import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { GoogleGenAI } from "@google/genai";
import {
  addAgentLog,
  createYoutubeVideoRecord,
  getTaskWithLogs,
  type YoutubeAspectRatio,
  type YoutubeScenePlan,
  type YoutubeSeoPack,
  type YoutubeVideoRecord,
} from "./db";
import { supportsGeminiThinkingLevel } from "./ai-providers";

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

export type YoutubeVoiceChoice = "female" | "male" | "none";

const YOUTUBE_DATA_ROOT = path.join(process.cwd(), "data", "youtube");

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

export function generateAssSubtitleContent(
  scenes: YoutubeScenePlan[],
  aspectRatio: YoutubeAspectRatio,
  fontName: string
): string {
  const isShorts = aspectRatio === "9:16";
  const resX = isShorts ? 1080 : 1920;
  const resY = isShorts ? 1920 : 1080;
  const fontSize = isShorts ? 66 : 56;
  const marginV = isShorts ? 290 : 90;
  const maxChars = isShorts ? 16 : 28;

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
    `Style: Default,${fontName},${fontSize},&H00FFFFFF,&H0000FFFF,&H00101010,&H96000000,-1,0,0,0,100,100,0,0,1,4,2,2,60,60,${marginV},1`,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
  ];

  const events = scenes.map((scene) => {
    const wrapped = wrapSubtitleLines(scene.subtitle || scene.narration, maxChars)
      .replace(/\\/g, "")
      .replace(/[{}]/g, "")
      .replace(/\n/g, "\\N");
    return `Dialogue: 0,${formatAssTime(scene.startSec)},${formatAssTime(scene.endSec)},Default,,0,0,0,,${wrapped}`;
  });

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
