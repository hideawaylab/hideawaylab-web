import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { canActorAccessTask, getWorkspaceActor } from "@/lib/auth";
import {
  getGuestDailyUsage,
  getTaskWithLogs,
  listYoutubeVideos,
  recordGuestUsage,
  type YoutubeAspectRatio,
} from "@/lib/db";
import { isGeminiConfigured } from "@/lib/ai-orchestrator";
import {
  checkYoutubeRenderEnv,
  getYoutubeProjectDir,
  produceYoutubeVideo,
  type UploadedYoutubeMedia,
  type YoutubeVoiceChoice,
} from "@/lib/youtube-studio";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
const VIDEO_MIMES = new Set(["video/mp4", "video/quicktime", "video/webm"]);

function inferMediaKind(
  fileName: string,
  mimeType: string
): { kind: "image" | "video"; mime: string; ext: string } | null {
  const lowerMime = mimeType.toLowerCase();
  const lowerName = fileName.toLowerCase();

  if (IMAGE_MIMES.has(lowerMime) || /\.(jpe?g|png|webp)$/.test(lowerName)) {
    const ext = lowerName.endsWith(".png")
      ? ".png"
      : lowerName.endsWith(".webp")
        ? ".webp"
        : ".jpg";
    const mime =
      ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : "image/jpeg";
    return { kind: "image", mime, ext };
  }

  if (VIDEO_MIMES.has(lowerMime) || /\.(mp4|mov|webm)$/.test(lowerName)) {
    const ext = lowerName.endsWith(".mov")
      ? ".mov"
      : lowerName.endsWith(".webm")
        ? ".webm"
        : ".mp4";
    const mime =
      ext === ".mov"
        ? "video/quicktime"
        : ext === ".webm"
          ? "video/webm"
          : "video/mp4";
    return { kind: "video", mime, ext };
  }

  return null;
}

export async function GET(_request: Request, context: RouteContext) {
  const actor = await getWorkspaceActor();
  if (!actor) {
    return NextResponse.json(
      { error: "로그인이 필요합니다." },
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

  const [videos, renderEnv] = await Promise.all([
    Promise.resolve(listYoutubeVideos(id)),
    checkYoutubeRenderEnv(),
  ]);

  return NextResponse.json({ videos, renderEnv });
}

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

  if (!isGeminiConfigured()) {
    return NextResponse.json(
      { error: "GEMINI_API_KEY가 서버에 설정되지 않았습니다." },
      { status: 503 }
    );
  }

  const isGuest = actor.kind === "guest";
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

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "미디어 업로드 요청을 읽을 수 없습니다." },
      { status: 400 }
    );
  }

  const rawFiles = formData
    .getAll("media")
    .filter((entry): entry is File => entry instanceof File && entry.size > 0);

  const maxFiles = isGuest ? 4 : 10;
  const maxPerFileBytes = (isGuest ? 10 : 25) * 1024 * 1024;
  const maxTotalBytes = (isGuest ? 25 : 80) * 1024 * 1024;

  if (rawFiles.length === 0) {
    return NextResponse.json(
      { error: "영상으로 제작할 사진 또는 동영상 파일을 1개 이상 올려 주세요." },
      { status: 400 }
    );
  }

  if (rawFiles.length > maxFiles) {
    return NextResponse.json(
      { error: `미디어 파일은 한 번에 최대 ${maxFiles}개까지 업로드할 수 있습니다.` },
      { status: 400 }
    );
  }

  let totalBytes = 0;
  for (const file of rawFiles) {
    if (file.size > maxPerFileBytes) {
      return NextResponse.json(
        {
          error: `"${file.name}" 파일이 제한 크기(${isGuest ? 10 : 25}MB)를 초과했습니다.`,
        },
        { status: 400 }
      );
    }
    totalBytes += file.size;
  }

  if (totalBytes > maxTotalBytes) {
    return NextResponse.json(
      {
        error: `전체 업로드 용량은 최대 ${isGuest ? 25 : 80}MB까지 지원합니다.`,
      },
      { status: 400 }
    );
  }

  const rawRatio = String(formData.get("aspectRatio") ?? "9:16");
  const aspectRatio: YoutubeAspectRatio = rawRatio === "16:9" ? "16:9" : "9:16";
  const prompt = String(formData.get("prompt") ?? "").trim().slice(0, 1500);
  const rawVoice = String(formData.get("voice") ?? "female");
  const voice: YoutubeVoiceChoice =
    rawVoice === "male" || rawVoice === "none" ? rawVoice : "female";

  const uploadTempDir = path.join(
    getYoutubeProjectDir(id),
    `uploads_${Date.now()}`
  );
  fs.mkdirSync(uploadTempDir, { recursive: true });

  try {
    const mediaList: UploadedYoutubeMedia[] = [];

    for (let i = 0; i < rawFiles.length; i += 1) {
      const file = rawFiles[i];
      const inferred = inferMediaKind(file.name || `media_${i}`, file.type || "");
      if (!inferred) {
        return NextResponse.json(
          {
            error: `지원하지 않는 파일 형식입니다("${file.name}"). JPG, PNG, WEBP, MP4, MOV, WEBM 파일만 업로드해 주세요.`,
          },
          { status: 400 }
        );
      }

      const buf = Buffer.from(await file.arrayBuffer());
      const diskPath = path.join(
        uploadTempDir,
        `input_${String(i).padStart(2, "0")}${inferred.ext}`
      );
      fs.writeFileSync(diskPath, buf);

      mediaList.push({
        index: i,
        originalName: file.name || `clip_${i + 1}${inferred.ext}`,
        kind: inferred.kind,
        mimeType: inferred.mime,
        filePath: diskPath,
        // Attach base64 preview for small images (<= 3.5MB) so Gemini sees the actual visuals
        base64Preview:
          inferred.kind === "image" && buf.length <= 3_500_000
            ? buf.toString("base64")
            : undefined,
      });
    }

    if (actor.kind === "guest") {
      recordGuestUsage(actor.guestId, actor.ipHash, "youtube_render");
    }

    const result = await produceYoutubeVideo({
      taskId: id,
      aspectRatio,
      prompt,
      voice,
      mediaList,
      isGuest,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    const msg =
      error instanceof Error
        ? error.message
        : "유튜브 영상 제작 중 오류가 발생했습니다.";
    return NextResponse.json({ error: msg }, { status: 500 });
  } finally {
    try {
      fs.rmSync(uploadTempDir, { recursive: true, force: true });
    } catch {
      // Non-blocking cleanup
    }
  }
}
