import { NextResponse } from "next/server";
import { canActorAccessTask, getWorkspaceActor } from "@/lib/auth";
import {
  getGuestDailyUsage,
  getProjectMessage,
  getTaskWithLogs,
  recordGuestUsage,
  updateProjectMessageProposal,
} from "@/lib/db";
import {
  ALLOWED_APP_BUILDER_MODELS,
  approveMessageAppUpdate,
  isAnyAiConfigured,
  isGeminiConfigured,
} from "@/lib/ai-orchestrator";
import { isProviderConfigured } from "@/lib/ai-providers";

interface RouteContext {
  params: Promise<{ id: string; messageId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const actor = await getWorkspaceActor();
  if (!actor) {
    return NextResponse.json(
      { error: "대표자 로그인 또는 게스트 체험 시작이 필요합니다." },
      { status: 401 }
    );
  }

  const { id, messageId: rawMessageId } = await context.params;
  const task = getTaskWithLogs(id);
  if (!task || !canActorAccessTask(actor, task)) {
    return NextResponse.json(
      { error: "해당 프로젝트를 찾을 수 없습니다." },
      { status: 404 }
    );
  }
  const messageId = Number(rawMessageId);
  if (!Number.isInteger(messageId) || messageId <= 0) {
    return NextResponse.json(
      { error: "올바르지 않은 메시지 ID입니다." },
      { status: 400 }
    );
  }

  const existing = getProjectMessage(messageId, id);
  if (!existing || !existing.proposal) {
    return NextResponse.json(
      { error: "해당 업데이트 제안을 찾을 수 없습니다." },
      { status: 404 }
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
    action?: unknown;
    publishImmediately?: unknown;
    model?: unknown;
  };

  if (payload.action === "dismiss") {
    const updatedMessage = updateProjectMessageProposal({
      messageId,
      taskId: id,
      status: "dismissed",
    });
    return NextResponse.json({ updatedMessage });
  }

  if (payload.action === "approve") {
    if (actor.kind === "guest" ? !isGeminiConfigured() : !isAnyAiConfigured()) {
      return NextResponse.json(
        { error: "AI API 키가 서버에 설정되지 않았습니다." },
        { status: 503 }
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
      recordGuestUsage(actor.guestId, actor.ipHash, "approve_update");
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

    try {
      const result = await approveMessageAppUpdate({
        taskId: id,
        messageId,
        publishImmediately: isGuest ? false : payload.publishImmediately === true,
        modelOverride,
      });
      return NextResponse.json(result);
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : "업데이트 적용 중 오류가 발생했습니다.";
      return NextResponse.json({ error: msg }, { status: 500 });
    }
  }

  return NextResponse.json(
    { error: "지원하지 않는 요청입니다." },
    { status: 400 }
  );
}
