import { NextResponse } from "next/server";
import { canActorAccessTask, getWorkspaceActor } from "@/lib/auth";
import {
  getGuestDailyUsage,
  getTaskWithLogs,
  recordGuestUsage,
  setGeneratedAppPublished,
} from "@/lib/db";
import {
  ALLOWED_APP_BUILDER_MODELS,
  generateOrRefinePilotApp,
  isAnyAiConfigured,
  isGeminiConfigured,
} from "@/lib/ai-orchestrator";
import { isProviderConfigured } from "@/lib/ai-providers";

interface RouteContext {
  params: Promise<{ id: string }>;
}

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

  if (actor.kind === "guest") {
    const quota = getGuestDailyUsage(actor.guestId, actor.ipHash);
    if (quota.remaining <= 0) {
      return NextResponse.json(
        {
          error: `게스트 일일 무료 체험 한도(${quota.limit}회)를 모두 사용했습니다.`,
        },
        { status: 429 }
      );
    }
  }

  if (actor.kind === "guest" ? !isGeminiConfigured() : !isAnyAiConfigured()) {
    return NextResponse.json(
      { error: "AI API 키가 서버에 설정되지 않았습니다." },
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

  const isGuest = actor.kind === "guest";
  const modelOverride = isGuest
    ? "gemini-3.5-flash-lite"
    : typeof payload.model === "string" &&
        ALLOWED_APP_BUILDER_MODELS.includes(payload.model)
      ? payload.model
      : undefined;

  if (
    !isGuest &&
    modelOverride?.startsWith("provider:openai") &&
    !isProviderConfigured("openai")
  ) {
    return NextResponse.json(
      {
        error:
          "유료 ChatGPT 개발 AI를 사용하려면 서버 .env.local에 OPENAI_API_KEY를 설정하고 재시작해 주세요.",
      },
      { status: 400 }
    );
  }

  if (actor.kind === "guest") {
    recordGuestUsage(actor.guestId, actor.ipHash, "build_app");
  }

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
  const actor = await getWorkspaceActor();
  if (!actor || actor.kind !== "ceo") {
    return NextResponse.json(
      {
        error:
          "공개 웹 주소 배포는 대표자 로그인 후 사용할 수 있습니다. 게스트 모드에서는 라이브 프리뷰와 HTML 저장을 이용해 주세요.",
      },
      { status: 403 }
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
