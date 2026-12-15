import { NextResponse } from "next/server";
import { getWorkspaceActor } from "@/lib/auth";
import {
  checkPassportBgEnv,
  checkPassportRateLimit,
  removePortraitBackground,
} from "@/lib/passport-ai";

const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

function getClientIp(request: Request): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "unknown"
  );
}

export async function GET() {
  const env = await checkPassportBgEnv();
  return NextResponse.json({ env });
}

/**
 * POST: Removes portrait background on-server using open-source `rembg` (0-cost, 0-second storage).
 * Returns a transparent PNG image directly.
 */
export async function POST(request: Request) {
  const actor = await getWorkspaceActor();
  const isCeo = actor?.kind === "ceo";

  if (!isCeo) {
    const rate = checkPassportRateLimit(getClientIp(request), "remove_bg", 20);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          error:
            "시간당 무료 배경 제거 한도(20회)에 도달했습니다. 잠시 후 다시 이용해 주세요.",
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
      { error: "이미지 업로드 데이터를 읽을 수 없습니다." },
      { status: 400 }
    );
  }

  const entry = formData.get("image");
  if (!(entry instanceof File) || entry.size === 0) {
    return NextResponse.json(
      { error: "배경을 제거할 인물 사진을 선택해 주세요." },
      { status: 400 }
    );
  }

  if (entry.size > 15 * 1024 * 1024) {
    return NextResponse.json(
      { error: "사진 파일은 최대 15MB까지 업로드할 수 있습니다." },
      { status: 400 }
    );
  }

  const mime = (entry.type || "").toLowerCase();
  const name = (entry.name || "").toLowerCase();
  if (
    !ALLOWED_IMAGE_MIMES.has(mime) &&
    !/\.(jpe?g|png|webp)$/.test(name)
  ) {
    return NextResponse.json(
      { error: "JPG, PNG, WEBP 형식의 사진만 지원합니다." },
      { status: 400 }
    );
  }

  try {
    const buf = Buffer.from(await entry.arrayBuffer());
    const { pngBuffer, modelUsed } = await removePortraitBackground(buf);

    return new NextResponse(new Uint8Array(pngBuffer), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Content-Length": String(pngBuffer.length),
        "Cache-Control": "no-store",
        "X-Passport-Bg-Model": modelUsed,
      },
    });
  } catch (err) {
    if (err instanceof Error && err.message === "REMBG_NOT_INSTALLED") {
      const env = await checkPassportBgEnv();
      return NextResponse.json(
        {
          code: "REMBG_NOT_INSTALLED",
          error:
            "서버에 무료 인물 AI 배경 제거 엔진(rembg)이 아직 설치되지 않았습니다.",
          installHint: env.installHint,
        },
        { status: 503 }
      );
    }
    const msg =
      err instanceof Error
        ? err.message
        : "AI 배경 제거 처리 중 오류가 발생했습니다.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
