import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { canActorAccessTask, getWorkspaceActor } from "@/lib/auth";
import {
  addYoutubeClip,
  getTaskWithLogs,
  listYoutubeClips,
  type YoutubeClipKind,
} from "@/lib/db";
import {
  extractClipThumbnail,
  getYoutubeClipsDir,
  getYoutubeClipsDiskUsageBytes,
  probeMediaFileMetadata,
} from "@/lib/youtube-studio";

interface RouteContext {
  params: Promise<{ id: string }>;
}

const IMAGE_MIMES = new Set(["image/jpeg", "image/png", "image/webp"]);
const VIDEO_MIMES = new Set([
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "video/x-matroska",
]);
const AUDIO_MIMES = new Set([
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/x-m4a",
  "audio/aac",
  "audio/wav",
  "audio/x-wav",
  "audio/ogg",
  "audio/webm",
]);

function inferClipType(
  fileName: string,
  mimeType: string,
  role: "clip" | "bgm"
): { kind: YoutubeClipKind; mime: string; ext: string } | null {
  const lowerMime = mimeType.toLowerCase();
  const lowerName = fileName.toLowerCase();

  if (role === "bgm") {
    if (AUDIO_MIMES.has(lowerMime) || /\.(mp3|m4a|wav|aac|ogg)$/.test(lowerName)) {
      const ext = lowerName.endsWith(".m4a")
        ? ".m4a"
        : lowerName.endsWith(".wav")
          ? ".wav"
          : lowerName.endsWith(".aac")
            ? ".aac"
            : lowerName.endsWith(".ogg")
              ? ".ogg"
              : ".mp3";
      return { kind: "audio", mime: lowerMime || "audio/mpeg", ext };
    }
    return null;
  }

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

  if (VIDEO_MIMES.has(lowerMime) || /\.(mp4|mov|webm|mkv)$/.test(lowerName)) {
    const ext = lowerName.endsWith(".mov")
      ? ".mov"
      : lowerName.endsWith(".webm")
        ? ".webm"
        : lowerName.endsWith(".mkv")
          ? ".mkv"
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

/**
 * Chunked Resumable-Style Media Upload Endpoint:
 * Accepts 4MB chunks sequentially so 100MB~300MB smartphone travel videos
 * upload cleanly to the Oracle server without proxy/memory timeouts.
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

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "업로드 청크 데이터를 읽을 수 없습니다." },
      { status: 400 }
    );
  }

  const isGuest = actor.kind === "guest";
  const mediaRole =
    String(formData.get("mediaRole") ?? "clip") === "bgm" ? "bgm" : "clip";
  const uploadId = String(formData.get("uploadId") ?? "").replace(
    /[^a-zA-Z0-9_-]/g,
    ""
  );
  const fileName = String(formData.get("fileName") ?? "clip.mp4").trim();
  const mimeType = String(formData.get("mimeType") ?? "");
  const chunkIndex = Number(formData.get("chunkIndex") ?? 0);
  const totalChunks = Number(formData.get("totalChunks") ?? 1);
  const totalSize = Number(formData.get("totalSize") ?? 0);
  const chunkEntry = formData.get("chunk");

  if (
    !uploadId ||
    uploadId.length < 4 ||
    !(chunkEntry instanceof Blob) ||
    !Number.isInteger(chunkIndex) ||
    !Number.isInteger(totalChunks) ||
    chunkIndex < 0 ||
    totalChunks < 1 ||
    chunkIndex >= totalChunks
  ) {
    return NextResponse.json(
      { error: "업로드 청크 파라미터가 올바르지 않습니다." },
      { status: 400 }
    );
  }

  const inferred = inferClipType(fileName, mimeType, mediaRole);
  if (!inferred) {
    return NextResponse.json(
      {
        error:
          mediaRole === "bgm"
            ? "배경음악은 MP3, M4A, WAV, AAC, OGG 파일만 지원합니다."
            : "영상·사진 클립은 MP4, MOV, WEBM, MKV, JPG, PNG, WEBP 파일만 지원합니다.",
      },
      { status: 400 }
    );
  }

  // Enforced storage ceilings (CEO: up to 300MB/file & 2GB/project; Guest: 15MB/file & 40MB/project)
  const maxFileBytes =
    mediaRole === "bgm"
      ? (isGuest ? 10 : 50) * 1024 * 1024
      : (isGuest ? 15 : 300) * 1024 * 1024;
  const maxProjectBytes = (isGuest ? 40 : 2048) * 1024 * 1024;
  const maxClipCount =
    mediaRole === "bgm" ? (isGuest ? 1 : 5) : isGuest ? 4 : 25;

  if (totalSize > maxFileBytes) {
    const limitMb = Math.round(maxFileBytes / (1024 * 1024));
    return NextResponse.json(
      {
        error: `"${fileName}" 파일이 단일 파일 제한(${limitMb}MB)을 초과했습니다.`,
      },
      { status: 400 }
    );
  }

  if (chunkIndex === 0) {
    const existingCount = listYoutubeClips(
      id,
      mediaRole === "bgm" ? "audio" : "visual"
    ).length;
    if (existingCount >= maxClipCount) {
      return NextResponse.json(
        {
          error:
            mediaRole === "bgm"
              ? `배경음악은 프로젝트당 최대 ${maxClipCount}곡까지 보관할 수 있습니다.`
              : `클립은 프로젝트당 최대 ${maxClipCount}개까지 보관할 수 있습니다. 불필요한 클립을 삭제한 뒤 추가해 주세요.`,
        },
        { status: 400 }
      );
    }

    const currentUsage = getYoutubeClipsDiskUsageBytes(id);
    if (currentUsage + totalSize > maxProjectBytes) {
      const maxGbText = isGuest ? "40MB" : "2GB";
      return NextResponse.json(
        {
          error: `프로젝트 보관함 용량 한도(${maxGbText})를 초과합니다. 완료된 영상이 있다면 '원본 클립 정리'로 공간을 비워 주세요.`,
        },
        { status: 400 }
      );
    }
  }

  const clipsDir = getYoutubeClipsDir(id);
  fs.mkdirSync(clipsDir, { recursive: true });
  const tempFilePath = path.join(clipsDir, `.tmp_${uploadId}`);

  const chunkBuf = Buffer.from(await chunkEntry.arrayBuffer());
  if (chunkBuf.length > 12 * 1024 * 1024) {
    return NextResponse.json(
      { error: "단일 청크 크기가 너무 큽니다." },
      { status: 400 }
    );
  }

  try {
    if (chunkIndex === 0) {
      fs.writeFileSync(tempFilePath, chunkBuf);
    } else {
      if (!fs.existsSync(tempFilePath)) {
        return NextResponse.json(
          { error: "이전 업로드 청크를 찾을 수 없습니다. 다시 시도해 주세요." },
          { status: 400 }
        );
      }
      fs.appendFileSync(tempFilePath, chunkBuf);
    }

    if (chunkIndex < totalChunks - 1) {
      return NextResponse.json({
        complete: false,
        chunkIndex,
        totalChunks,
      });
    }

    // Final chunk received: finalize file, probe metadata, extract thumbnail
    const finalFileName = `${mediaRole}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}${inferred.ext}`;
    const finalAbsPath = path.join(clipsDir, finalFileName);
    fs.renameSync(tempFilePath, finalAbsPath);

    const finalStat = fs.statSync(finalAbsPath);
    const meta = await probeMediaFileMetadata(finalAbsPath, inferred.kind);

    let thumbFileName: string | null = null;
    if (inferred.kind === "video" || inferred.kind === "image") {
      const candidateThumb = `thumb_${path.parse(finalFileName).name}.jpg`;
      const thumbAbsPath = path.join(clipsDir, candidateThumb);
      const ok = await extractClipThumbnail({
        filePath: finalAbsPath,
        mediaKind: inferred.kind,
        durationSec: meta.durationSec,
        outputThumbPath: thumbAbsPath,
      });
      if (ok) {
        thumbFileName = candidateThumb;
      }
    }

    const savedClip = addYoutubeClip({
      taskId: id,
      mediaKind: inferred.kind,
      originalName: fileName,
      fileName: finalFileName,
      thumbFileName,
      mimeType: inferred.mime,
      sizeBytes: finalStat.size,
      durationSec: meta.durationSec,
      width: meta.width,
      height: meta.height,
      hasAudio: meta.hasAudio,
    });

    return NextResponse.json(
      {
        complete: true,
        clip: savedClip,
        diskUsageBytes: getYoutubeClipsDiskUsageBytes(id),
      },
      { status: 201 }
    );
  } catch (err) {
    try {
      if (fs.existsSync(tempFilePath)) fs.unlinkSync(tempFilePath);
    } catch {
      // Ignore cleanup error
    }
    const msg =
      err instanceof Error
        ? err.message
        : "클립 업로드 처리 중 오류가 발생했습니다.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
