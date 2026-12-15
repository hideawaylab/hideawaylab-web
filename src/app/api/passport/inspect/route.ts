import { NextResponse } from "next/server";
import { getWorkspaceActor } from "@/lib/auth";
import { isGeminiConfigured } from "@/lib/ai-orchestrator";
import {
  checkPassportRateLimit,
  inspectPassportPhotoWithAi,
} from "@/lib/passport-ai";
import { PASSPORT_SPECS, type PassportSpecId } from "@/lib/passport-specs";

function getClientIp(request: Request): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "unknown"
  );
}

/**
 * POST: Evaluates a composed passport/ID/visa photo against 7 official rejection criteria.
 * Zero storage: photo is never saved to disk or DB.
 */
export async function POST(request: Request) {
  if (!isGeminiConfigured()) {
    return NextResponse.json(
      { error: "AI 검수 엔진(GEMINI_API_KEY)이 서버에 설정되지 않았습니다." },
      { status: 503 }
    );
  }

  const actor = await getWorkspaceActor();
  const isCeo = actor?.kind === "ceo";

  if (!isCeo) {
    const rate = checkPassportRateLimit(getClientIp(request), "inspect", 20);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          error:
            "시간당 무료 AI 규격 검수 한도(20회)에 도달했습니다. 잠시 후 다시 이용해 주세요.",
        },
        { status: 429 }
      );
    }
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
    imageBase64?: unknown;
    mimeType?: unknown;
    specId?: unknown;
  };

  const rawB64 =
    typeof payload.imageBase64 === "string"
      ? payload.imageBase64.replace(/^data:image\/[a-z+]+;base64,/i, "").trim()
      : "";

  if (!rawB64 || rawB64.length < 100) {
    return NextResponse.json(
      { error: "검수할 사진 이미지 데이터가 필요합니다." },
      { status: 400 }
    );
  }

  // Max ~3MB base64 payload (~2.2MB binary JPEG)
  if (rawB64.length > 3_500_000) {
    return NextResponse.json(
      { error: "검수용 이미지 용량이 너무 큽니다." },
      { status: 400 }
    );
  }

  const specId: PassportSpecId =
    typeof payload.specId === "string" && payload.specId in PASSPORT_SPECS
      ? (payload.specId as PassportSpecId)
      : "kr-passport";

  const mimeType =
    typeof payload.mimeType === "string" &&
    payload.mimeType.startsWith("image/")
      ? payload.mimeType
      : "image/jpeg";

  try {
    const report = await inspectPassportPhotoWithAi({
      imageBase64: rawB64,
      mimeType,
      specId,
    });
    return NextResponse.json({ report });
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : "AI 규격 검수 중 오류가 발생했습니다.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
