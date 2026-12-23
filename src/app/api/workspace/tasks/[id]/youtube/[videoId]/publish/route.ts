import { NextResponse } from "next/server";
import { canActorAccessTask, getWorkspaceActor } from "@/lib/auth";
import {
  addAgentLog,
  getTaskWithLogs,
  getYoutubeVideo,
  markYoutubeVideoUploaded,
} from "@/lib/db";
import { getYoutubeVideoFilePath } from "@/lib/youtube-studio";
import { uploadMp4ToYoutubeChannel } from "@/lib/youtube-upload";

interface RouteContext {
  params: Promise<{ id: string; videoId: string }>;
}

/**
 * POST: CEO-only one-click upload of a confirmed rendered MP4 directly to the connected
 * YouTube channel (e.g. `@hideawaylog`) via YouTube Data API v3 Resumable Upload.
 */
export async function POST(request: Request, context: RouteContext) {
  const actor = await getWorkspaceActor();
  if (!actor || actor.kind !== "ceo") {
    return NextResponse.json(
      { error: "유튜브 채널 직접 업로드는 대표자(CEO) 전용 기능입니다." },
      { status: 403 }
    );
  }

  const { id, videoId: rawVideoId } = await context.params;
  const task = getTaskWithLogs(id);
  if (!task || !canActorAccessTask(actor, task)) {
    return NextResponse.json(
      { error: "해당 프로젝트를 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  const videoId = Number(rawVideoId);
  if (!Number.isInteger(videoId) || videoId <= 0) {
    return NextResponse.json(
      { error: "올바른 영상 ID가 아닙니다." },
      { status: 400 }
    );
  }

  const video = getYoutubeVideo(videoId, id);
  if (!video || video.status !== "ready" || !video.fileName) {
    return NextResponse.json(
      { error: "업로드할 완성 MP4 영상이 존재하지 않습니다." },
      { status: 404 }
    );
  }

  let body: {
    privacyStatus?: unknown;
    title?: unknown;
    description?: unknown;
  } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }

  const privacyStatus =
    body.privacyStatus === "unlisted" || body.privacyStatus === "public"
      ? body.privacyStatus
      : "private";

  const mp4FilePath = getYoutubeVideoFilePath(id, video.fileName);

  try {
    const result = await uploadMp4ToYoutubeChannel({
      mp4FilePath,
      title:
        typeof body.title === "string" && body.title.trim()
          ? body.title.trim()
          : video.seo.videoTitle || video.title,
      description:
        typeof body.description === "string" && body.description.trim()
          ? body.description.trim()
          : video.seo.description,
      tags: video.seo.tags,
      privacyStatus,
      isShorts: video.aspectRatio === "9:16",
    });

    const updated = markYoutubeVideoUploaded({
      videoId: video.id,
      taskId: id,
      youtubeVideoId: result.youtubeVideoId,
      youtubeUrl: result.youtubeUrl,
      youtubePrivacy: result.privacyStatus,
    });

    addAgentLog({
      taskId: id,
      agentRole: "개발 AI",
      stepTitle: `유튜브 채널(${result.channelTitle}) 업로드 완료 (${result.privacyStatus})`,
      content: [
        `**채널**: ${result.channelTitle}`,
        `**영상 제목**: ${video.seo.videoTitle || video.title}`,
        `**공개 상태**: \`${result.privacyStatus}\``,
        `**YouTube Studio 편집/공개 링크**: ${result.studioEditUrl}`,
      ].join("\n"),
    });

    return NextResponse.json({
      video: updated ?? video,
      upload: result,
    });
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : "유튜브 채널 업로드 중 오류가 발생했습니다.";
    const needsReconnect = msg.includes("OAUTH_TOKEN_EXPIRED");
    return NextResponse.json(
      {
        error: msg.replace(/^OAUTH_TOKEN_EXPIRED:\s*/, ""),
        needsReconnect,
      },
      { status: needsReconnect ? 401 : 500 }
    );
  }
}
