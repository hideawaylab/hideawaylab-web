import { NextResponse } from "next/server";
import { getCeoSession } from "@/lib/auth";
import { getTaskWithLogs, setGeneratedAppPublished } from "@/lib/db";
import {
  ALLOWED_LEADER_MODELS,
  generateOrRefinePilotApp,
  isGeminiConfigured,
} from "@/lib/ai-orchestrator";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  const session = await getCeoSession();
  if (!session) {
    return NextResponse.json(
      { error: "대표자 로그인이 필요합니다." },
      { status: 401 }
    );
  }

  const { id } = await context.params;
  const task = getTaskWithLogs(id);
  if (!task) {
    return NextResponse.json(
      { error: "해당 프로젝트를 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  if (!isGeminiConfigured()) {
    return NextResponse.json(
      { error: "GEMINI_API_KEY가 서버에 설정되지 않았습니다." },
      { status: 503 }
    );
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
    prompt?: unknown;
    model?: unknown;
    fresh?: unknown;
  };

  const prompt =
    typeof payload.prompt === "string" && payload.prompt.trim().length > 0
      ? payload.prompt.trim()
      : "이 프로젝트 기획을 바탕으로 지금 바로 클릭해서 테스트할 수 있는 0원 파일럿 웹앱을 만들어 줘";

  if (prompt.length > 2500) {
    return NextResponse.json(
      { error: "앱 생성 지시는 2,500자 이하로 입력해 주세요." },
      { status: 400 }
    );
  }

  const modelOverride =
    typeof payload.model === "string" &&
    (ALLOWED_LEADER_MODELS as readonly string[]).includes(payload.model)
      ? payload.model
      : undefined;

  try {
    const app = await generateOrRefinePilotApp({
      taskId: id,
      prompt,
      modelOverride,
      fresh: payload.fresh === true,
    });
    return NextResponse.json({ app }, { status: 201 });
  } catch (error) {
    const msg =
      error instanceof Error
        ? error.message
        : "앱 코드 생성 중 오류가 발생했습니다.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const session = await getCeoSession();
  if (!session) {
    return NextResponse.json(
      { error: "대표자 로그인이 필요합니다." },
      { status: 401 }
    );
  }

  const { id } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "잘못된 요청 형식입니다." },
      { status: 400 }
    );
  }

  const payload = body as { appId?: unknown; isPublished?: unknown };
  const appId = Number(payload.appId);
  if (!Number.isInteger(appId) || typeof payload.isPublished !== "boolean") {
    return NextResponse.json(
      { error: "올바른 앱 ID와 공개 여부를 지정해 주세요." },
      { status: 400 }
    );
  }

  const updated = setGeneratedAppPublished(appId, id, payload.isPublished);
  if (!updated) {
    return NextResponse.json(
      { error: "해당 앱 버전을 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  return NextResponse.json({ app: updated });
}
