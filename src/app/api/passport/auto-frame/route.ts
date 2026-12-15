import { NextResponse } from "next/server";
import { getWorkspaceActor } from "@/lib/auth";
import { isGeminiConfigured } from "@/lib/ai-orchestrator";
import {
  checkPassportRateLimit,
  detectPassportFaceFrameWithAi,
} from "@/lib/passport-ai";

function getClientIp(request: Request): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "unknown"
  );
}

/**
 * POST: Detects portrait face landmarks (crown, chin, center, eyes) to auto-frame
 * and auto-level passport photos immediately after capture or upload.
 * Privacy guarantee: zero storage (store: false, never saved to disk or DB).
 */
export async function POST(request: Request) {
  if (!isGeminiConfigured()) {
    return NextResponse.json(
      { landmarks: null, reason: "AI_NOT_CONFIGURED" },
      { status: 200 }
    );
  }

  const actor = await getWorkspaceActor();
  const isCeo = actor?.kind === "ceo";

  if (!isCeo) {
    const rate = checkPassportRateLimit(getClientIp(request), "auto_frame", 40);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "시간당 자동 규격 맞춤 한도에 도달했습니다. 수동으로 조정해 주세요." },
        { status: 429 }
      );
    }
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "잘못된 요청 형식입니다." }, { status: 400 });
  }

  const payload = body as { imageBase64?: unknown; mimeType?: unknown };
  const rawB64 =
    typeof payload.imageBase64 === "string"
      ? payload.imageBase64.replace(/^data:image\/[a-z+]+;base64,/i, "").trim()
      : "";

  if (!rawB64 || rawB64.length < 100 || rawB64.length > 2_500_000) {
    return NextResponse.json(
      { error: "자동 맞춤용 이미지 데이터가 올바르지 않습니다." },
      { status: 400 }
    );
  }

  const mimeType =
    typeof payload.mimeType === "string" &&
    payload.mimeType.startsWith("image/")
      ? payload.mimeType
      : "image/jpeg";

  try {
    const landmarks = await detectPassportFaceFrameWithAi({
      imageBase64: rawB64,
      mimeType,
    });
    return NextResponse.json({ landmarks });
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "자동 규격 맞춤 분석에 실패했습니다.";
    return NextResponse.json({ landmarks: null, error: msg }, { status: 200 });
  }
}
