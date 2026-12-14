import { NextResponse } from "next/server";
import { getWorkspaceActor } from "@/lib/auth";
import {
  createTask,
  deleteTasksScoped,
  getGuestDailyUsage,
  listTasksWithLogs,
  recordGuestUsage,
  TASK_CATEGORIES,
  type LeaderModelId,
  type PipelineType,
  type ProjectType,
  type TaskCategory,
  type TaskMode,
  type WorkerModelId,
} from "@/lib/db";
import {
  ALLOWED_LEADER_MODELS,
  ALLOWED_MODES,
  ALLOWED_PROJECT_TYPES,
  ALLOWED_WORKER_MODELS,
  isAnyAiConfigured,
  isGeminiConfigured,
  runTaskOrchestration,
  type UploadedAttachment,
} from "@/lib/ai-orchestrator";
import { isProviderConfigured } from "@/lib/ai-providers";

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;
const MAX_TEXT_FILE_CHARS = 18000;

const ALLOWED_BINARY_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "application/pdf",
]);

const ALLOWED_TEXT_MIMES = new Set([
  "text/plain",
  "text/markdown",
  "text/csv",
  "application/json",
]);

function isTextFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return (
    lower.endsWith(".txt") ||
    lower.endsWith(".md") ||
    lower.endsWith(".csv") ||
    lower.endsWith(".json")
  );
}

function parseUrlList(raw: string): string[] {
  return raw
    .split(/[\n,\s]+/)
    .map((u) => u.trim())
    .filter((u) => u.startsWith("http://") || u.startsWith("https://"))
    .slice(0, 2);
}

export async function GET(request: Request) {
  const actor = await getWorkspaceActor();
  if (!actor) {
    return NextResponse.json(
      { error: "로그인이 필요하거나 게스트 체험 모드를 시작해 주세요." },
      { status: 401 }
    );
  }

  const { searchParams } = new URL(request.url);
  const pipelineParam = searchParams.get("pipeline");
  const pipelineType: PipelineType | undefined =
    pipelineParam === "app" || pipelineParam === "youtube"
      ? pipelineParam
      : undefined;

  const tasks =
    actor.kind === "ceo"
      ? listTasksWithLogs({ ownerType: "ceo", pipelineType })
      : listTasksWithLogs({ guestSessionId: actor.guestId, pipelineType });

  const guestQuota =
    actor.kind === "guest"
      ? getGuestDailyUsage(actor.guestId, actor.ipHash)
      : null;

  return NextResponse.json({
    tasks,
    actor: actor.kind,
    guestQuota,
    hasApiKey: isGeminiConfigured(),
  });
}

export async function POST(request: Request) {
  const actor = await getWorkspaceActor();
  if (!actor) {
    return NextResponse.json(
      { error: "대표자 로그인 또는 게스트 체험 시작이 필요합니다." },
      { status: 401 }
    );
  }

  if (actor.kind === "guest") {
    const quota = getGuestDailyUsage(actor.guestId, actor.ipHash);
    if (quota.remaining <= 0) {
      return NextResponse.json(
        {
          error: `게스트 일일 무료 체험 한도(${quota.limit}회)를 모두 사용했습니다. 내일 다시 이용해 주시거나 대표자 계정으로 로그인해 주세요.`,
          guestQuota: quota,
        },
        { status: 429 }
      );
    }
  }

  let rawDirective = "";
  let rawProjectType = "";
  let rawCategory = "";
  let rawMode = "";
  let rawLeaderModel = "";
  let rawWorkerModel = "";
  let rawMaxRounds: unknown = 2;
  let rawCrossCheck: unknown = true;
  let referenceUrls: string[] = [];
  let attachment: UploadedAttachment | null = null;

  const contentType = request.headers.get("content-type") ?? "";

  try {
    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      rawDirective = String(formData.get("directive") ?? "");
      rawProjectType = String(formData.get("projectType") ?? "");
      rawCategory = String(formData.get("category") ?? "");
      rawMode = String(formData.get("mode") ?? "");
      rawLeaderModel = String(formData.get("leaderModel") ?? "");
      rawWorkerModel = String(formData.get("workerModel") ?? "");
      rawMaxRounds = formData.get("maxReviewRounds");
      const ccVal = formData.get("crossCheck");
      rawCrossCheck = ccVal === null ? true : String(ccVal) !== "false";
      referenceUrls = parseUrlList(String(formData.get("referenceUrls") ?? ""));

      const fileEntry = formData.get("attachment");
      if (fileEntry instanceof File && fileEntry.size > 0) {
        if (fileEntry.size > MAX_FILE_SIZE_BYTES) {
          return NextResponse.json(
            { error: "첨부 파일은 최대 5MB까지만 업로드할 수 있습니다." },
            { status: 400 }
          );
        }

        const mime = fileEntry.type.toLowerCase();
        const fileName = fileEntry.name || "attachment";

        if (ALLOWED_BINARY_MIMES.has(mime)) {
          const buffer = Buffer.from(await fileEntry.arrayBuffer());
          attachment = {
            name: fileName,
            mimeType: mime,
            base64Data: buffer.toString("base64"),
            sizeBytes: fileEntry.size,
          };
        } else if (ALLOWED_TEXT_MIMES.has(mime) || isTextFileName(fileName)) {
          const text = await fileEntry.text();
          attachment = {
            name: fileName,
            mimeType: mime || "text/plain",
            textContent: text.slice(0, MAX_TEXT_FILE_CHARS),
            sizeBytes: fileEntry.size,
          };
        } else {
          return NextResponse.json(
            {
              error:
                "지원하는 첨부 파일 형식은 PNG, JPG, WEBP, GIF, PDF, TXT, MD, CSV, JSON입니다.",
            },
            { status: 400 }
          );
        }
      }
    } else {
      const payload = (await request.json()) as {
        directive?: unknown;
        projectType?: unknown;
        category?: unknown;
        mode?: unknown;
        leaderModel?: unknown;
        workerModel?: unknown;
        maxReviewRounds?: unknown;
        crossCheck?: unknown;
        referenceUrls?: unknown;
      };
      rawDirective =
        typeof payload.directive === "string" ? payload.directive : "";
      rawProjectType =
        typeof payload.projectType === "string" ? payload.projectType : "";
      rawCategory =
        typeof payload.category === "string" ? payload.category : "";
      rawMode = typeof payload.mode === "string" ? payload.mode : "";
      rawLeaderModel =
        typeof payload.leaderModel === "string" ? payload.leaderModel : "";
      rawWorkerModel =
        typeof payload.workerModel === "string" ? payload.workerModel : "";
      rawMaxRounds = payload.maxReviewRounds;
      rawCrossCheck = payload.crossCheck !== false;
      if (Array.isArray(payload.referenceUrls)) {
        referenceUrls = payload.referenceUrls
          .filter((u): u is string => typeof u === "string")
          .map((u) => u.trim())
          .filter((u) => u.startsWith("http://") || u.startsWith("https://"))
          .slice(0, 2);
      } else if (typeof payload.referenceUrls === "string") {
        referenceUrls = parseUrlList(payload.referenceUrls);
      }
    }
  } catch {
    return NextResponse.json(
      { error: "요청 데이터를 처리할 수 없습니다." },
      { status: 400 }
    );
  }

  const directive = rawDirective.trim();
  if (directive.length < 3 || directive.length > 2000) {
    return NextResponse.json(
      { error: "업무 지시는 3자 이상 2,000자 이하로 입력해 주세요." },
      { status: 400 }
    );
  }

  const projectType: ProjectType = ALLOWED_PROJECT_TYPES.includes(
    rawProjectType as ProjectType
  )
    ? (rawProjectType as ProjectType)
    : "general";

  const defaultCategory: TaskCategory =
    projectType === "youtube"
      ? "유튜브 · 영상 제작"
      : projectType === "general"
        ? "일반 질문 · 리서치"
        : "앱 · 서비스 개발";
  const category: TaskCategory = TASK_CATEGORIES.includes(
    rawCategory as TaskCategory
  )
    ? (rawCategory as TaskCategory)
    : defaultCategory;

  const isGuest = actor.kind === "guest";

  // Guest mode always runs lightweight free tier models and fast single-round orchestration.
  const mode: TaskMode = isGuest
    ? "fast"
    : ALLOWED_MODES.includes(rawMode as TaskMode)
      ? (rawMode as TaskMode)
      : "fast";

  const leaderModel: LeaderModelId = isGuest
    ? "gemini-3.5-flash-lite"
    : ALLOWED_LEADER_MODELS.includes(rawLeaderModel as LeaderModelId)
      ? (rawLeaderModel as LeaderModelId)
      : "gemini-4-hydrogen";

  const workerModel: WorkerModelId = isGuest
    ? "gemini-3.5-flash-lite"
    : ALLOWED_WORKER_MODELS.includes(rawWorkerModel as WorkerModelId)
      ? (rawWorkerModel as WorkerModelId)
      : "gemini-3.5-flash-lite";

  const parsedRounds = Number(rawMaxRounds);
  const maxReviewRounds = isGuest
    ? 1
    : Number.isInteger(parsedRounds) && parsedRounds >= 1 && parsedRounds <= 3
      ? parsedRounds
      : 2;

  const wantsOpenAi =
    leaderModel.startsWith("provider:openai") ||
    workerModel.startsWith("provider:openai");

  if (!isGuest && wantsOpenAi && !isProviderConfigured("openai")) {
    return NextResponse.json(
      {
        error:
          "유료 ChatGPT 모드를 사용하려면 오라클 서버 .env.local에 OPENAI_API_KEY를 설정하고 서버를 재시작해 주세요.",
      },
      { status: 400 }
    );
  }

  if (isGuest ? !isGeminiConfigured() : !isAnyAiConfigured()) {
    return NextResponse.json(
      {
        error:
          "오라클 서버 .env.local에 GEMINI_API_KEY가 아직 설정되지 않았습니다.",
      },
      { status: 503 }
    );
  }

  if (actor.kind === "guest") {
    recordGuestUsage(actor.guestId, actor.ipHash, "create_task");
  }

  const pipelineType: PipelineType =
    projectType === "youtube" ? "youtube" : "app";

  const created = createTask({
    directive,
    projectType,
    pipelineType,
    ownerType: actor.kind,
    guestSessionId: actor.kind === "guest" ? actor.guestId : null,
    category,
    mode,
    leaderModel,
    workerModel,
    maxReviewRounds,
    referenceUrls,
    attachmentName: attachment?.name ?? null,
    attachmentMime: attachment?.mimeType ?? null,
  });

  const completed = await runTaskOrchestration(created.id, {
    attachment,
    referenceUrls,
    crossCheck: !isGuest && Boolean(rawCrossCheck),
  });

  const guestQuota =
    actor.kind === "guest"
      ? getGuestDailyUsage(actor.guestId, actor.ipHash)
      : null;

  return NextResponse.json({ task: completed, guestQuota }, { status: 201 });
}

export async function DELETE(request: Request) {
  const actor = await getWorkspaceActor();
  if (!actor) {
    return NextResponse.json(
      { error: "로그인이 필요합니다." },
      { status: 401 }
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

  const ids = Array.isArray((body as { ids?: unknown })?.ids)
    ? ((body as { ids: unknown[] }).ids.filter(
        (v): v is string => typeof v === "string"
      ) as string[])
    : [];

  if (ids.length === 0) {
    return NextResponse.json(
      { error: "삭제할 프로젝트를 선택해 주세요." },
      { status: 400 }
    );
  }

  const deletedCount = deleteTasksScoped(
    ids,
    actor.kind === "ceo"
      ? { ownerType: "ceo" }
      : { ownerType: "guest", guestSessionId: actor.guestId }
  );

  return NextResponse.json({ ok: true, deletedCount });
}
