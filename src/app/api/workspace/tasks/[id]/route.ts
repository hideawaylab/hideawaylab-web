import { NextResponse } from "next/server";
import { canActorAccessTask, getWorkspaceActor } from "@/lib/auth";
import {
  addAgentLog,
  deleteTask,
  getGuestDailyUsage,
  getProjectDetail,
  getTaskWithLogs,
  recordGuestUsage,
  updateTask,
} from "@/lib/db";
import {
  isAnyAiConfigured,
  isGeminiConfigured,
  reviseTaskWithFeedback,
  runGuidedDebateRound,
  runTaskOrchestration,
} from "@/lib/ai-orchestrator";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const actor = await getWorkspaceActor();
  if (!actor) {
    return NextResponse.json(
      { error: "대표자 로그인 또는 게스트 체험 시작이 필요합니다." },
      { status: 401 }
    );
  }

  const { id } = await context.params;
  const detail = getProjectDetail(id);
  if (!detail || !canActorAccessTask(actor, detail.task)) {
    return NextResponse.json(
      { error: "해당 프로젝트를 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  return NextResponse.json(detail);
}

export async function PATCH(request: Request, context: RouteContext) {
  const actor = await getWorkspaceActor();
  if (!actor) {
    return NextResponse.json(
      { error: "대표자 로그인 또는 게스트 체험 시작이 필요합니다." },
      { status: 401 }
    );
  }

  const { id } = await context.params;
  const existing = getTaskWithLogs(id);
  if (!existing || !canActorAccessTask(actor, existing)) {
    return NextResponse.json(
      { error: "해당 업무를 찾을 수 없습니다." },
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
    feedback?: unknown;
    note?: unknown;
  };

  if (payload.action === "approve") {
    const note =
      typeof payload.note === "string" && payload.note.trim()
        ? payload.note.trim()
        : existing.status === "회의 소집"
          ? "긴급 회의 검토 후 현재 수준으로 대표자 최종 승인 완료"
          : "대표자 최종 승인 완료";

    addAgentLog({
      taskId: id,
      agentRole: "대표자",
      stepTitle: "최종 승인",
      content: note,
    });

    const updated = updateTask(id, {
      status: "완료",
      ceoFeedback: note,
      meetingAgenda: null,
      errorMessage: null,
    });

    return NextResponse.json({ task: updated });
  }

  if (payload.action === "debate") {
    const feedback =
      typeof payload.feedback === "string" ? payload.feedback.trim() : "";
    if (feedback.length < 2 || feedback.length > 1500) {
      return NextResponse.json(
        { error: "추가 토론 가이드라인은 2자 이상 1,500자 이하로 입력해 주세요." },
        { status: 400 }
      );
    }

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
          { error: `게스트 일일 무료 체험 한도(${quota.limit}회)를 모두 사용했습니다.` },
          { status: 429 }
        );
      }
      recordGuestUsage(actor.guestId, actor.ipHash, "debate");
    }

    const updated = await runGuidedDebateRound(id, feedback);
    return NextResponse.json({ task: updated });
  }

  if (payload.action === "revise") {
    const feedback =
      typeof payload.feedback === "string" ? payload.feedback.trim() : "";
    if (feedback.length < 2 || feedback.length > 1500) {
      return NextResponse.json(
        { error: "수정 지시는 2자 이상 1,500자 이하로 입력해 주세요." },
        { status: 400 }
      );
    }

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
          { error: `게스트 일일 무료 체험 한도(${quota.limit}회)를 모두 사용했습니다.` },
          { status: 429 }
        );
      }
      recordGuestUsage(actor.guestId, actor.ipHash, "revise");
    }

    const revised = await reviseTaskWithFeedback(id, feedback);
    return NextResponse.json({ task: revised });
  }

  if (payload.action === "retry") {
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
          { error: `게스트 일일 무료 체험 한도(${quota.limit}회)를 모두 사용했습니다.` },
          { status: 429 }
        );
      }
      recordGuestUsage(actor.guestId, actor.ipHash, "retry");
    }

    updateTask(id, { status: "진행 중", errorMessage: null });
    const retried = await runTaskOrchestration(id);
    return NextResponse.json({ task: retried });
  }

  return NextResponse.json(
    { error: "지원하지 않는 작업 요청입니다." },
    { status: 400 }
  );
}

export async function DELETE(_request: Request, context: RouteContext) {
  const actor = await getWorkspaceActor();
  if (!actor) {
    return NextResponse.json(
      { error: "로그인이 필요합니다." },
      { status: 401 }
    );
  }

  const { id } = await context.params;
  const existing = getTaskWithLogs(id);
  if (!existing || !canActorAccessTask(actor, existing)) {
    return NextResponse.json(
      { error: "해당 업무를 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  const deleted = deleteTask(id);
  if (!deleted) {
    return NextResponse.json(
      { error: "해당 업무를 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  return NextResponse.json({ ok: true });
}
