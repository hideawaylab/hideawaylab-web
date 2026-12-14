import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getWorkspaceActor } from "@/lib/auth";
import {
  deleteYoutubeSharedBgm,
  getYoutubeSharedBgm,
  upsertYoutubeSharedBgm,
} from "@/lib/db";
import {
  ensureBuiltinSharedBgms,
  getYoutubeSharedBgmDir,
  getYoutubeSharedBgmFilePath,
  probeMediaFileMetadata,
} from "@/lib/youtube-studio";

const AUDIO_EXT_RE = /\.(mp3|m4a|wav|aac|ogg)$/i;

export async function GET() {
  const actor = await getWorkspaceActor();
  if (!actor) {
    return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  }
  const bgms = await ensureBuiltinSharedBgms();
  return NextResponse.json({ bgms });
}

export async function POST(request: Request) {
  const actor = await getWorkspaceActor();
  if (!actor || actor.kind !== "ceo") {
    return NextResponse.json(
      { error: "공용 BGM 라이브러리 추가는 대표자(CEO) 전용입니다." },
      { status: 403 }
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "음원 업로드 데이터를 읽을 수 없습니다." },
      { status: 400 }
    );
  }

  const fileEntry = formData.get("file");
  if (!(fileEntry instanceof File) || fileEntry.size === 0) {
    return NextResponse.json(
      { error: "업로드할 BGM 오디오 파일을 선택해 주세요." },
      { status: 400 }
    );
  }

  if (fileEntry.size > 30 * 1024 * 1024) {
    return NextResponse.json(
      { error: "공용 BGM 파일은 최대 30MB까지 업로드할 수 있습니다." },
      { status: 400 }
    );
  }

  const originalName = fileEntry.name || "bgm.mp3";
  if (!AUDIO_EXT_RE.test(originalName) && !fileEntry.type.startsWith("audio/")) {
    return NextResponse.json(
      { error: "MP3, M4A, WAV, AAC, OGG 형식의 오디오 파일만 지원합니다." },
      { status: 400 }
    );
  }

  const ext = path.extname(originalName).toLowerCase() || ".mp3";
  const title =
    String(formData.get("title") ?? "").trim().slice(0, 60) ||
    path.parse(originalName).name.slice(0, 60);
  const mood = String(formData.get("mood") ?? "유튜브 무료음원").trim().slice(0, 24);

  const dir = getYoutubeSharedBgmDir();
  fs.mkdirSync(dir, { recursive: true });
  const fileName = `shared_${Date.now()}_${Math.random().toString(36).slice(2, 6)}${ext}`;
  const absPath = getYoutubeSharedBgmFilePath(fileName);

  const buf = Buffer.from(await fileEntry.arrayBuffer());
  fs.writeFileSync(absPath, buf);

  const meta = await probeMediaFileMetadata(absPath, "audio");
  const saved = upsertYoutubeSharedBgm({
    title,
    mood,
    fileName,
    durationSec: meta.durationSec,
    sizeBytes: buf.length,
    isBuiltin: false,
  });

  return NextResponse.json({ bgm: saved }, { status: 201 });
}

export async function DELETE(request: Request) {
  const actor = await getWorkspaceActor();
  if (!actor || actor.kind !== "ceo") {
    return NextResponse.json(
      { error: "공용 BGM 삭제는 대표자(CEO) 전용입니다." },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "잘못된 요청입니다." }, { status: 400 });
  }

  const bgmId = Number((body as { id?: unknown }).id);
  if (!Number.isInteger(bgmId) || bgmId <= 0) {
    return NextResponse.json({ error: "올바른 BGM ID가 필요합니다." }, { status: 400 });
  }

  const existing = getYoutubeSharedBgm(bgmId);
  if (!existing) {
    return NextResponse.json({ error: "BGM을 찾을 수 없습니다." }, { status: 404 });
  }
  if (existing.isBuiltin) {
    return NextResponse.json(
      { error: "기본 내장 무료 BGM은 삭제할 수 없습니다." },
      { status: 400 }
    );
  }

  try {
    const absPath = getYoutubeSharedBgmFilePath(existing.fileName);
    if (fs.existsSync(absPath)) fs.unlinkSync(absPath);
  } catch {
    // Ignore file delete error
  }
  deleteYoutubeSharedBgm(bgmId);
  return NextResponse.json({ ok: true });
}
