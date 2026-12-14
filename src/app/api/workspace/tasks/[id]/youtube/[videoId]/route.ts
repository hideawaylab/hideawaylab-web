import fs from "node:fs";
import { NextResponse } from "next/server";
import { canActorAccessTask, getWorkspaceActor } from "@/lib/auth";
import { getTaskWithLogs, getYoutubeVideo } from "@/lib/db";
import { getYoutubeVideoFilePath } from "@/lib/youtube-studio";

interface RouteContext {
  params: Promise<{ id: string; videoId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  const actor = await getWorkspaceActor();
  if (!actor) {
    return NextResponse.json(
      { error: "로그인이 필요합니다." },
      { status: 401 }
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
      { error: "올바르지 않은 영상 ID입니다." },
      { status: 400 }
    );
  }

  const video = getYoutubeVideo(videoId, id);
  if (!video) {
    return NextResponse.json(
      { error: "해당 유튜브 영상을 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  const { searchParams } = new URL(request.url);
  if (searchParams.get("format") === "srt") {
    return new NextResponse(video.srtContent, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="${id.toLowerCase()}-v${video.version}.srt"`,
      },
    });
  }

  if (!video.fileName) {
    return NextResponse.json(
      { error: "렌더링된 MP4 파일이 아직 없습니다." },
      { status: 404 }
    );
  }

  const mp4Path = getYoutubeVideoFilePath(id, video.fileName);
  if (!fs.existsSync(mp4Path)) {
    return NextResponse.json(
      { error: "서버에서 MP4 파일을 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  const stat = fs.statSync(mp4Path);
  const fileSize = stat.size;
  const download = searchParams.get("download") === "1";
  const rangeHeader = request.headers.get("range");

  if (rangeHeader && !download) {
    const match = /bytes=(\d+)-(\d*)/.exec(rangeHeader);
    if (match) {
      const start = Math.min(Number(match[1]), fileSize - 1);
      const end = match[2]
        ? Math.min(Number(match[2]), fileSize - 1)
        : Math.min(start + 1_048_576 - 1, fileSize - 1);
      const chunkSize = end - start + 1;
      const buf = Buffer.alloc(chunkSize);
      const fd = fs.openSync(mp4Path, "r");
      try {
        fs.readSync(fd, buf, 0, chunkSize, start);
      } finally {
        fs.closeSync(fd);
      }

      return new NextResponse(buf, {
        status: 206,
        headers: {
          "Content-Range": `bytes ${start}-${end}/${fileSize}`,
          "Accept-Ranges": "bytes",
          "Content-Length": String(chunkSize),
          "Content-Type": "video/mp4",
        },
      });
    }
  }

  const fullBuffer = fs.readFileSync(mp4Path);
  return new NextResponse(fullBuffer, {
    status: 200,
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(fileSize),
      "Accept-Ranges": "bytes",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${id.toLowerCase()}-v${video.version}.mp4"`,
    },
  });
}
