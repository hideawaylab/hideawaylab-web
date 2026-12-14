import { NextResponse } from "next/server";
import { canActorAccessTask, getWorkspaceActor } from "@/lib/auth";
import {
  DEFAULT_YOUTUBE_AUDIO_MIX,
  DEFAULT_YOUTUBE_SUBTITLE_STYLE,
  getGuestDailyUsage,
  getTaskWithLogs,
  getYoutubeDraft,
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
  ALLOWED_LEADER_MODELS,
  isAnyAiConfigured,
  isGeminiConfigured,
} from "@/lib/ai-orchestrator";
import { isProviderConfigured } from "@/lib/ai-providers";
import {
  generateYoutubeDraftWithAi,
  rewriteYoutubeSceneWithAi,
} from "@/lib/youtube-studio";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * POST: Generates a fresh AI storyboard draft from the Clip Bin, OR rewrites a single scene with AI.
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

  const isGuest = actor.kind === "guest";
  if (isGuest ? !isGeminiConfigured() : !isAnyAiConfigured()) {
    return NextResponse.json(
      { error: "AI API 키가 서버에 설정되지 않았습니다." },
      { status: 503 }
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "잘못된 요청 형식입니다." },
      { status: 400 }
    );
  }

  const payload = body as {
    action?: unknown;
    aspectRatio?: unknown;
    voice?: unknown;
    prompt?: unknown;
    model?: unknown;
    // single-scene rewrite fields
    currentSubtitle?: unknown;
    currentNarration?: unknown;
    clipName?: unknown;
    instruction?: unknown;
  };

  const modelOverride = isGuest
    ? "gemini-3.5-flash-lite"
    : typeof payload.model === "string" &&
        (ALLOWED_LEADER_MODELS as readonly string[]).includes(payload.model)
      ? payload.model
      : undefined;

  if (
    !isGuest &&
    modelOverride?.startsWith("provider:openai") &&
    !isProviderConfigured("openai")
  ) {
    return NextResponse.json(
      {
        error:
          "유료 ChatGPT 모드를 사용하려면 서버 .env.local에 OPENAI_API_KEY를 설정해 주세요.",
      },
      { status: 400 }
    );
  }

  try {
    if (payload.action === "rewrite_scene") {
      if (actor.kind === "guest") {
        recordGuestUsage(actor.guestId, actor.ipHash, "youtube_rewrite");
      }
      const rewritten = await rewriteYoutubeSceneWithAi({
        taskId: id,
        currentSubtitle: String(payload.currentSubtitle ?? ""),
        currentNarration: String(payload.currentNarration ?? ""),
        clipName: String(payload.clipName ?? "클립"),
        instruction: String(payload.instruction ?? "").slice(0, 400),
        modelOverride,
        isGuest,
      });
      return NextResponse.json(rewritten);
    }

    const aspectRatio: YoutubeAspectRatio =
      payload.aspectRatio === "9:16" ? "9:16" : "16:9";
    const parsedVoice = normalizeYoutubeVoiceId(payload.voice);
    const voice: YoutubeVoiceId =
      isGuest && parsedVoice.startsWith("openai:") ? "female" : parsedVoice;
    const prompt = String(payload.prompt ?? "").trim().slice(0, 1500);

    if (actor.kind === "guest") {
      recordGuestUsage(actor.guestId, actor.ipHash, "youtube_draft");
    }

    const draft = await generateYoutubeDraftWithAi({
      taskId: id,
      aspectRatio,
      voice,
      prompt,
      modelOverride,
      isGuest,
    });

    return NextResponse.json({ draft }, { status: 201 });
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : "AI 스토리보드 초안 생성 중 오류가 발생했습니다.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

/**
 * PUT: Saves CEO/Guest manual edits to title, subtitles, narration, trims, BGM mix, and subtitle style.
 */
export async function PUT(request: Request, context: RouteContext) {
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

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "잘못된 요청 형식입니다." },
      { status: 400 }
    );
  }

  const payload = body as {
    aspectRatio?: unknown;
    voice?: unknown;
    audioMix?: Partial<YoutubeAudioMixConfig>;
    subtitleStyle?: Partial<YoutubeSubtitleStyleConfig>;
    seo?: Partial<YoutubeSeoPack>;
    scenes?: unknown;
  };

  const existing = getYoutubeDraft(id);

  const aspectRatio: YoutubeAspectRatio =
    payload.aspectRatio === "9:16"
      ? "9:16"
      : payload.aspectRatio === "16:9"
        ? "16:9"
        : existing?.aspectRatio ?? "16:9";

  const isGuestPut = actor.kind === "guest";
  const rawVoice =
    payload.voice !== undefined
      ? normalizeYoutubeVoiceId(payload.voice)
      : existing?.voice ?? "female";
  const voice: YoutubeVoiceId =
    isGuestPut && rawVoice.startsWith("openai:") ? "female" : rawVoice;

  const audioMix: YoutubeAudioMixConfig = {
    ...DEFAULT_YOUTUBE_AUDIO_MIX,
    ...(existing?.audioMix ?? {}),
    ...(payload.audioMix ?? {}),
    originalVolume: Math.max(
      0,
      Math.min(
        100,
        Number(
          payload.audioMix?.originalVolume ??
            existing?.audioMix.originalVolume ??
            DEFAULT_YOUTUBE_AUDIO_MIX.originalVolume
        ) || 0
      )
    ),
    narrationVolume: Math.max(
      0,
      Math.min(
        100,
        Number(
          payload.audioMix?.narrationVolume ??
            existing?.audioMix.narrationVolume ??
            DEFAULT_YOUTUBE_AUDIO_MIX.narrationVolume
        ) || 0
      )
    ),
    bgmVolume: Math.max(
      0,
      Math.min(
        100,
        Number(
          payload.audioMix?.bgmVolume ??
            existing?.audioMix.bgmVolume ??
            DEFAULT_YOUTUBE_AUDIO_MIX.bgmVolume
        ) || 0
      )
    ),
  };

  const subtitleStyle: YoutubeSubtitleStyleConfig = {
    ...DEFAULT_YOUTUBE_SUBTITLE_STYLE,
    ...(existing?.subtitleStyle ?? {}),
    ...(payload.subtitleStyle ?? {}),
  };

  const seo: YoutubeSeoPack = {
    videoTitle: String(
      payload.seo?.videoTitle ?? existing?.seo.videoTitle ?? task.title
    ).slice(0, 120),
    description: String(
      payload.seo?.description ?? existing?.seo.description ?? ""
    ).slice(0, 4000),
    tags: Array.isArray(payload.seo?.tags)
      ? payload.seo.tags
          .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
          .map((t) => t.trim().replace(/^#/, ""))
          .slice(0, 20)
      : existing?.seo.tags ?? [],
    thumbnailCopy: String(
      payload.seo?.thumbnailCopy ?? existing?.seo.thumbnailCopy ?? ""
    ).slice(0, 80),
  };

  const scenes: YoutubeEditableScene[] = Array.isArray(payload.scenes)
    ? (payload.scenes as YoutubeEditableScene[])
        .filter((s) => s && typeof s === "object" && Number(s.clipId) > 0)
        .map((s, idx) => ({
          id: typeof s.id === "string" && s.id ? s.id : `scene_${s.clipId}_${idx}`,
          clipId: Number(s.clipId),
          enabled: s.enabled !== false,
          durationSec: Math.max(
            1.5,
            Math.min(60, Number(s.durationSec) || 4)
          ),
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
        }))
    : existing?.scenes ?? [];

  const saved = upsertYoutubeDraft({
    taskId: id,
    aspectRatio,
    voice,
    audioMix,
    subtitleStyle,
    seo,
    scenes,
    modelUsed: existing?.modelUsed ?? "사용자 직접 편집",
  });

  return NextResponse.json({ draft: saved });
}
