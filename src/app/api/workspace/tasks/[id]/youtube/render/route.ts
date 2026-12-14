import { NextResponse } from "next/server";
import { canActorAccessTask, getWorkspaceActor } from "@/lib/auth";
import {
  DEFAULT_YOUTUBE_AUDIO_MIX,
  DEFAULT_YOUTUBE_SUBTITLE_STYLE,
  getGuestDailyUsage,
  getLatestYoutubeRenderJob,
  getTaskWithLogs,
  getYoutubeDraft,
  getYoutubeRenderJob,
  getYoutubeVideo,
  normalizeYoutubeVoiceId,
  recordGuestUsage,
  upsertYoutubeDraft,
  type YoutubeAspectRatio,
  type YoutubeAudioMixConfig,
  type YoutubeEditableScene,
  type YoutubeSeoPack,
  type YoutubeSubtitleStyleConfig,
  type YoutubeVoiceId,
} from "@/lib/db";
import {
  checkYoutubeRenderEnv,
  startYoutubeRenderJob,
} from "@/lib/youtube-studio";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * GET: Polls real-time progress of an active/latest background MP4 render job.
 */
export async function GET(request: Request, context: RouteContext) {
  const actor = await getWorkspaceActor();
  if (!actor) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  const { id } = await context.params;
  const task = getTaskWithLogs(id);
  if (!task || !canActorAccessTask(actor, task)) {
    return NextResponse.json(
      { error: "해당 프로젝트를 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  const { searchParams } = new URL(request.url);
  const jobId = searchParams.get("jobId");
  const job = jobId
    ? getYoutubeRenderJob(jobId, id)
    : getLatestYoutubeRenderJob(id);

  const video =
    job && job.status === "done" && job.videoId
      ? getYoutubeVideo(job.videoId, id)
      : null;

  return NextResponse.json({ job, video });
}

/**
 * POST: Persists latest draft edits (if provided) and launches an async background ffmpeg render job.
 * Returns HTTP 202 immediately so multi-minute travel videos never suffer HTTP timeouts.
 */
export async function POST(request: Request, context: RouteContext) {
  const actor = await getWorkspaceActor();
  if (!actor) {
    return NextResponse.json(
      { error: "대표자 로그인 또는 게스트 체험 시작이 필요합니다." },
      { status: 401 }
    );
  }

  const { id } = await context.params;
  const task = getTaskWithLogs(id);
  if (!task || !canActorAccessTask(actor, task)) {
    return NextResponse.json(
      { error: "해당 프로젝트를 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  if (actor.kind === "guest") {
    const quota = getGuestDailyUsage(actor.guestId, actor.ipHash);
    if (quota.remaining <= 0) {
      return NextResponse.json(
        {
          error: `게스트 일일 무료 체험 한도(${quota.limit}회)를 모두 사용했습니다.`,
        },
        { status: 429 }
      );
    }
  }

  const renderEnv = await checkYoutubeRenderEnv();
  if (!renderEnv.ffmpegAvailable) {
    return NextResponse.json(
      {
        error: `오라클 서버에 ffmpeg가 설치되어 있지 않습니다. 서버에서 먼저 설치해 주세요: ${renderEnv.installHint}`,
        renderEnv,
      },
      { status: 503 }
    );
  }

  // Prevent starting overlapping render jobs for the same project
  const latest = getLatestYoutubeRenderJob(id);
  if (latest && (latest.status === "queued" || latest.status === "running")) {
    const ageMs = Date.now() - new Date(latest.updatedAt).getTime();
    if (ageMs < 10 * 60 * 1000) {
      return NextResponse.json(
        {
          error: "현재 이 프로젝트의 영상 렌더링이 이미 진행 중입니다.",
          job: latest,
        },
        { status: 409 }
      );
    }
  }

  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    body = null;
  }

  let draft = getYoutubeDraft(id);
  if (body && typeof body === "object") {
    const payload = body as {
      aspectRatio?: unknown;
      voice?: unknown;
      audioMix?: Partial<YoutubeAudioMixConfig>;
      subtitleStyle?: Partial<YoutubeSubtitleStyleConfig>;
      seo?: Partial<YoutubeSeoPack>;
      scenes?: unknown;
    };
    if (Array.isArray(payload.scenes) && payload.scenes.length > 0) {
      const aspectRatio: YoutubeAspectRatio =
        payload.aspectRatio === "9:16" ? "9:16" : "16:9";
      const parsedVoice = normalizeYoutubeVoiceId(payload.voice);
      const voice: YoutubeVoiceId =
        actor.kind === "guest" && parsedVoice.startsWith("openai:")
          ? "female"
          : parsedVoice;
      draft = upsertYoutubeDraft({
        taskId: id,
        aspectRatio,
        voice,
        audioMix: {
          ...DEFAULT_YOUTUBE_AUDIO_MIX,
          ...(draft?.audioMix ?? {}),
          ...(payload.audioMix ?? {}),
        },
        subtitleStyle: {
          ...DEFAULT_YOUTUBE_SUBTITLE_STYLE,
          ...(draft?.subtitleStyle ?? {}),
          ...(payload.subtitleStyle ?? {}),
        },
        seo: {
          videoTitle: String(
            payload.seo?.videoTitle ?? draft?.seo.videoTitle ?? task.title
          ).slice(0, 120),
          description: String(
            payload.seo?.description ?? draft?.seo.description ?? ""
          ).slice(0, 4000),
          tags: Array.isArray(payload.seo?.tags)
            ? payload.seo.tags
                .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
                .map((t) => t.trim().replace(/^#/, ""))
                .slice(0, 20)
            : draft?.seo.tags ?? [],
          thumbnailCopy: String(
            payload.seo?.thumbnailCopy ?? draft?.seo.thumbnailCopy ?? ""
          ).slice(0, 80),
        },
        scenes: (payload.scenes as YoutubeEditableScene[]).map((s, idx) => ({
          id: typeof s.id === "string" && s.id ? s.id : `scene_${s.clipId}_${idx}`,
          clipId: Number(s.clipId),
          enabled: s.enabled !== false,
          durationSec: Math.max(1.5, Math.min(60, Number(s.durationSec) || 4)),
          trimStartSec: Math.max(0, Number(s.trimStartSec) || 0),
          trimEndSec: Math.max(0, Number(s.trimEndSec) || 0),
          subtitle: String(s.subtitle ?? "").slice(0, 140),
          narration: String(s.narration ?? "").slice(0, 500),
          motion:
            s.motion === "zoom-out" ||
            s.motion === "pan-left" ||
            s.motion === "pan-right" ||
            s.motion === "static"
              ? s.motion
              : "zoom-in",
          voiceRecordingFile:
            typeof s.voiceRecordingFile === "string" &&
            s.voiceRecordingFile.trim()
              ? s.voiceRecordingFile.trim()
              : null,
        })),
        modelUsed: draft?.modelUsed ?? "Studio Pro v2",
      });
    }
  }

  if (!draft || draft.scenes.filter((s) => s.enabled).length === 0) {
    return NextResponse.json(
      {
        error:
          "렌더링할 장면이 없습니다. 클립을 올린 뒤 'AI 스토리보드 초안 만들기'를 먼저 실행해 주세요.",
      },
      { status: 400 }
    );
  }

  if (actor.kind === "guest") {
    recordGuestUsage(actor.guestId, actor.ipHash, "youtube_render");
  }

  const job = startYoutubeRenderJob({ taskId: id, draft });

  return NextResponse.json({ job, renderEnv }, { status: 202 });
}
