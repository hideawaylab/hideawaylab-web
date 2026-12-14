import { NextResponse } from "next/server";
import { canActorAccessTask, getWorkspaceActor } from "@/lib/auth";
import {
  getGuestDailyUsage,
  getTaskWithLogs,
  recordGuestUsage,
  type AgentRoleName,
} from "@/lib/db";
import {
  ALLOWED_LEADER_MODELS,
  FOLLOWUP_AGENTS,
  isAnyAiConfigured,
  isGeminiConfigured,
  sendProjectFollowUp,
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
    content?: unknown;
    targetAgent?: unknown;
    model?: unknown;
    teamDiscussion?: unknown;
  };

  const content =
    typeof payload.content === "string" ? payload.content.trim() : "";
  if (content.length < 2 || content.length > 2500) {
    return NextResponse.json(
      { error: "추가 요청 내용은 2자 이상 2,500자 이하로 입력해 주세요." },
      { status: 400 }
    );
  }

  const targetAgent: AgentRoleName = FOLLOWUP_AGENTS.includes(
    payload.targetAgent as AgentRoleName
  )
    ? (payload.targetAgent as AgentRoleName)
    : "총괄 PM AI";

  const isGuest = actor.kind === "guest";
  const modelOverride = isGuest
    ? "gemini-3.5-flash-lite"
    : typeof payload.model === "string" &&
        (ALLOWED_LEADER_MODELS as readonly string[]).includes(payload.model)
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
          "유료 ChatGPT 모델을 사용하려면 서버 .env.local에 OPENAI_API_KEY를 설정하고 재시작해 주세요.",
      },
      { status: 400 }
    );
  }

  if (actor.kind === "guest") {
    recordGuestUsage(actor.guestId, actor.ipHash, "chat");
  }

  try {
    const result = await sendProjectFollowUp({
      taskId: id,
      content,
      targetAgent,
      modelOverride,
      teamDiscussion: isGuest ? false : payload.teamDiscussion === true,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    const msg =
      error instanceof Error
        ? error.message
        : "후속 답변 생성 중 오류가 발생했습니다.";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
