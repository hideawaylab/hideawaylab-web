import fs from "node:fs";
import { NextResponse } from "next/server";
import { canActorAccessTask, getWorkspaceActor } from "@/lib/auth";
import { getTaskWithLogs, getYoutubeClip } from "@/lib/db";
import { getYoutubeClipFilePath } from "@/lib/youtube-studio";

interface RouteContext {
  params: Promise<{ id: string; clipId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const actor = await getWorkspaceActor();
  if (!actor) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  const { id, clipId: rawClipId } = await context.params;
  const task = getTaskWithLogs(id);
  if (!task || !canActorAccessTask(actor, task)) {
    return NextResponse.json(
      { error: "해당 프로젝트를 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  const clipId = Number(rawClipId);
  if (!Number.isInteger(clipId) || clipId <= 0) {
    return NextResponse.json({ error: "잘못된 클립 ID입니다." }, { status: 400 });
  }

  const clip = getYoutubeClip(clipId, id);
  if (!clip) {
    return NextResponse.json({ error: "클립을 찾을 수 없습니다." }, { status: 404 });
  }

  const targetFile =
    clip.thumbFileName ?? (clip.mediaKind === "image" ? clip.fileName : null);
  if (!targetFile) {
    return NextResponse.json(
      { error: "미리보기 썸네일이 없습니다." },
      { status: 404 }
    );
  }

  const absPath = getYoutubeClipFilePath(id, targetFile);
  if (!fs.existsSync(absPath)) {
    return NextResponse.json(
      { error: "썸네일 파일을 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  const data = fs.readFileSync(absPath);
  return new NextResponse(data, {
    status: 200,
    headers: {
      "Content-Type": clip.thumbFileName ? "image/jpeg" : clip.mimeType,
      "Cache-Control": "private, max-age=3600",
    },
  });
}
