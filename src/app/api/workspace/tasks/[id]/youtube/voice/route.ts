import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { canActorAccessTask, getWorkspaceActor } from "@/lib/auth";
import { getTaskWithLogs } from "@/lib/db";
import {
  getYoutubeVoiceFilePath,
  getYoutubeVoicesDir,
  probeMediaFileMetadata,
} from "@/lib/youtube-studio";

interface RouteContext {
  params: Promise<{ id: string }>;
}

/**
 * GET ?file=... : Streams a recorded voice clip back to the browser audio player.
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
  const file = path.basename(searchParams.get("file") ?? "");
  if (!file) {
    return NextResponse.json({ error: "파일명이 필요합니다." }, { status: 400 });
  }

  const absPath = getYoutubeVoiceFilePath(id, file);
  if (!fs.existsSync(absPath)) {
    return NextResponse.json(
      { error: "녹음 파일을 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  const data = fs.readFileSync(absPath);
  const ext = path.extname(file).toLowerCase();
  const mime =
    ext === ".ogg"
      ? "audio/ogg"
      : ext === ".mp3"
        ? "audio/mpeg"
        : ext === ".m4a"
          ? "audio/mp4"
          : ext === ".wav"
            ? "audio/wav"
            : "audio/webm";

  return new NextResponse(data, {
    status: 200,
    headers: {
      "Content-Type": mime,
      "Content-Length": String(data.length),
      "Cache-Control": "private, max-age=3600",
    },
  });
}

/**
 * POST: Saves a direct microphone voice recording (WebM/OGG/MP4/WAV) for a scene.
 */
export async function POST(request: Request, context: RouteContext) {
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

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "녹음 데이터를 읽을 수 없습니다." },
      { status: 400 }
    );
  }

  const audioEntry = formData.get("audio");
  if (!(audioEntry instanceof Blob) || audioEntry.size === 0) {
    return NextResponse.json(
      { error: "녹음된 오디오 데이터가 없습니다." },
      { status: 400 }
    );
  }

  if (audioEntry.size > 15 * 1024 * 1024) {
    return NextResponse.json(
      { error: "녹음 파일은 최대 15MB까지 지원합니다." },
      { status: 400 }
    );
  }

  const mime = (audioEntry.type || "audio/webm").toLowerCase();
  const ext = mime.includes("ogg")
    ? ".ogg"
    : mime.includes("mp4") || mime.includes("m4a")
      ? ".m4a"
      : mime.includes("mpeg") || mime.includes("mp3")
        ? ".mp3"
        : mime.includes("wav")
          ? ".wav"
          : ".webm";

  const dir = getYoutubeVoicesDir(id);
  fs.mkdirSync(dir, { recursive: true });
  const fileName = `voice_${Date.now()}_${Math.random().toString(36).slice(2, 6)}${ext}`;
  const absPath = getYoutubeVoiceFilePath(id, fileName);

  const buf = Buffer.from(await audioEntry.arrayBuffer());
  fs.writeFileSync(absPath, buf);

  const meta = await probeMediaFileMetadata(absPath, "audio");

  return NextResponse.json(
    {
      fileName,
      durationSec: meta.durationSec,
    },
    { status: 201 }
  );
}
