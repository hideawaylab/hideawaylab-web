import { NextResponse } from "next/server";
import { canActorAccessTask, getWorkspaceActor } from "@/lib/auth";
import {
  clearYoutubeClipsForTask,
  deleteYoutubeClip,
  getLatestYoutubeRenderJob,
  getTaskWithLogs,
  getYoutubeClip,
  getYoutubeDraft,
  listYoutubeClips,
  listYoutubeVideos,
  reorderYoutubeClips,
  updateYoutubeClipTrim,
} from "@/lib/db";
import {
  checkYoutubeRenderEnv,
  clearYoutubeClipsDirFromDisk,
  deleteYoutubeClipFilesFromDisk,
  getYoutubeClipsDiskUsageBytes,
} from "@/lib/youtube-studio";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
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

  const [renderEnv] = await Promise.all([checkYoutubeRenderEnv()]);
  const clips = listYoutubeClips(id, "visual");
  const bgmClips = listYoutubeClips(id, "audio");
  const draft = getYoutubeDraft(id);
  const videos = listYoutubeVideos(id);
  const latestJob = getLatestYoutubeRenderJob(id);
  const diskUsageBytes = getYoutubeClipsDiskUsageBytes(id);

  return NextResponse.json({
    clips,
    bgmClips,
    draft,
    videos,
    latestJob,
    renderEnv,
    diskUsageBytes,
  });
}

export async function PATCH(request: Request, context: RouteContext) {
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
    action?: unknown;
    clipIds?: unknown;
    clipId?: unknown;
    trimStartSec?: unknown;
    trimEndSec?: unknown;
  };

  if (payload.action === "reorder" && Array.isArray(payload.clipIds)) {
    const ids = payload.clipIds
      .map((v) => Number(v))
      .filter((n) => Number.isInteger(n) && n > 0);
    reorderYoutubeClips(id, ids);
    return NextResponse.json({
      clips: listYoutubeClips(id, "visual"),
    });
  }

  if (payload.action === "trim") {
    const clipId = Number(payload.clipId);
    const startSec = Number(payload.trimStartSec ?? 0);
    const endSec = Number(payload.trimEndSec ?? 0);
    if (!Number.isInteger(clipId) || clipId <= 0) {
      return NextResponse.json(
        { error: "올바른 클립 ID가 필요합니다." },
        { status: 400 }
      );
    }
    const updated = updateYoutubeClipTrim(clipId, id, startSec, endSec);
    if (!updated) {
      return NextResponse.json(
        { error: "클립을 찾을 수 없습니다." },
        { status: 404 }
      );
    }
    return NextResponse.json({ clip: updated });
  }

  return NextResponse.json(
    { error: "지원하지 않는 작업입니다." },
    { status: 400 }
  );
}

export async function DELETE(request: Request, context: RouteContext) {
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
    clipId?: unknown;
    clearAllSourceClips?: unknown;
  };

  if (payload.clearAllSourceClips === true) {
    clearYoutubeClipsDirFromDisk(id);
    const removedCount = clearYoutubeClipsForTask(id);
    return NextResponse.json({
      ok: true,
      removedCount,
      diskUsageBytes: 0,
    });
  }

  const clipId = Number(payload.clipId);
  if (!Number.isInteger(clipId) || clipId <= 0) {
    return NextResponse.json(
      { error: "삭제할 클립 ID를 지정해 주세요." },
      { status: 400 }
    );
  }

  const clip = getYoutubeClip(clipId, id);
  if (!clip) {
    return NextResponse.json(
      { error: "해당 클립을 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  deleteYoutubeClipFilesFromDisk(id, clip.fileName, clip.thumbFileName);
  deleteYoutubeClip(clipId, id);

  return NextResponse.json({
    ok: true,
    diskUsageBytes: getYoutubeClipsDiskUsageBytes(id),
  });
}
