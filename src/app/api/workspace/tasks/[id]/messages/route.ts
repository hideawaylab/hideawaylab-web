import { NextResponse } from "next/server";
import { getCeoSession } from "@/lib/auth";
import { getTaskWithLogs, type AgentRoleName } from "@/lib/db";
import {
  ALLOWED_LEADER_MODELS,
  FOLLOWUP_AGENTS,
  isGeminiConfigured,
  sendProjectFollowUp,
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

  const modelOverride =
    typeof payload.model === "string" &&
    (ALLOWED_LEADER_MODELS as readonly string[]).includes(payload.model)
      ? payload.model
      : undefined;

  try {
    const result = await sendProjectFollowUp({
      taskId: id,
      content,
      targetAgent,
      modelOverride,
      teamDiscussion: payload.teamDiscussion === true,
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
