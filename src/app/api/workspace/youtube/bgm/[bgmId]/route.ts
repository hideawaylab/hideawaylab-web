import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getWorkspaceActor } from "@/lib/auth";
import { getYoutubeSharedBgm } from "@/lib/db";
import { getYoutubeSharedBgmFilePath } from "@/lib/youtube-studio";

interface RouteContext {
  params: Promise<{ bgmId: string }>;
}

function mimeFromExt(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === ".wav") return "audio/wav";
  if (ext === ".m4a") return "audio/mp4";
  if (ext === ".ogg") return "audio/ogg";
  if (ext === ".aac") return "audio/aac";
  return "audio/mpeg";
}

export async function GET(_request: Request, context: RouteContext) {
  const actor = await getWorkspaceActor();
  if (!actor) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }

  const { bgmId: rawId } = await context.params;
  const bgmId = Number(rawId);
  if (!Number.isInteger(bgmId) || bgmId <= 0) {
    return NextResponse.json({ error: "잘못된 BGM ID입니다." }, { status: 400 });
  }

  const bgm = getYoutubeSharedBgm(bgmId);
  if (!bgm) {
    return NextResponse.json({ error: "BGM을 찾을 수 없습니다." }, { status: 404 });
  }

  const absPath = getYoutubeSharedBgmFilePath(bgm.fileName);
  if (!fs.existsSync(absPath)) {
    return NextResponse.json({ error: "음원 파일이 없습니다." }, { status: 404 });
  }

  const data = fs.readFileSync(absPath);
  return new NextResponse(data, {
    status: 200,
    headers: {
      "Content-Type": mimeFromExt(bgm.fileName),
      "Content-Length": String(data.length),
      "Cache-Control": "private, max-age=3600",
    },
  });
}
