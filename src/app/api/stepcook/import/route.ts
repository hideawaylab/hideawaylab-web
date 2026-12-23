import { NextResponse } from "next/server";
import { getWorkspaceActor } from "@/lib/auth";
import { isGeminiConfigured } from "@/lib/ai-orchestrator";
import {
  checkStepCookImportRateLimit,
  extractRecipeFromPhoto,
  extractRecipeFromRawText,
  extractRecipeFromUrl,
  generateRecipeFromSearchQuery,
} from "@/lib/stepcook-ai";
import {
  buildAnonCookieOptions,
  createRecipeForOwner,
  getAccountStateForActor,
  resolveStepCookActor,
} from "@/lib/stepcook-db";

function getClientIp(request: Request): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "unknown"
  );
}

/**
 * POST /api/stepcook/import
 * Imports & structures a recipe from:
 * - mode: "search" (keyword)
 * - mode: "url" (YouTube / blog / 10000recipe / BBC Good Food)
 * - mode: "image" (screenshot or cookbook photo base64)
 * Optionally auto-saves directly into the user's recipe store (`autoSave: true`).
 */
export async function POST(request: Request) {
  if (!isGeminiConfigured()) {
    return NextResponse.json(
      { error: "AI 레시피 분석 엔진(GEMINI_API_KEY)이 서버에 설정되지 않았습니다." },
      { status: 503 }
    );
  }

  const wsActor = await getWorkspaceActor();
  const isCeo = wsActor?.kind === "ceo";

  if (!isCeo) {
    const rate = checkStepCookImportRateLimit(getClientIp(request), 30);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          error:
            "시간당 무료 AI 레시피 추출 한도(30회)에 도달했습니다. 잠시 후 다시 이용해 주세요.",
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
    mode?: string;
    query?: string;
    url?: string;
    rawText?: string;
    imageBase64?: string;
    mimeType?: string;
    autoSave?: boolean;
  };

  try {
    let extracted;
    if (payload.mode === "url") {
      if (!payload.url?.trim()) {
        return NextResponse.json(
          { error: "가져올 유튜브 또는 웹 레시피 링크(URL)를 입력해 주세요." },
          { status: 400 }
        );
      }
      extracted = await extractRecipeFromUrl(payload.url);
    } else if (payload.mode === "text") {
      if (!payload.rawText?.trim()) {
        return NextResponse.json(
          { error: "추출할 레시피 본문 텍스트를 붙여넣어 주세요." },
          { status: 400 }
        );
      }
      extracted = await extractRecipeFromRawText(payload.rawText);
    } else if (payload.mode === "image") {
      const cleanB64 = (payload.imageBase64 || "")
        .replace(/^data:image\/[a-z+]+;base64,/i, "")
        .trim();
      if (!cleanB64 || cleanB64.length < 100 || cleanB64.length > 5_000_000) {
        return NextResponse.json(
          { error: "레시피 사진 또는 캡처 이미지를 올바르게 선택해 주세요." },
          { status: 400 }
        );
      }
      extracted = await extractRecipeFromPhoto({
        imageBase64: cleanB64,
        mimeType: payload.mimeType || "image/jpeg",
      });
    } else {
      if (!payload.query?.trim()) {
        return NextResponse.json(
          { error: "검색할 요리명이나 재료를 입력해 주세요." },
          { status: 400 }
        );
      }
      extracted = await generateRecipeFromSearchQuery(payload.query);
    }

    const actor = await resolveStepCookActor();
    let savedRecipe = null;
    if (payload.autoSave !== false) {
      savedRecipe = createRecipeForOwner(actor.ownerId, extracted);
    }
    const account = getAccountStateForActor(actor);

    const res = NextResponse.json({
      extracted,
      recipe: savedRecipe,
      account,
    });
    if (actor.needsAnonCookieSet) {
      res.cookies.set({
        ...buildAnonCookieOptions(),
        value: actor.needsAnonCookieSet,
      });
    }
    return res;
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : "레시피 추출 중 오류가 발생했습니다.";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
