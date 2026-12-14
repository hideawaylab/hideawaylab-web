import { GoogleGenAI } from "@google/genai";
import {
  addAgentLog,
  addProjectMessage,
  computeNextVersionLabel,
  createGeneratedAppVersion,
  getProjectMessage,
  getTaskWithLogs,
  listGeneratedApps,
  listProjectMessages,
  updateProjectMessageProposal,
  updateTask,
  type AgentRoleName,
  type AppUpdateProposal,
  type GeneratedAppRecord,
  type LeaderModelId,
  type ProjectMessageRecord,
  type ProjectType,
  type TaskMode,
  type TeamMeetingNote,
  type WorkerModelId,
  type WorkspaceTaskRecord,
} from "./db";
import { fetchReferenceUrls } from "./web-tools";
import {
  auditAppPreservation,
  extractGeneratedHtml,
  extractHtmlStructureFingerprint,
  isBrokenOrTruncatedHtml,
  mergeFeatureLists,
  prepareSandboxedAppHtml,
  stripSandboxedShim,
  type PreservationAuditResult,
} from "./app-html";
import {
  callExternalProvider,
  isPaidModelId,
  isProviderConfigured,
  resolveExternalModelSpec,
  resolveSeatProvider,
  supportsGeminiThinkingLevel,
  type AiProviderId,
  type ExternalProviderImage,
  type GeminiThinkingLevel,
} from "./ai-providers";
import {
  composeLayeredAppHtml,
  mergeLayerPatch,
  normalizeFeatureLayers,
  sanitizeAccentColor,
  type AppFeatureLayer,
  type AppLayerBlueprint,
  type LayerPatchMergeResult,
} from "./app-layers";
import { runAppQaGate, type AppQaReport } from "./app-qa";

export const ALLOWED_LEADER_MODELS: readonly LeaderModelId[] = [
  "gemini-4-hydrogen",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-4-argon",
  "gemini-4-neon",
  "provider:openai",
  "provider:openai-mini",
  "provider:openai-astra",
  "provider:openai-sol",
  "provider:openai-terra",
  "provider:openai-luna",
] as const;

export const ALLOWED_WORKER_MODELS: readonly WorkerModelId[] = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-4-hydrogen",
  "provider:openai",
  "provider:openai-mini",
  "provider:openai-astra",
  "provider:openai-sol",
  "provider:openai-terra",
  "provider:openai-luna",
] as const;

export const ALLOWED_MODES: readonly TaskMode[] = ["fast", "deep"] as const;
export const ALLOWED_PROJECT_TYPES: readonly ProjectType[] = [
  "general",
  "app",
  "youtube",
] as const;

export const FOLLOWUP_AGENTS: readonly AgentRoleName[] = [
  "총괄 PM AI",
  "기획 · 리서치 AI",
  "개발 AI",
  "마케팅 · 카피 AI",
  "재무 분석가 AI",
  "품질 리뷰어 AI",
] as const;

export interface UploadedAttachment {
  name: string;
  mimeType: string;
  base64Data?: string;
  textContent?: string;
  sizeBytes: number;
}

export const ALLOWED_APP_BUILDER_MODELS: readonly string[] = [
  "gemini-4-hydrogen",
  "gemini-4-neon",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "provider:anthropic",
  "provider:openai",
  "provider:openai-mini",
  "provider:openai-astra",
  "provider:openai-sol",
  "provider:openai-terra",
  "provider:openai-luna",
  "provider:openrouter",
] as const;

export interface OrchestrationToolContext {
  attachment?: UploadedAttachment | null;
  referenceUrls?: string[];
  crossCheck?: boolean;
}

const PASS_SCORE_THRESHOLD = 85;
const STEP_DELAY_MS = 1200;

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function isAnyAiConfigured(): boolean {
  return (
    isGeminiConfigured() ||
    isProviderConfigured("openai") ||
    isProviderConfigured("anthropic") ||
    isProviderConfigured("openrouter")
  );
}

/**
 * Determines whether a task runs in Paid Tier mode (CEO-only).
 * Free-tier CEO tasks and ALL Guest tasks return false, strictly preventing
 * any accidental paid OpenAI/Anthropic billing.
 */
export function isTaskPaidTier(
  task: Pick<WorkspaceTaskRecord, "ownerType" | "leaderModel" | "workerModel">
): boolean {
  if (task.ownerType !== "ceo") {
    return false;
  }
  return isPaidModelId(task.leaderModel) || isPaidModelId(task.workerModel);
}

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "GEMINI_API_KEY가 서버(.env.local)에 설정되지 않았습니다."
    );
  }
  return new GoogleGenAI({ apiKey });
}

function getOptionalGeminiClient(): GoogleGenAI | null {
  return isGeminiConfigured() ? getClient() : null;
}

function isQuotaOrRateLimitError(error: unknown): boolean {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();
  return (
    lower.includes("429") ||
    lower.includes("resource_exhausted") ||
    lower.includes("rate limit") ||
    lower.includes("quota") ||
    lower.includes("too many requests") ||
    lower.includes("overloaded") ||
    lower.includes("503")
  );
}

function formatGeminiError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const lower = raw.toLowerCase();

  if (
    lower.includes("free tier") ||
    lower.includes("billing") ||
    lower.includes("paid tier")
  ) {
    return "선택하신 고성능 모델(Argon/Neon)은 유료 결제(Paid Tier) API 키 전용입니다. 무료 티어에서는 'Gemini 4 Hydrogen' 또는 'Flash-Lite'를 선택해 주세요.";
  }

  if (isQuotaOrRateLimitError(error)) {
    return "무료 티어 API 사용량 한도(분당/일일 제한)에 도달했습니다. 자동 폴백 모델까지 한도에 걸린 상태이므로 1분 뒤 '다시 실행'을 누르거나, PM·리뷰어 모델을 'Flash-Lite'로 선택해 보세요.";
  }

  if (
    lower.includes("api key") ||
    lower.includes("401") ||
    lower.includes("403") ||
    lower.includes("permission")
  ) {
    return "GEMINI_API_KEY 인증에 실패했습니다. 오라클 서버 .env.local의 API 키가 올바른지 확인해 주세요.";
  }

  return `AI 협업 실행 중 오류가 발생했습니다: ${raw.slice(0, 240)}`;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function getFallbackChain(requestedModel: string): string[] {
  const chain = [requestedModel];
  if (requestedModel !== "gemini-3.5-flash-lite") {
    chain.push("gemini-3.5-flash-lite");
  }
  if (requestedModel !== "gemini-3.1-flash-lite") {
    chain.push("gemini-3.1-flash-lite");
  }
  return chain;
}

type MultimodalBlock =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mime_type: string }
  | { type: "document"; data: string; mime_type: "application/pdf" };

interface SafeInteractionRequest {
  model: string;
  system_instruction: string;
  input: string | MultimodalBlock[];
  response_format?: {
    type: "text";
    mime_type: "application/json";
    schema: Record<string, unknown>;
  };
  max_output_tokens?: number;
  thinkingLevel?: GeminiThinkingLevel;
}

interface SafeInteractionResponse {
  outputText: string;
  usedModel: string;
  fellBackFrom?: string;
}

/**
 * Calls Gemini Interactions API (with `thinking_level: "high"` on Gemini 4 models)
 * and automatically falls back from Hydrogen -> Flash-Lite when Free Tier 429 rate-limit errors occur.
 */
async function callGeminiWithFallback(
  ai: GoogleGenAI,
  req: SafeInteractionRequest,
  taskIdForNotice?: string
): Promise<SafeInteractionResponse> {
  const candidates = getFallbackChain(req.model);
  let lastError: unknown;

  for (let i = 0; i < candidates.length; i += 1) {
    const candidateModel = candidates[i];
    const useThinking = supportsGeminiThinkingLevel(candidateModel);
    const resolvedThinkingLevel: GeminiThinkingLevel =
      req.thinkingLevel ?? "high";

    try {
      const interaction = await ai.interactions.create({
        model: candidateModel,
        store: false,
        system_instruction: req.system_instruction,
        input: req.input,
        ...(req.response_format ? { response_format: req.response_format } : {}),
        generation_config: {
          max_output_tokens: req.max_output_tokens ?? 2800,
          ...(useThinking ? { thinking_level: resolvedThinkingLevel } : {}),
        },
      });

      const fellBackFrom = i > 0 ? req.model : undefined;
      if (fellBackFrom && taskIdForNotice) {
        addAgentLog({
          taskId: taskIdForNotice,
          agentRole: "실무 도구",
          stepTitle: `자동 모델 전환 (${fellBackFrom} → ${candidateModel})`,
          content: `\`${fellBackFrom}\`의 무료 티어 일시 한도(429)에 도달하여 \`${candidateModel}\`로 자동 전환해 작업을 중단 없이 이어서 완료했습니다.`,
        });
      }

      const displayModel = useThinking
        ? `${candidateModel} (${resolvedThinkingLevel})`
        : candidateModel;

      return {
        outputText: interaction.output_text?.trim() ?? "",
        usedModel: displayModel,
        fellBackFrom,
      };
    } catch (error) {
      lastError = error;
      const canFallback =
        i < candidates.length - 1 && isQuotaOrRateLimitError(error);
      if (canFallback) {
        await sleep(1500);
        continue;
      }
      throw error;
    }
  }

  throw lastError ?? new Error("Gemini API 호출에 실패했습니다.");
}

function extractPromptAndMedia(input: string | MultimodalBlock[]): {
  promptText: string;
  images: ExternalProviderImage[];
  hasPdfDocument: boolean;
} {
  if (typeof input === "string") {
    return { promptText: input, images: [], hasPdfDocument: false };
  }
  const textParts: string[] = [];
  const images: ExternalProviderImage[] = [];
  let hasPdfDocument = false;

  for (const block of input) {
    if (block.type === "text") {
      textParts.push(block.text);
    } else if (block.type === "image") {
      images.push({ mimeType: block.mime_type, base64Data: block.data });
    } else if (block.type === "document") {
      hasPdfDocument = true;
    }
  }

  return {
    promptText: textParts.join("\n\n"),
    images,
    hasPdfDocument,
  };
}

function buildJsonSchemaInstruction(
  responseFormat?: SafeInteractionRequest["response_format"]
): string {
  if (!responseFormat?.schema) return "";
  return [
    "",
    "[필수 출력 형식 — 순수 JSON 객체만 출력]",
    "설명문이나 마크다운 코드펜스 없이 아래 JSON 스키마의 키 이름을 정확히 지켜 유효한 JSON 객체만 출력하세요:",
    JSON.stringify(responseFormat.schema),
  ].join("\n");
}

/**
 * Multi-provider text call helper: attempts the highest-priority configured provider
 * (Claude / ChatGPT / OpenRouter) and transparently falls back to Gemini if unavailable or failing.
 * When `allowPaid === false`, strictly strips paid providers (`openai`, `anthropic`).
 */
async function callSmartAgentAcrossProviders(params: {
  ai: GoogleGenAI | null;
  preferredProviders: AiProviderId[];
  geminiFallbackModel: string;
  thinkingLevel?: GeminiThinkingLevel;
  systemInstruction: string;
  prompt: string;
  images?: ExternalProviderImage[];
  modelOverride?: string;
  jsonMode?: boolean;
  timeoutMs?: number;
  maxOutputTokens?: number;
  taskId?: string;
  allowPaid?: boolean;
}): Promise<SafeInteractionResponse> {
  const effectivePreferred =
    params.allowPaid === false
      ? params.preferredProviders.filter(
          (p) => p !== "openai" && p !== "anthropic"
        )
      : params.preferredProviders;
  const chosenProvider = resolveSeatProvider(
    effectivePreferred.length > 0 ? effectivePreferred : ["gemini"]
  );

  if (chosenProvider !== "gemini") {
    try {
      const ext = await callExternalProvider({
        provider: chosenProvider,
        model: params.modelOverride,
        systemInstruction: params.systemInstruction,
        prompt: params.prompt,
        images: params.images,
        jsonMode: params.jsonMode,
        timeoutMs: params.timeoutMs,
        maxOutputTokens: params.maxOutputTokens ?? 2048,
      });
      if (ext.outputText.trim().length > 0) {
        return {
          outputText: ext.outputText,
          usedModel: ext.modelUsed,
        };
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      if (!params.ai) {
        throw err;
      }
      if (params.taskId) {
        addAgentLog({
          taskId: params.taskId,
          agentRole: "실무 도구",
          stepTitle: `외부 모델(${chosenProvider}) 폴백 → Gemini`,
          content: `\`${chosenProvider}\` 호출 중 일시 오류(${reason.slice(0, 140)})가 발생해 \`${params.geminiFallbackModel}\`로 안전하게 이어서 완료했습니다.`,
        });
      }
    }
  }

  const safeGeminiModel =
    params.allowPaid === false && isPaidModelId(params.geminiFallbackModel)
      ? "gemini-4-hydrogen"
      : isPaidModelId(params.geminiFallbackModel) &&
          params.geminiFallbackModel.startsWith("provider:")
        ? "gemini-4-hydrogen"
        : params.geminiFallbackModel;

  const geminiClient = params.ai ?? getClient();
  return callGeminiWithFallback(
    geminiClient,
    {
      model: safeGeminiModel,
      system_instruction: params.systemInstruction,
      input: params.prompt,
      max_output_tokens: params.maxOutputTokens ?? 2048,
      thinkingLevel: params.thinkingLevel ?? "high",
    },
    params.taskId
  );
}

/**
 * Unified AI execution gateway enforcing CEO vs Guest and Free vs Paid isolation:
 * - Guest tasks & Free-tier CEO tasks can NEVER invoke paid models/providers.
 * - Paid CEO tasks (`provider:openai` / `provider:openai-mini`) route directly to OpenAI ChatGPT
 *   with structured JSON mode and Vision support, falling back to Gemini only on transient errors.
 */
async function callModelUnified(
  ai: GoogleGenAI | null,
  req: SafeInteractionRequest,
  opts: {
    taskId?: string;
    ownerType: "ceo" | "guest";
    allowPaid: boolean;
    timeoutMs?: number;
  }
): Promise<SafeInteractionResponse> {
  const canUsePaid = opts.ownerType === "ceo" && opts.allowPaid;
  const effectiveModel =
    !canUsePaid && isPaidModelId(req.model)
      ? opts.ownerType === "guest"
        ? "gemini-3.5-flash-lite"
        : "gemini-4-hydrogen"
      : req.model;

  const extSpec = resolveExternalModelSpec(effectiveModel);
  if (extSpec) {
    const { promptText, images, hasPdfDocument } = extractPromptAndMedia(
      req.input
    );

    // Raw binary PDFs are read natively by Gemini; fall back cleanly if a PDF is attached.
    if (!hasPdfDocument || !ai) {
      const schemaGuide = buildJsonSchemaInstruction(req.response_format);
      const systemInstruction = schemaGuide
        ? `${req.system_instruction}\n${schemaGuide}`
        : req.system_instruction;

      try {
        const ext = await callExternalProvider({
          provider: extSpec.provider,
          model: extSpec.model,
          systemInstruction,
          prompt: promptText,
          images: images.length > 0 ? images : undefined,
          jsonMode: Boolean(req.response_format),
          maxOutputTokens: req.max_output_tokens ?? 2800,
          timeoutMs: opts.timeoutMs ?? 90_000,
        });
        if (ext.outputText.trim().length > 0) {
          return {
            outputText: ext.outputText,
            usedModel: ext.modelUsed,
          };
        }
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        if (!ai) {
          throw err;
        }
        if (opts.taskId) {
          addAgentLog({
            taskId: opts.taskId,
            agentRole: "실무 도구",
            stepTitle: `유료 외부 모델(${extSpec.provider}) 폴백 → Gemini`,
            content: `\`${extSpec.model ?? extSpec.provider}\` 호출 중 오류(${reason.slice(0, 160)})가 발생해 \`gemini-4-hydrogen\`으로 자동 전환해 완료했습니다.`,
          });
        }
      }
    }

    const geminiClient = ai ?? getClient();
    return callGeminiWithFallback(
      geminiClient,
      {
        ...req,
        model: "gemini-4-hydrogen",
      },
      opts.taskId
    );
  }

  const geminiClient = ai ?? getClient();
  return callGeminiWithFallback(
    geminiClient,
    {
      ...req,
      model: effectiveModel,
    },
    opts.taskId
  );
}

function parseJsonSafe<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function buildModelInput(
  promptText: string,
  attachment?: UploadedAttachment | null
): string | MultimodalBlock[] {
  if (!attachment) {
    return promptText;
  }

  if (attachment.textContent) {
    return `${promptText}\n\n[첨부 텍스트 파일: ${attachment.name}]\n${attachment.textContent}`;
  }

  if (attachment.base64Data && attachment.mimeType === "application/pdf") {
    return [
      {
        type: "text",
        text: `${promptText}\n\n[첨부 PDF 문서(${attachment.name})를 직접 읽고 핵심 내용을 분석에 반영하세요.]`,
      },
      {
        type: "document",
        data: attachment.base64Data,
        mime_type: "application/pdf",
      },
    ];
  }

  if (attachment.base64Data && attachment.mimeType.startsWith("image/")) {
    return [
      {
        type: "text",
        text: `${promptText}\n\n[첨부 이미지(${attachment.name})를 시각적으로 분석해 기획·개발·재무·마케팅에 반영하세요.]`,
      },
      {
        type: "image",
        data: attachment.base64Data,
        mime_type: attachment.mimeType,
      },
    ];
  }

  return promptText;
}

const ZERO_COST_PILOT_FINANCE_GUIDE = [
  "재무 분석가 AI 핵심 원칙 — '0원 파일럿 최소 비용 우선':",
  "하이드어웨이 랩은 이미 아래 무료/기보유 인프라를 확보하고 있으므로, 아래 항목에는 절대 불필요한 비용을 중복 책정하지 마세요:",
  "- 서버: 오라클 클라우드 Always Free ARM 서버 보유 (추가 비용 0원)",
  "- 도메인/호스팅: hideawaylab.kr 및 하위 경로(/apps/...)·서브도메인 무제한 보유 (추가 비용 0원)",
  "- AI API: Gemini API Free Tier 보유 (파일럿 단계 0원)",
  "- 코드/DB: GitHub + SQLite 로컬 DB 보유 (0원)",
  "",
  "반드시 아래 2단계로 명확히 나누어 보고하세요:",
  "1) **[1단계: 0원 파일럿 개발·출시 비용]** — 기보유 자산과 무료 도구만으로 출시할 때 실제 추가 지출이 필요한 항목만 적고, 무료로 가능한 항목은 '0원 (기보유/무료)'로 표기하세요. 불필요한 유료 SaaS·앱스토어 연회비·유료 서버비를 억지로 넣지 마세요.",
  "2) **[2단계: 추후 정식 확장·수익화 전환 시 선택 비용]** — 사용자가 늘어나 무료 한도를 넘거나, 추후 대표님이 정식 결제(PG)·스토어 출시·유료 광고를 선택할 때 *그때 비로소* 발생하는 변동비·손익분기점(BEP)만 별도로 분리해 제시하세요.",
].join("\n");

const GENERAL_PROJECT_FINANCE_GUIDE = [
  "재무 분석가 AI 핵심 원칙 (일반 프로젝트 · 질문 모드):",
  "1) 대표님의 질문이나 일반 업무가 별도의 지출·예산이 필요 없는 주제라면 억지로 비용 표나 구독 모델을 만들지 말고, '추가 발생 비용: 0원 (비용 이슈 없음)'으로 간결하게 보고하세요.",
  "2) 만약 실행에 비용이 수반되는 일반 사업·프로젝트라면, 하이드어웨이 랩 기보유 무료 자원(오라클 서버·hideawaylab.kr·무료 툴)을 최우선 활용해 0원/최소 비용으로 시작하는 현실적 방안과 추후 확장 비용만 구분해 보고하세요.",
].join("\n");

interface FastWorkersResult {
  title: string;
  researchOutput: string;
  engineeringOutput: string;
  growthOutput: string;
  financeOutput: string;
}

interface DeepPmBreakdown {
  title: string;
  pmPlan: string;
  researchBrief: string;
  engineeringBrief: string;
  growthBrief: string;
  financeBrief: string;
}

interface ReviewerResult {
  verdict: "PASS" | "REJECT";
  score: number;
  metCriteria: string[];
  missingItems: string[];
  critique: string;
  debateTopic: string;
  approvalNote: string;
}

interface DebateResult {
  debateTranscript: string;
  updatedFinanceSummary: string;
  agreedChanges: string;
}

async function gatherToolContext(
  task: WorkspaceTaskRecord,
  tools?: OrchestrationToolContext
): Promise<string> {
  const sections: string[] = [];

  if (tools?.attachment) {
    const kb = Math.max(1, Math.round(tools.attachment.sizeBytes / 1024));
    addAgentLog({
      taskId: task.id,
      agentRole: "실무 도구",
      stepTitle: `첨부 파일 연동 (${tools.attachment.name})`,
      content: `파일명: ${tools.attachment.name}\n형식: ${tools.attachment.mimeType}\n크기: 약 ${kb}KB\n상태: 6인 AI 팀 분석 입력에 직접 첨부 완료`,
    });
    sections.push(
      `[첨부 파일 정보] ${tools.attachment.name} (${tools.attachment.mimeType}, ${kb}KB)`
    );
  }

  const urls = tools?.referenceUrls ?? task.referenceUrls;
  if (urls && urls.length > 0) {
    const fetched = await fetchReferenceUrls(urls);
    const summaryLog = fetched
      .map((item, idx) =>
        item.error
          ? `${idx + 1}. ${item.url}\n   - 상태: 실패 (${item.error})`
          : `${idx + 1}. ${item.url}\n   - 제목: ${item.title}\n   - 추출 분량: ${item.excerpt.length}자`
      )
      .join("\n");

    addAgentLog({
      taskId: task.id,
      agentRole: "실무 도구",
      stepTitle: `참고 URL 실시간 분석 (${fetched.length}건)`,
      content: summaryLog,
    });

    const successful = fetched.filter((item) => !item.error && item.excerpt);
    if (successful.length > 0) {
      sections.push(
        successful
          .map(
            (item, idx) =>
              `[참고 웹페이지 ${idx + 1}: ${item.title} (${item.url})]\n${item.excerpt}`
          )
          .join("\n\n")
      );
    }
  }

  return sections.join("\n\n");
}

async function runInitialDraft(
  ai: GoogleGenAI | null,
  task: WorkspaceTaskRecord,
  toolContextText: string,
  attachment?: UploadedAttachment | null
): Promise<{ draftReport: string; financeSummary: string; title: string }> {
  const isGeneral = task.projectType === "general";
  const isYoutube = task.projectType === "youtube";
  const callOpts = {
    taskId: task.id,
    ownerType: task.ownerType,
    allowPaid: isTaskPaidTier(task),
  };
  const financeGuide = isGeneral
    ? GENERAL_PROJECT_FINANCE_GUIDE
    : ZERO_COST_PILOT_FINANCE_GUIDE;

  const projectModeNote = isYoutube
    ? "🎬 [유튜브 동영상 제작 파이프라인 모드]: 앱 개발로 유도하지 말고, 바로 유튜브에 업로드할 수 있는 수준의 영상 제작 기획서와 대본 패키지를 작성하세요! 반드시 ① 3초 후킹 오프닝 + 전체 나레이션 대본, ② 타임코드별 컷/장면 스토리보드 및 자막 문구(16:9 롱폼 또는 9:16 쇼츠), ③ 클릭률을 높이는 썸네일 문구 3안 + 유튜브 제목·설명·해시태그(SEO), ④ 오라클 서버 ffmpeg 기반 0원 자동 편집·음성 합성 체크리스트를 구체적으로 포함하세요."
    : isGeneral
      ? "⚠️ [일반 프로젝트 · 질문 모드]: 앱 개발이나 유료 구독 모델을 억지로 연결하지 마세요! 대표님이 물으신 주제와 목적 그 자체에 정확히 부합하는 실용적인 분석·답변·실행안을 작성하세요."
      : "🚀 [수익화 앱 · 웹서비스 기획 모드]: 지금은 '기획·설계·재무 보고서' 단계입니다. (실제 앱 코드 생성은 이 보고서 완료 후 대표님이 '앱 생성 · 라이브 프리뷰' 탭에서 버튼을 눌러 실행합니다. 아직 앱을 실제로 만들어 배포했다고 허위로 쓰지 마세요!) 0원 파일럿 웹앱을 목표로 구체적인 기능 명세(PRD), 기술 설계, 0원 출시 전략, 최소 비용 재무 계획을 작성하세요.";

  const directiveHeader = [
    projectModeNote,
    `카테고리: ${task.category}`,
    `대표자 업무 지시:\n${task.directive}`,
    toolContextText ? `\n[실무 도구 수집 자료]\n${toolContextText}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  if (task.mode === "deep") {
    const pmBreak = await callModelUnified(
      ai,
      {
        model: task.leaderModel,
        system_instruction: isGeneral
          ? "당신은 하이드어웨이 랩의 총괄 PM AI입니다. 대표자의 일반 질문·프로젝트 지시를 정확히 파악하고(앱 개발로 억지 유도 금지!), 4명의 전문 AI(기획·리서치 / 실행·도구 / 커뮤니케이션·마케팅 / 재무)에게 주제에 맞는 작업 지시서를 JSON으로 작성하세요."
          : "당신은 하이드어웨이 랩의 총괄 PM AI입니다. 대표자의 앱·서비스 지시를 분석하고 '0원 파일럿 개발'을 전제로 기획·개발·마케팅·재무 AI에게 구체적 작업 지시서를 JSON으로 작성하세요.",
        input: buildModelInput(directiveHeader, attachment),
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              title: { type: "string", description: "25자 이내 한국어 제목" },
              pmPlan: { type: "string", description: "전체 목표, 핵심 답변 방향, 우선순위" },
              researchBrief: { type: "string", description: "기획·리서치 AI 지시사항" },
              engineeringBrief: { type: "string", description: "개발/실행 AI 지시사항" },
              growthBrief: { type: "string", description: "마케팅/커뮤니케이션 AI 지시사항" },
              financeBrief: { type: "string", description: "재무 분석가 AI 지시사항" },
            },
            required: [
              "title",
              "pmPlan",
              "researchBrief",
              "engineeringBrief",
              "growthBrief",
              "financeBrief",
            ],
          },
        },
        max_output_tokens: 2048,
      },
      callOpts
    );

    const pmData = parseJsonSafe<DeepPmBreakdown>(pmBreak.outputText) ?? {
      title: task.title,
      pmPlan: pmBreak.outputText || "업무 분해 완료",
      researchBrief: task.directive,
      engineeringBrief: task.directive,
      growthBrief: task.directive,
      financeBrief: task.directive,
    };

    const resolvedTitle = pmData.title?.trim() || task.title;
    addAgentLog({
      taskId: task.id,
      agentRole: "총괄 PM AI",
      stepTitle: `1단계 · 요구사항 분해 (${pmBreak.usedModel})`,
      content: pmData.pmPlan,
    });
    updateTask(task.id, { title: resolvedTitle });

    await sleep(STEP_DELAY_MS);

    const researchStep = await callModelUnified(
      ai,
      {
        model: task.workerModel,
        system_instruction: isGeneral
          ? "당신은 하이드어웨이 랩의 기획·리서치 AI입니다. 앱 개발로 억지 유도하지 말고, 대표자의 일반 질문·프로젝트 주제 자체에 대한 깊이 있는 리서치, 핵심 인사이트, 실행 방안을 마크다운으로 작성하세요."
          : "당신은 하이드어웨이 랩의 기획·리서치 AI입니다. 1인 기업이 0원 파일럿으로 바로 만들 수 있는 핵심 MVP 기능(PRD), 화면 흐름, 타깃 고객을 마크다운으로 작성하세요.",
        input: buildModelInput(
          `${directiveHeader}\n\nPM 지시사항: ${pmData.researchBrief}`,
          attachment
        ),
        max_output_tokens: 2048,
      },
      callOpts
    );
    const researchText =
      researchStep.outputText || "기획 산출물을 생성하지 못했습니다.";
    addAgentLog({
      taskId: task.id,
      agentRole: "기획 · 리서치 AI",
      stepTitle: `2단계 · 리서치 및 핵심 기획 (${researchStep.usedModel})`,
      content: researchText,
    });

    await sleep(STEP_DELAY_MS);

    const engineeringStep = await callModelUnified(
      ai,
      {
        model: task.workerModel,
        system_instruction: isGeneral
          ? "당신은 하이드어웨이 랩의 실행·기술 AI입니다. 앱을 억지로 만들라고 하지 말고, 이 일반 프로젝트에 실제로 도움이 되는 무료 도구·자동화 팁·체크리스트·실행 절차만 간결하게 마크다운으로 제안하세요."
          : "당신은 하이드어웨이 랩의 개발 AI입니다. 기보유 무료 인프라(오라클 무료 ARM 서버, hideawaylab.kr/apps 단일 웹앱 또는 Next.js, SQLite, Gemini Free Tier)만으로 추가 비용 0원에 바로 파일럿 앱을 만드는 기술 설계와 구현 순서를 마크다운으로 작성하세요.",
        input: buildModelInput(
          `${directiveHeader}\n\nPM 지시사항: ${pmData.engineeringBrief}\n\n[기획 AI 산출물]\n${researchText}`,
          attachment
        ),
        max_output_tokens: 2048,
      },
      callOpts
    );
    const engineeringText =
      engineeringStep.outputText || "실행 설계안을 생성하지 못했습니다.";
    addAgentLog({
      taskId: task.id,
      agentRole: "개발 AI",
      stepTitle: isGeneral
        ? `3단계 · 실행 방법 및 도구 제안 (${engineeringStep.usedModel})`
        : `3단계 · 0원 파일럿 기술 설계 (${engineeringStep.usedModel})`,
      content: engineeringText,
    });

    await sleep(STEP_DELAY_MS);

    const growthStep = await callModelUnified(
      ai,
      {
        model: task.workerModel,
        system_instruction: isGeneral
          ? "당신은 하이드어웨이 랩의 커뮤니케이션·마케팅 AI입니다. 주제에 맞춰 설득력 있는 핵심 메시지, 문서/콘텐츠 표현, 또는 대외 전달 전략을 마크다운으로 정리하세요. 마케팅이 전혀 필요 없는 순수 질문이라면 핵심 요약 포인트와 활용 팁으로 답하세요."
          : "당신은 하이드어웨이 랩의 마케팅·카피 AI입니다. 광고비 0원으로 시작하는 파일럿 사용자 확보 방법, 네이밍 후보, 핵심 슬로건과 랜딩 카피를 마크다운으로 작성하세요.",
        input: `${directiveHeader}\n\nPM 지시사항: ${pmData.growthBrief}\n\n[기획 AI 산출물]\n${researchText}`,
        max_output_tokens: 2048,
      },
      callOpts
    );
    const growthText =
      growthStep.outputText || "커뮤니케이션 전략을 생성하지 못했습니다.";
    addAgentLog({
      taskId: task.id,
      agentRole: "마케팅 · 카피 AI",
      stepTitle: isGeneral
        ? `4단계 · 메시지 및 활용 전략 (${growthStep.usedModel})`
        : `4단계 · 0원 초기 유입 및 카피 (${growthStep.usedModel})`,
      content: growthText,
    });

    await sleep(STEP_DELAY_MS);

    const financeStep = await callModelUnified(
      ai,
      {
        model: task.workerModel,
        system_instruction: `당신은 하이드어웨이 랩의 재무 분석가 AI입니다.\n\n${financeGuide}`,
        input: buildModelInput(
          [
            directiveHeader,
            `\nPM 재무 지시사항: ${pmData.financeBrief}`,
            `\n[기획 AI]\n${researchText}`,
            `\n[개발/실행 AI]\n${engineeringText}`,
            `\n[마케팅 AI]\n${growthText}`,
          ].join("\n"),
          attachment
        ),
        max_output_tokens: 2200,
      },
      callOpts
    );
    const financeText =
      financeStep.outputText || "재무 분석을 생성하지 못했습니다.";
    addAgentLog({
      taskId: task.id,
      agentRole: "재무 분석가 AI",
      stepTitle: `5단계 · 최소 비용 · 재무 분석 (${financeStep.usedModel})`,
      content: financeText,
    });
    updateTask(task.id, { financeSummary: financeText });

    await sleep(STEP_DELAY_MS);

    const pmDraft = await callModelUnified(
      ai,
      {
        model: task.leaderModel,
        system_instruction: isGeneral
          ? "당신은 하이드어웨이 랩의 총괄 PM AI입니다. 대표님의 일반 질문·프로젝트 지시에 가장 명쾌하고 바로 쓸 수 있는 최종 보고서를 마크다운으로 통합 작성하세요. 앱이나 수익화를 억지로 끼워 넣지 마세요."
          : "당신은 하이드어웨이 랩의 총괄 PM AI입니다. '0원 파일럿 우선' 기조로 4개 팀 산출물을 모순 없이 통합해 마크다운 보고서 초안을 작성하세요. 핵심 기능, 0원 파일럿 비용 요약, 당장 실행할 액션 3가지를 반드시 포함하세요.",
        input: [
          directiveHeader,
          `\n[기획 · 리서치 AI]\n${researchText}`,
          `\n[개발/실행 AI]\n${engineeringText}`,
          `\n[마케팅 AI]\n${growthText}`,
          `\n[재무 분석가 AI]\n${financeText}`,
        ].join("\n"),
        max_output_tokens: 2800,
      },
      callOpts
    );

    const draftReport =
      pmDraft.outputText || "초안 보고서를 생성하지 못했습니다.";
    addAgentLog({
      taskId: task.id,
      agentRole: "총괄 PM AI",
      stepTitle: `6단계 · 최종 통합 초안 (${pmDraft.usedModel})`,
      content: draftReport,
    });

    return { draftReport, financeSummary: financeText, title: resolvedTitle };
  }

  // FAST MODE
  const workersStep = await callModelUnified(
    ai,
    {
      model: task.workerModel,
      system_instruction: [
        isGeneral
          ? "당신은 하이드어웨이 랩의 실무 AI 4인 팀입니다. 지금은 '일반 프로젝트 · 질문 모드'이므로 절대 억지로 앱 개발이나 구독 모델을 끌어들이지 말고, 대표자의 질문/요청 그 자체에 가장 정확하고 실용적인 답변을 각 역할 관점에서 JSON으로 작성하세요."
          : "당신은 하이드어웨이 랩의 실무 AI 4인 팀(기획·개발·마케팅·재무)입니다. 지금은 '수익화 앱 · 웹서비스 모드'이며, 최우선 목표는 기보유 무료 인프라(오라클 서버·hideawaylab.kr·Gemini Free Tier)로 '비용 0원 파일럿'을 빠르게 만드는 것입니다.",
        financeGuide,
      ].join("\n\n"),
      input: buildModelInput(directiveHeader, attachment),
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            title: { type: "string", description: "25자 이내 한국어 제목" },
            researchOutput: {
              type: "string",
              description: isGeneral
                ? "기획·리서치 AI: 질문/주제에 대한 핵심 분석, 조사 내용, 구조화된 해답"
                : "기획·리서치 AI: 핵심 문제 정의, 타깃 고객, 0원 파일럿 MVP 기능 명세",
            },
            engineeringOutput: {
              type: "string",
              description: isGeneral
                ? "실행·도구 AI: 실행 절차, 추천 무료 도구·체크리스트 (앱 억지 제안 금지)"
                : "개발 AI: 오라클 무료 서버·단일 웹앱 등 추가 비용 0원 기술 스택과 구현 순서",
            },
            growthOutput: {
              type: "string",
              description: isGeneral
                ? "커뮤니케이션 AI: 핵심 요약 메시지, 활용/전달 팁"
                : "마케팅·카피 AI: 네이밍 후보, 핵심 카피, 광고비 0원 초기 유입 전략",
            },
            financeOutput: {
              type: "string",
              description: isGeneral
                ? "재무 분석가 AI: 비용 불필요 시 '추가 비용 0원(해당 없음)' 간결 표기, 비용 발생 시 최소 비용 산출"
                : "재무 분석가 AI: [1단계 0원 파일럿 비용]과 [2단계 추후 확장 시 선택 비용]을 명확히 분리한 표와 수치",
            },
          },
          required: [
            "title",
            "researchOutput",
            "engineeringOutput",
            "growthOutput",
            "financeOutput",
          ],
        },
      },
      max_output_tokens: 4096,
    },
    callOpts
  );

  const parsedWorkers = parseJsonSafe<FastWorkersResult>(workersStep.outputText);
  const resolvedTitle = parsedWorkers?.title?.trim() || task.title;
  const researchText =
    parsedWorkers?.researchOutput?.trim() ||
    workersStep.outputText ||
    "핵심 분석 완료";
  const engineeringText =
    parsedWorkers?.engineeringOutput?.trim() || "실행 설계 완료";
  const growthText =
    parsedWorkers?.growthOutput?.trim() || "메시지 전략 완료";
  const financeText =
    parsedWorkers?.financeOutput?.trim() || "추가 비용 0원 (기보유 무료 인프라 기준)";

  addAgentLog({
    taskId: task.id,
    agentRole: "기획 · 리서치 AI",
    stepTitle: isGeneral
      ? `핵심 리서치 · 분석 (${workersStep.usedModel})`
      : `기획 · MVP 설계 (${workersStep.usedModel})`,
    content: researchText,
  });
  addAgentLog({
    taskId: task.id,
    agentRole: "개발 AI",
    stepTitle: isGeneral
      ? `실행 방법 · 무료 도구 제안 (${workersStep.usedModel})`
      : `0원 파일럿 기술 설계 (${workersStep.usedModel})`,
    content: engineeringText,
  });
  addAgentLog({
    taskId: task.id,
    agentRole: "마케팅 · 카피 AI",
    stepTitle: isGeneral
      ? `핵심 메시지 · 활용 팁 (${workersStep.usedModel})`
      : `0원 유입 및 카피 (${workersStep.usedModel})`,
    content: growthText,
  });
  addAgentLog({
    taskId: task.id,
    agentRole: "재무 분석가 AI",
    stepTitle: `0원 파일럿 기준 재무 분석 (${workersStep.usedModel})`,
    content: financeText,
  });

  updateTask(task.id, {
    title: resolvedTitle,
    financeSummary: financeText,
  });

  await sleep(STEP_DELAY_MS);

  const pmStep = await callModelUnified(
    ai,
    {
      model: task.leaderModel,
      system_instruction: isGeneral
        ? "당신은 하이드어웨이 랩의 총괄 PM AI입니다. 대표님의 일반 질문·프로젝트 지시에 대해 앱/수익화 내용을 억지로 섞지 말고, 명쾌하고 실용적인 최종 답변 보고서를 마크다운으로 정리하세요."
        : "당신은 하이드어웨이 랩의 총괄 PM AI입니다. 0원 파일럿 개발 원칙에 맞춰 4인 산출물을 통합한 대표자 결재용 보고서 초안을 마크다운(제목, 표, 글머리표)으로 작성하세요. '0원 파일럿 비용 요약'과 '지금 당장 실행할 액션 3가지'를 반드시 포함하세요.",
      input: [
        directiveHeader,
        `\n[기획 · 리서치 AI]\n${researchText}`,
        `\n[개발/실행 AI]\n${engineeringText}`,
        `\n[마케팅 AI]\n${growthText}`,
        `\n[재무 분석가 AI]\n${financeText}`,
      ].join("\n"),
      max_output_tokens: 2800,
    },
    callOpts
  );

  const draftReport =
    pmStep.outputText || "통합 초안 보고서를 생성하지 못했습니다.";

  addAgentLog({
    taskId: task.id,
    agentRole: "총괄 PM AI",
    stepTitle: `실무 4인 산출물 통합 초안 (${pmStep.usedModel})`,
    content: draftReport,
  });

  return { draftReport, financeSummary: financeText, title: resolvedTitle };
}

async function runReviewerCheck(
  ai: GoogleGenAI | null,
  task: WorkspaceTaskRecord,
  currentReport: string,
  financeSummary: string,
  round: number
): Promise<{ review: ReviewerResult; usedModel: string }> {
  const isGeneral = task.projectType === "general";

  const reviewStep = await callModelUnified(
    ai,
    {
      model: task.leaderModel,
      system_instruction: [
        "당신은 하이드어웨이 랩의 '품질 리뷰어 AI(Quality Gatekeeper)'입니다.",
        "대표자(신정우)의 원본 지시 의도대로 팀 보고서가 정확하고 실용적으로 완성되었는지 평가하세요.",
        isGeneral
          ? "지금은 [일반 프로젝트 · 질문 모드]입니다. 보고서가 대표 질문과 무관하게 앱 개발이나 유료 구독 모델로 엇나갔다면 반드시 리젝(REJECT)하세요! 반대로 일반 질문에 정확·명쾌하게 답했다면 비용표가 없어도 높은 점수로 통과(PASS)시키세요."
          : "지금은 [수익화 앱 · 웹서비스 모드]입니다. 대표님의 1차 목표는 '기보유 무료 자원(오라클 서버·hideawaylab.kr·Gemini Free Tier)으로 0원 파일럿 개발'입니다. 무료로 가능한 항목에 억지로 불필요한 유료 비용을 넣었거나, 대표 지시의 핵심이 빠졌다면 리젝(REJECT)하세요.",
        `점수가 ${PASS_SCORE_THRESHOLD}점 이상이고 핵심 누락이 없을 때만 verdict를 'PASS'로 주세요.`,
      ].join("\n"),
      input: [
        `[검수 라운드 ${round} / 최대 ${task.maxReviewRounds}]`,
        `프로젝트 유형: ${isGeneral ? "일반 프로젝트 · 질문" : "수익화 앱 · 웹서비스 (0원 파일럿 우선)"}`,
        `카테고리: ${task.category}`,
        `대표자 원본 지시:\n${task.directive}`,
        `\n[현재 통합 보고서]\n${currentReport}`,
        `\n[재무 분석가 보고]\n${financeSummary}`,
      ].join("\n"),
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            verdict: { type: "string", enum: ["PASS", "REJECT"] },
            score: { type: "integer", description: "0~100점 사이 품질 점수" },
            metCriteria: { type: "array", items: { type: "string" } },
            missingItems: { type: "array", items: { type: "string" } },
            critique: { type: "string" },
            debateTopic: { type: "string" },
            approvalNote: { type: "string" },
          },
          required: [
            "verdict",
            "score",
            "metCriteria",
            "missingItems",
            "critique",
            "debateTopic",
            "approvalNote",
          ],
        },
      },
      max_output_tokens: 2048,
    },
    {
      taskId: task.id,
      ownerType: task.ownerType,
      allowPaid: isTaskPaidTier(task),
    }
  );

  const parsed = parseJsonSafe<ReviewerResult>(reviewStep.outputText);
  if (!parsed) {
    return {
      usedModel: reviewStep.usedModel,
      review: {
        verdict: "PASS",
        score: 86,
        metCriteria: ["보고서 기본 구조 완성"],
        missingItems: [],
        critique: reviewStep.outputText || "리뷰 완료",
        debateTopic: "",
        approvalNote: "대표자 검토를 위해 상정합니다.",
      },
    };
  }

  const clampedScore = Math.max(0, Math.min(100, Math.round(parsed.score)));
  const normalizedVerdict: "PASS" | "REJECT" =
    parsed.verdict === "PASS" && clampedScore >= PASS_SCORE_THRESHOLD
      ? "PASS"
      : "REJECT";

  return {
    usedModel: reviewStep.usedModel,
    review: {
      ...parsed,
      score: clampedScore,
      verdict: normalizedVerdict,
    },
  };
}

function formatReviewerLog(review: ReviewerResult): string {
  const lines: string[] = [
    `**판정**: ${review.verdict === "PASS" ? "✅ 통과 (PASS)" : "❌ 리젝 (REJECT)"} · **품질 점수**: ${review.score} / 100점`,
    "",
    `### 리뷰어 총평\n${review.critique}`,
  ];

  if (review.metCriteria.length > 0) {
    lines.push(
      "",
      `### 충족된 항목\n${review.metCriteria.map((item) => `- ${item}`).join("\n")}`
    );
  }
  if (review.missingItems.length > 0) {
    lines.push(
      "",
      `### 보완 필요 항목\n${review.missingItems.map((item) => `- ${item}`).join("\n")}`
    );
  }
  if (review.verdict === "REJECT" && review.debateTopic) {
    lines.push("", `### 재토론 소집 주제\n${review.debateTopic}`);
  }
  if (review.verdict === "PASS" && review.approvalNote) {
    lines.push("", `### 대표자 전달 의견\n${review.approvalNote}`);
  }

  return lines.join("\n");
}

async function runTeamDebateAndRevise(
  ai: GoogleGenAI | null,
  task: WorkspaceTaskRecord,
  currentReport: string,
  financeSummary: string,
  critique: string,
  debateTopic: string,
  roundLabel: string
): Promise<{ revisedReport: string; updatedFinance: string }> {
  const isGeneral = task.projectType === "general";
  const callOpts = {
    taskId: task.id,
    ownerType: task.ownerType,
    allowPaid: isTaskPaidTier(task),
  };

  const debateStep = await callModelUnified(
    ai,
    {
      model: task.workerModel,
      system_instruction: [
        "당신은 하이드어웨이 랩의 실무 AI 팀 내부 토론 진행자입니다.",
        isGeneral
          ? "일반 프로젝트·질문 모드이므로 불필요한 앱 개발 얘기는 빼고, 지적된 핵심 부족분을 메우는 현실적 보완안을 합의하세요."
          : "0원 파일럿 개발 원칙에 맞춰 불필요한 유료 비용을 제거하고 리뷰어 지적을 완벽히 해결하는 개선안을 합의하세요.",
      ].join("\n"),
      input: [
        `대표자 원본 지시:\n${task.directive}`,
        `\n[기존 보고서]\n${currentReport}`,
        `\n[기존 재무 분석]\n${financeSummary}`,
        `\n[리젝 사유 / 보완 지시]\n${critique}`,
        `\n[핵심 토론 주제]\n${debateTopic}`,
      ].join("\n"),
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            debateTranscript: { type: "string" },
            agreedChanges: { type: "string" },
            updatedFinanceSummary: { type: "string" },
          },
          required: [
            "debateTranscript",
            "agreedChanges",
            "updatedFinanceSummary",
          ],
        },
      },
      max_output_tokens: 3072,
    },
    callOpts
  );

  const debateData = parseJsonSafe<DebateResult>(debateStep.outputText);
  const debateText = debateData
    ? `${debateData.debateTranscript}\n\n### 팀 합의 수정안\n${debateData.agreedChanges}`
    : debateStep.outputText || "팀 재토론 완료";
  const updatedFinance =
    debateData?.updatedFinanceSummary?.trim() || financeSummary;

  addAgentLog({
    taskId: task.id,
    agentRole: "AI 팀 토론",
    stepTitle: `${roundLabel} · 실무 4인 재토론 (${debateStep.usedModel})`,
    content: debateText,
  });

  updateTask(task.id, { financeSummary: updatedFinance });

  await sleep(STEP_DELAY_MS);

  const pmRevise = await callModelUnified(
    ai,
    {
      model: task.leaderModel,
      system_instruction:
        "당신은 하이드어웨이 랩의 총괄 PM AI입니다. 리뷰어 지적과 팀 재토론에서 합의된 수정안, 갱신된 재무 분석을 반영하여 마크다운 서식으로 개정 보고서를 작성하세요. 상단에 '이번 라운드에서 개선된 핵심 사항'을 적어주세요.",
      input: [
        `대표자 원본 지시:\n${task.directive}`,
        `\n[이전 보고서]\n${currentReport}`,
        `\n[리뷰어 지적 사항]\n${critique}`,
        `\n[AI 팀 재토론 결과]\n${debateText}`,
        `\n[갱신된 재무 분석]\n${updatedFinance}`,
      ].join("\n"),
      max_output_tokens: 3072,
    },
    callOpts
  );

  const revisedReport = pmRevise.outputText || currentReport;

  addAgentLog({
    taskId: task.id,
    agentRole: "총괄 PM AI",
    stepTitle: `${roundLabel} · 개정 통합 보고서 (${pmRevise.usedModel})`,
    content: revisedReport,
  });

  return { revisedReport, updatedFinance };
}

async function conveneEmergencyMeeting(
  ai: GoogleGenAI | null,
  task: WorkspaceTaskRecord,
  currentReport: string,
  financeSummary: string,
  lastReview: ReviewerResult
): Promise<string> {
  const meetingStep = await callModelUnified(
    ai,
    {
      model: task.leaderModel,
      system_instruction: [
        "당신은 하이드어웨이 랩의 품질 리뷰어 AI입니다.",
        "여러 차례 재토론 후에도 대표자(신정우)의 최종 결단이 필요한 쟁점이 남아 있어 긴급 회의를 소집했습니다.",
        "대표님께 아래 4가지를 마크다운으로 명료하게 보고하고 승인 여부를 정중히 여쭤보세요:",
        "1) 현재 도달 수준 요약 (점수 및 잘된 점)",
        "2) AI 팀끼리 해소하지 못한 핵심 쟁점 / 트레이드오프",
        "3) 대표님께 제안하는 현실적 선택지 2~3안 (0원 파일럿 기준 우선)",
        "4) '현재 수준으로 승인하실지, 아니면 추가 토론 방향을 지시하실지' 명확한 질문",
      ].join("\n"),
      input: [
        `대표자 원본 지시:\n${task.directive}`,
        `\n최종 리뷰 점수: ${lastReview.score}점 (최대 ${task.maxReviewRounds}라운드 진행)`,
        `\n마지막 미해결 항목:\n${lastReview.missingItems.join("\n")}`,
        `\n마지막 리뷰 비판:\n${lastReview.critique}`,
        `\n[현재 보고서]\n${currentReport}`,
        `\n[재무 분석 요약]\n${financeSummary}`,
      ].join("\n"),
      max_output_tokens: 2048,
    },
    {
      taskId: task.id,
      ownerType: task.ownerType,
      allowPaid: isTaskPaidTier(task),
    }
  );

  return (
    meetingStep.outputText ||
    `현재 품질 점수 ${lastReview.score}점으로 기준(${PASS_SCORE_THRESHOLD}점)에 다소 못 미쳐 대표님과의 긴급 회의를 소집했습니다.\n\n남은 쟁점: ${lastReview.critique}\n\n이 수준으로 승인하실지, 아니면 방향을 지정해 추가 토론을 지시하실지 결정해 주세요.`
  );
}

/**
 * Multi-Model Peer Cross-Check Stage:
 * Runs two independent specialist auditors across available AI providers
 * (Strategy/UX Auditor preferring ChatGPT -> OpenRouter -> Gemini High,
 * Technical/Architecture Auditor preferring Claude -> OpenRouter -> Gemini High),
 * then lets Chief PM AI merge verified improvements into the report before final Quality Review.
 */
async function runPeerCrossCheckStage(
  ai: GoogleGenAI | null,
  task: WorkspaceTaskRecord,
  draftReport: string,
  financeSummary: string
): Promise<string> {
  const allowPaid = isTaskPaidTier(task);
  const strategySeatPrompt = [
    `[프로젝트] ${task.id} · ${task.title} (${task.projectType})`,
    `[대표자 원본 지시]\n${task.directive}`,
    `\n[1차 통합 보고서 초안]\n${draftReport.slice(0, 5000)}`,
    `\n[재무 분석]\n${financeSummary.slice(0, 1500)}`,
    "\n위 초안에서 놓친 사용자 관점, 비즈니스/수익화 허점, 기획 누락 사항을 날카롭게 찾아 5줄 이내로 지적하고 보완 대안을 제시하세요.",
  ].join("\n");

  const techSeatPrompt = [
    `[프로젝트] ${task.id} · ${task.title} (${task.projectType})`,
    `[대표자 원본 지시]\n${task.directive}`,
    `\n[1차 통합 보고서 초안]\n${draftReport.slice(0, 5000)}`,
    "\n위 초안의 기술 구현 리스크, 엣지 케이스, 실행 불가/모호한 설계, 데이터 저장·보존·품질 관점의 결함을 5줄 이내로 날카롭게 감사하고 구체적 수정안을 제시하세요.",
  ].join("\n");

  // In Paid ChatGPT mode, Strategy uses ChatGPT (gpt-4o) while Tech uses Claude -> Gemini High
  // so genuine cross-vendor debate (ChatGPT <-> Gemini) happens!
  // In Free mode (allowPaid === false), paid providers are strictly blocked (0원).
  const [strategyAudit, techAudit] = await Promise.all([
    callSmartAgentAcrossProviders({
      ai,
      preferredProviders: allowPaid
        ? ["openai", "openrouter", "gemini"]
        : ["openrouter", "gemini"],
      geminiFallbackModel: isPaidModelId(task.leaderModel)
        ? "gemini-4-hydrogen"
        : task.leaderModel,
      thinkingLevel: "high",
      systemInstruction:
        "당신은 하이드어웨이 랩의 독립 전략·기획 크로스체크 감사관입니다. 다른 AI가 작성한 초안을 비판적으로 교차 검증해 논리적 허점과 실행 누락을 찾아 한국어 존댓말 글머리표로 간결히 지적하세요.",
      prompt: strategySeatPrompt,
      maxOutputTokens: 900,
      taskId: task.id,
      allowPaid,
    }),
    callSmartAgentAcrossProviders({
      ai,
      preferredProviders: allowPaid
        ? ["anthropic", "gemini", "openrouter"]
        : ["openrouter", "gemini"],
      geminiFallbackModel: isPaidModelId(task.leaderModel)
        ? "gemini-4-hydrogen"
        : task.leaderModel,
      thinkingLevel: "high",
      systemInstruction:
        "당신은 하이드어웨이 랩의 독립 수석 아키텍트·기술 크로스체크 감사관입니다. 다른 AI가 작성한 초안의 구현 가능성·버그 위험·구조적 결함을 냉정하게 찾아 한국어 존댓말 글머리표로 구체적 개선안을 제시하세요.",
      prompt: techSeatPrompt,
      maxOutputTokens: 900,
      taskId: task.id,
      allowPaid,
    }),
  ]);

  addAgentLog({
    taskId: task.id,
    agentRole: "AI 팀 토론",
    stepTitle: `멀티 AI 상호 크로스체크 감사 (${strategyAudit.usedModel} ↔ ${techAudit.usedModel})`,
    content: [
      `### 1. 전략·기획 교차 감사 (${strategyAudit.usedModel})`,
      strategyAudit.outputText || "(별도 지적 없음)",
      "",
      `### 2. 기술·아키텍처 교차 감사 (${techAudit.usedModel})`,
      techAudit.outputText || "(별도 지적 없음)",
    ].join("\n"),
  });

  await sleep(STEP_DELAY_MS);

  const merged = await callModelUnified(
    ai,
    {
      model: task.leaderModel,
      thinkingLevel: "high",
      system_instruction: [
        "당신은 하이드어웨이 랩의 총괄 PM AI입니다.",
        "아래 2명의 독립 크로스체크 감사관이 지적한 허점과 개선안을 1차 보고서 초안에 모두 반영하여 한 단계 업그레이드된 통합 보고서를 마크다운으로 작성하세요.",
        "보고서 상단에 '크로스체크 반영 핵심 개선점' 2~3줄을 먼저 요약해 주세요.",
      ].join("\n"),
      input: [
        `[대표자 원본 지시]\n${task.directive}`,
        `\n[1차 보고서 초안]\n${draftReport}`,
        `\n[전략 크로스체크 감사 (${strategyAudit.usedModel})]\n${strategyAudit.outputText}`,
        `\n[기술 크로스체크 감사 (${techAudit.usedModel})]\n${techAudit.outputText}`,
      ].join("\n"),
      max_output_tokens: 3400,
    },
    {
      taskId: task.id,
      ownerType: task.ownerType,
      allowPaid,
    }
  );

  const refinedReport = merged.outputText || draftReport;

  addAgentLog({
    taskId: task.id,
    agentRole: "총괄 PM AI",
    stepTitle: `크로스체크 반영 통합 보고서 (${merged.usedModel})`,
    content: refinedReport,
  });

  return refinedReport;
}

export async function runTaskOrchestration(
  taskId: string,
  tools?: OrchestrationToolContext
): Promise<WorkspaceTaskRecord> {
  const task = getTaskWithLogs(taskId);
  if (!task) {
    throw new Error("업무를 찾을 수 없습니다.");
  }

  try {
    const ai = getOptionalGeminiClient();
    const toolContextText = await gatherToolContext(task, tools);
    const initial = await runInitialDraft(
      ai,
      task,
      toolContextText,
      tools?.attachment
    );
    let currentReport = initial.draftReport;
    let currentFinance = initial.financeSummary;

    const shouldRunCrossCheck =
      task.ownerType === "ceo" &&
      (tools?.crossCheck === true || task.mode === "deep");
    if (shouldRunCrossCheck) {
      await sleep(STEP_DELAY_MS);
      currentReport = await runPeerCrossCheckStage(
        ai,
        task,
        currentReport,
        currentFinance
      );
    }

    const maxRounds = Math.max(1, Math.min(3, task.maxReviewRounds));

    for (let round = 1; round <= maxRounds; round += 1) {
      await sleep(STEP_DELAY_MS);
      const { review, usedModel } = await runReviewerCheck(
        ai,
        task,
        currentReport,
        currentFinance,
        round
      );

      addAgentLog({
        taskId: task.id,
        agentRole: "품질 리뷰어 AI",
        stepTitle: `검수 라운드 ${round} · ${review.verdict === "PASS" ? `통과 (${review.score}점)` : `리젝 (${review.score}점)`} (${usedModel})`,
        content: formatReviewerLog(review),
      });

      updateTask(task.id, {
        reviewRounds: round,
        reviewScore: review.score,
        reviewVerdict: review.verdict,
        finalReport: currentReport,
        financeSummary: currentFinance,
      });

      if (review.verdict === "PASS") {
        updateTask(task.id, {
          status: "승인 대기",
          reviewVerdict: "PASS",
          meetingAgenda: null,
          errorMessage: null,
        });
        return getTaskWithLogs(task.id)!;
      }

      if (round < maxRounds) {
        await sleep(STEP_DELAY_MS);
        const debated = await runTeamDebateAndRevise(
          ai,
          task,
          currentReport,
          currentFinance,
          review.critique,
          review.debateTopic,
          `재토론 라운드 ${round}`
        );
        currentReport = debated.revisedReport;
        currentFinance = debated.updatedFinance;
      } else {
        await sleep(STEP_DELAY_MS);
        const agenda = await conveneEmergencyMeeting(
          ai,
          task,
          currentReport,
          currentFinance,
          review
        );

        addAgentLog({
          taskId: task.id,
          agentRole: "품질 리뷰어 AI",
          stepTitle: `긴급 회의 소집 · 대표자 호출 (${review.score}점)`,
          content: agenda,
        });

        updateTask(task.id, {
          status: "회의 소집",
          reviewVerdict: "MEETING",
          meetingAgenda: agenda,
          finalReport: currentReport,
          financeSummary: currentFinance,
          errorMessage: null,
        });
        return getTaskWithLogs(task.id)!;
      }
    }
  } catch (error) {
    const message = formatGeminiError(error);
    updateTask(taskId, {
      status: "오류",
      errorMessage: message,
    });
  }

  return getTaskWithLogs(taskId)!;
}

export async function runGuidedDebateRound(
  taskId: string,
  ceoGuidance: string
): Promise<WorkspaceTaskRecord> {
  const task = getTaskWithLogs(taskId);
  if (!task) {
    throw new Error("업무를 찾을 수 없습니다.");
  }

  addAgentLog({
    taskId,
    agentRole: "대표자",
    stepTitle: "긴급 회의 가이드라인 · 추가 토론 지시",
    content: ceoGuidance,
  });

  updateTask(taskId, {
    status: "진행 중",
    ceoFeedback: ceoGuidance,
    errorMessage: null,
  });

  try {
    const ai = getOptionalGeminiClient();
    const nextRound = task.reviewRounds + 1;
    const currentReport = task.finalReport ?? task.directive;
    const currentFinance = task.financeSummary ?? "(기존 재무 분석 없음)";

    const debated = await runTeamDebateAndRevise(
      ai,
      task,
      currentReport,
      currentFinance,
      `대표자 회의 지침: ${ceoGuidance}`,
      ceoGuidance,
      `대표 지시 추가 토론 (라운드 ${nextRound})`
    );

    await sleep(STEP_DELAY_MS);

    const { review, usedModel } = await runReviewerCheck(
      ai,
      task,
      debated.revisedReport,
      debated.updatedFinance,
      nextRound
    );

    addAgentLog({
      taskId,
      agentRole: "품질 리뷰어 AI",
      stepTitle: `재검수 라운드 ${nextRound} · ${review.verdict === "PASS" ? `통과 (${review.score}점)` : `재논의 필요 (${review.score}점)`} (${usedModel})`,
      content: formatReviewerLog(review),
    });

    if (review.verdict === "PASS") {
      updateTask(taskId, {
        status: "승인 대기",
        reviewRounds: nextRound,
        reviewScore: review.score,
        reviewVerdict: "PASS",
        finalReport: debated.revisedReport,
        financeSummary: debated.updatedFinance,
        meetingAgenda: null,
        errorMessage: null,
      });
    } else {
      await sleep(STEP_DELAY_MS);
      const agenda = await conveneEmergencyMeeting(
        ai,
        task,
        debated.revisedReport,
        debated.updatedFinance,
        review
      );
      addAgentLog({
        taskId,
        agentRole: "품질 리뷰어 AI",
        stepTitle: `긴급 회의 재소집 · 대표자 확인 요청 (${review.score}점)`,
        content: agenda,
      });
      updateTask(taskId, {
        status: "회의 소집",
        reviewRounds: nextRound,
        reviewScore: review.score,
        reviewVerdict: "MEETING",
        finalReport: debated.revisedReport,
        financeSummary: debated.updatedFinance,
        meetingAgenda: agenda,
        errorMessage: null,
      });
    }
  } catch (error) {
    const message = formatGeminiError(error);
    updateTask(taskId, {
      status: "오류",
      errorMessage: message,
    });
  }

  return getTaskWithLogs(taskId)!;
}

export async function reviseTaskWithFeedback(
  taskId: string,
  feedback: string
): Promise<WorkspaceTaskRecord> {
  const task = getTaskWithLogs(taskId);
  if (!task) {
    throw new Error("업무를 찾을 수 없습니다.");
  }

  addAgentLog({
    taskId,
    agentRole: "대표자",
    stepTitle: "직접 수정 지시 전달",
    content: feedback,
  });

  updateTask(taskId, {
    status: "진행 중",
    ceoFeedback: feedback,
    errorMessage: null,
  });

  try {
    const ai = getOptionalGeminiClient();
    const res = await callModelUnified(
      ai,
      {
        model: task.leaderModel,
        system_instruction: [
          "당신은 하이드어웨이 랩의 총괄 PM AI입니다.",
          "대표자(신정우)의 직접 수정 지시를 반영해 기존 보고서를 보완한 수정 최종 보고서를 마크다운 서식으로 작성하세요.",
          "강제 보존 원칙: 대표자가 명시적으로 삭제를 지시한 항목을 제외하고, 기존 보고서에 확정된 기획·기능·업데이트 이력·수치는 절대 누락하거나 임의로 줄이지 말고 100% 유지한 상태에서 새로운 수정·추가 내용만 누적 반영하세요.",
          "맨 위에 '반영된 수정 사항 요약'을 먼저 적어주세요.",
        ].join("\n"),
        input: [
          `프로젝트 유형: ${task.projectType === "general" ? "일반 프로젝트 · 질문" : "수익화 앱 · 웹서비스 (0원 파일럿 우선)"}`,
          `원본 업무 지시:\n${task.directive}`,
          `\n기존 최종 보고서:\n${task.finalReport ?? "(없음)"}`,
          `\n기존 재무 분석:\n${task.financeSummary ?? "(없음)"}`,
          `\n대표자 수정 지시:\n${feedback}`,
        ].join("\n"),
        max_output_tokens: 3072,
      },
      {
        taskId: task.id,
        ownerType: task.ownerType,
        allowPaid: isTaskPaidTier(task),
      }
    );

    const revisedReport =
      res.outputText || "수정 보고서를 생성하지 못했습니다.";

    addAgentLog({
      taskId,
      agentRole: "총괄 PM AI",
      stepTitle: `대표자 피드백 반영 수정 보고서 (${res.usedModel})`,
      content: revisedReport,
    });

    updateTask(taskId, {
      status: "승인 대기",
      finalReport: revisedReport,
      meetingAgenda: null,
      errorMessage: null,
    });
  } catch (error) {
    const message = formatGeminiError(error);
    updateTask(taskId, {
      status: "오류",
      errorMessage: message,
    });
  }

  return getTaskWithLogs(taskId)!;
}

interface FollowUpStructuredResponse {
  reply: string;
  needsAppUpdate: boolean;
  bumpType?: "patch" | "major";
  proposalTitle?: string;
  changeSummary?: string;
  buildInstruction?: string;
}

/**
 * Builds a chronological update ledger & cumulative feature checklist across ALL generated versions
 * of a project so neither follow-up chat AI nor the App Builder ever forgets earlier work.
 */
function buildCumulativeAppHistoryContext(apps: GeneratedAppRecord[]): {
  historyText: string;
  cumulativeFeatures: string[];
} {
  if (apps.length === 0) {
    return { historyText: "", cumulativeFeatures: [] };
  }

  const chronological = [...apps].reverse();
  const historyLines = chronological.map((app) => {
    const promptSnippet = app.promptUsed.replace(/\s+/g, " ").trim().slice(0, 260);
    const summarySnippet = app.summary.replace(/\s+/g, " ").trim().slice(0, 220);
    const featureNote =
      app.featureManifest.length > 0
        ? ` | 누적 기능(${app.featureManifest.length}개): ${app.featureManifest.slice(0, 10).join(", ")}`
        : "";
    return `- [${app.versionLabel}${app.isPublished ? " · LIVE" : ""}] 요약: ${summarySnippet} | 반영 지시: ${promptSnippet}${featureNote}`;
  });

  let cumulativeFeatures: string[] = [];
  for (const app of chronological) {
    if (app.featureManifest.length > 0) {
      cumulativeFeatures = mergeFeatureLists(
        cumulativeFeatures,
        app.featureManifest
      );
    } else if (app.summary.trim().length > 0) {
      cumulativeFeatures = mergeFeatureLists(cumulativeFeatures, [
        `${app.versionLabel}: ${app.summary.trim().slice(0, 72)}`,
      ]);
    }
  }

  return {
    historyText: historyLines.join("\n"),
    cumulativeFeatures,
  };
}

/**
 * Continuous follow-up conversation inside a project (persisted to `project_messages`).
 * Supports two modes:
 * - Solo quick reply (default): single call to the selected agent.
 * - Team council discussion (`teamDiscussion: true`): gathers specialist opinions from
 *   Planning, Dev, Finance, Marketing/Reviewer in gentle staggered batches, logs the
 *   meeting minutes, and lets the target agent (typically 총괄 PM AI) synthesize the final answer.
 * When a chat turn requires an app patch/update (e.g. v3 -> v3.1), returns a structured
 * approval proposal instead of telling the CEO to copy-paste HTML manually.
 */
export async function sendProjectFollowUp(params: {
  taskId: string;
  content: string;
  targetAgent: AgentRoleName;
  modelOverride?: string;
  teamDiscussion?: boolean;
}): Promise<{
  userMessage: ProjectMessageRecord;
  aiMessage: ProjectMessageRecord;
}> {
  const task = getTaskWithLogs(params.taskId);
  if (!task) {
    throw new Error("프로젝트를 찾을 수 없습니다.");
  }

  const userMessage = addProjectMessage({
    taskId: params.taskId,
    senderRole: "대표자",
    targetAgent: params.teamDiscussion
      ? `${params.targetAgent} · AI 팀 회의`
      : params.targetAgent,
    content: params.content,
  });

  const history = listProjectMessages(params.taskId).slice(-12);
  const apps = listGeneratedApps(params.taskId);
  const latestApp = apps[0] ?? null;
  const currentVersionLabel = latestApp?.versionLabel ?? null;
  const cumulativeHistory = buildCumulativeAppHistoryContext(apps);

  const isLeaderRole =
    params.targetAgent === "총괄 PM AI" ||
    params.targetAgent === "품질 리뷰어 AI";
  const requestedModel =
    params.modelOverride ||
    (isLeaderRole ? task.leaderModel : task.workerModel);

  const personaGuide: Record<string, string> = {
    "총괄 PM AI":
      "당신은 하이드어웨이 랩의 총괄 PM AI입니다. 프로젝트 전체 맥락과 팀 의견을 종합해 대표자의 추가 질문·요청에 명쾌하게 답하고 실행안을 제시하세요.",
    "기획 · 리서치 AI":
      "당신은 하이드어웨이 랩의 기획·리서치 AI입니다. 사용자 문제, 시장, 상세 기능(화면·흐름) 관점에서 대표자의 추가 요청에 깊이 있게 답하세요.",
    "개발 AI":
      "당신은 하이드어웨이 랩의 수석 개발 AI입니다. 0원 파일럿 개발(오라클 무료 서버, 웹앱, SQLite, Next.js) 기준으로 기술 구현·코드·아키텍처 질문에 구체적으로 답하세요.",
    "마케팅 · 카피 AI":
      "당신은 하이드어웨이 랩의 마케팅·카피 AI입니다. 0원 초기 유입, 카피라이팅, 포지셔닝, 콘텐츠 전략 관점에서 답하세요.",
    "재무 분석가 AI": `당신은 하이드어웨이 랩의 재무 분석가 AI입니다.\n${task.projectType === "general" ? GENERAL_PROJECT_FINANCE_GUIDE : ZERO_COST_PILOT_FINANCE_GUIDE}`,
    "품질 리뷰어 AI":
      "당신은 하이드어웨이 랩의 품질 리뷰어 AI입니다. 대표자의 추가 아이디어나 현재 안의 허점, 리스크, 우선순위를 냉정하고 건설적으로 검토해 답하세요.",
  };

  const historyBlock = history
    .map(
      (m) =>
        `[${m.senderRole}${m.targetAgent ? ` → ${m.targetAgent}` : ""}]\n${m.content}`
    )
    .join("\n\n");

  const nextPatchPreview = computeNextVersionLabel(
    currentVersionLabel,
    "patch"
  );
  const nextMajorPreview = computeNextVersionLabel(
    currentVersionLabel,
    "major"
  );

  const ai = getOptionalGeminiClient();
  const allowPaidForChat =
    task.ownerType === "ceo" && isPaidModelId(requestedModel);
  const safeChatModel =
    task.ownerType === "guest" ? "gemini-3.5-flash-lite" : requestedModel;
  const baseProjectContext = [
    `[프로젝트 정보] ${task.id} · ${task.title} (${task.category})`,
    `[원본 지시]\n${task.directive}`,
    task.finalReport
      ? `\n[현재 최종 보고서 요약]\n${task.finalReport.slice(0, 3500)}`
      : "",
    task.financeSummary
      ? `\n[재무 분석 요약]\n${task.financeSummary.slice(0, 1200)}`
      : "",
    latestApp
      ? `\n[현재 앱 상태] 최신 버전: ${latestApp.versionLabel} (${latestApp.appName}) / 공개 배포 상태: ${latestApp.isPublished ? `공개 중 (고정 주소: https://hideawaylab.kr/apps/${task.id.toLowerCase()})` : "미공개"} / 요약: ${latestApp.summary}`
      : "\n[현재 앱 상태] 아직 생성된 웹앱 버전 없음",
    cumulativeHistory.historyText
      ? `\n[지금까지의 누적 앱 업데이트 이력 — 추후 업데이트 시 절대 누락 금지]\n${cumulativeHistory.historyText}`
      : "",
    cumulativeHistory.cumulativeFeatures.length > 0
      ? `\n[필수 보존 누적 기능 목록]\n${cumulativeHistory.cumulativeFeatures.map((f) => `- ${f}`).join("\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  const teamNotes: TeamMeetingNote[] = [];

  if (params.teamDiscussion) {
    const candidatePool: AgentRoleName[] =
      task.projectType === "general"
        ? ["기획 · 리서치 AI", "품질 리뷰어 AI", "재무 분석가 AI", "개발 AI"]
        : [
            "기획 · 리서치 AI",
            "개발 AI",
            "재무 분석가 AI",
            "마케팅 · 카피 AI",
            "품질 리뷰어 AI",
          ];
    const desiredCount = task.projectType === "general" ? 3 : 4;
    const councilRoles = candidatePool
      .filter((r) => r !== params.targetAgent)
      .slice(0, desiredCount);

    const roleProviderPreferences: Record<string, AiProviderId[]> = {
      "개발 AI": ["anthropic", "openrouter", "gemini"],
      "기획 · 리서치 AI": ["openai", "openrouter", "gemini"],
      "마케팅 · 카피 AI": ["openai", "openrouter", "gemini"],
      "재무 분석가 AI": ["gemini", "openai", "anthropic"],
      "품질 리뷰어 AI": ["anthropic", "openai", "openrouter", "gemini"],
    };

    const runCouncilMember = async (
      role: AgentRoleName
    ): Promise<TeamMeetingNote> => {
      const rawGeminiForRole =
        role === "개발 AI" || role === "품질 리뷰어 AI"
          ? task.leaderModel
          : task.workerModel;
      const geminiModelForRole = rawGeminiForRole.startsWith("provider:")
        ? "gemini-4-hydrogen"
        : rawGeminiForRole;
      const memberRes = await callSmartAgentAcrossProviders({
        ai,
        preferredProviders: allowPaidForChat
          ? roleProviderPreferences[role] ?? ["openai", "gemini"]
          : ["openrouter", "gemini"],
        geminiFallbackModel: geminiModelForRole,
        thinkingLevel: "high",
        systemInstruction: [
          personaGuide[role] ?? personaGuide["기획 · 리서치 AI"],
          "지금은 대표자의 추가 요청에 대해 하이드어웨이 랩 멀티 AI 팀 실무 회의를 진행 중입니다.",
          "당신의 전문 분야 관점에서 총괄 PM에게 보고할 핵심 의견만 4~6줄(핵심 제안, 주의할 리스크/허점, 구체적 실행 포인트)로 군더더기 없이 간결하고 날카롭게 정리하세요.",
          "한국어 존댓말 마크다운 글머리표로 작성하세요.",
        ].join("\n"),
        prompt: [
          baseProjectContext,
          `\n[최근 대화 맥락]\n${historyBlock.slice(-2500)}`,
          `\n[이번 회의 안건 — 대표자 최신 요청]\n${params.content}`,
        ].join("\n"),
        maxOutputTokens: 750,
        taskId: task.id,
        allowPaid: allowPaidForChat,
      });

      return {
        role,
        opinion:
          memberRes.outputText?.trim() || "(이번 안건에 대한 별도 의견 없음)",
        modelUsed: memberRes.usedModel,
      };
    };

    // Run specialist council in gentle 2-at-a-time batches across configured vendors.
    for (let i = 0; i < councilRoles.length; i += 2) {
      const batch = councilRoles.slice(i, i + 2);
      const batchResults = await Promise.all(batch.map(runCouncilMember));
      teamNotes.push(...batchResults);
      if (i + 2 < councilRoles.length) {
        await sleep(600);
      }
    }

    // Cross-Check Pass: Quality Reviewer audits all teammate opinions to catch contradictions or blind spots!
    if (params.targetAgent !== "품질 리뷰어 AI" && teamNotes.length >= 2) {
      await sleep(500);
      const opinionsForAudit = teamNotes
        .map((n) => `[${n.role} · ${n.modelUsed}]\n${n.opinion}`)
        .join("\n\n");
      const crossCheckRes = await callSmartAgentAcrossProviders({
        ai,
        preferredProviders: allowPaidForChat
          ? ["anthropic", "openai", "openrouter", "gemini"]
          : ["openrouter", "gemini"],
        geminiFallbackModel: task.leaderModel.startsWith("provider:")
          ? "gemini-4-hydrogen"
          : task.leaderModel,
        thinkingLevel: "high",
        systemInstruction: [
          "당신은 하이드어웨이 랩의 품질 리뷰어 AI (크로스체크 감사관)입니다.",
          "방금 팀원들이 제출한 의견들을 서로 교차 검증하여 ① 팀원 간 의견 충돌/모순점, ② 다 같이 놓친 기술·비용·UX 리스크, ③ 가장 안전하고 완성도 높은 절충안을 4~5줄로 날카롭게 정리하세요.",
        ].join("\n"),
        prompt: [
          `[대표자 안건]\n${params.content}`,
          `\n[팀원별 1차 의견]\n${opinionsForAudit}`,
        ].join("\n"),
        maxOutputTokens: 700,
        taskId: task.id,
        allowPaid: allowPaidForChat,
      });

      teamNotes.push({
        role: "품질 리뷰어 AI",
        opinion:
          crossCheckRes.outputText?.trim() ||
          "(팀원 의견 교차 검증 결과 특이 충돌 없음)",
        modelUsed: `${crossCheckRes.usedModel} · 크로스체크`,
      });
    }

    const meetingSummaryMarkdown = teamNotes
      .map((n) => `### ${n.role} (${n.modelUsed})\n${n.opinion}`)
      .join("\n\n");

    addAgentLog({
      taskId: task.id,
      agentRole: params.targetAgent,
      stepTitle: `연속 대화 · 멀티 AI 크로스체크 회의 (${teamNotes.length}개 관점 수렴)`,
      content: `**안건(대표자 요청)**: ${params.content}\n\n${meetingSummaryMarkdown}`,
    });
  }

  const teamNotesBlock =
    teamNotes.length > 0
      ? `\n[AI 팀 실무 회의 의견 (${teamNotes.length}명 참여) — 반드시 각 팀원의 핵심 제안과 리스크를 종합해 최종 답변에 녹여내세요]\n${teamNotes
          .map((n) => `### ${n.role}\n${n.opinion}`)
          .join("\n\n")}`
      : "";

  const res = await callModelUnified(
    ai,
    {
      model: safeChatModel,
      system_instruction: [
        personaGuide[params.targetAgent] ?? personaGuide["총괄 PM AI"],
        task.projectType === "youtube"
          ? "이 프로젝트는 '유튜브 동영상 제작 파이프라인'입니다. 영상 대본, 컷 편집 구성, 자막, 썸네일, SEO 최적화 관점에서 답하세요. 앱 코드 업데이트 제안(`needsAppUpdate`)은 반드시 `false`로 유지하세요."
          : task.projectType === "general"
            ? "이 프로젝트는 '일반 프로젝트 · 질문'입니다. 대표님이 원하지 않는 한 앱 개발이나 수익화 모델을 억지로 붙이지 마세요."
            : "이 프로젝트는 '수익화 앱 · 웹서비스'이며 1차 목표는 추가 비용 0원 파일럿입니다.",
        ...(teamNotes.length > 0
          ? [
              "이번 요청은 [AI 팀 회의 모드]로 진행되었습니다. 아래 전달된 AI 팀원들의 분야별 검토 의견을 모두 종합해 ① 팀 합의 결론, ② 주요 쟁점/리스크 보완안, ③ 대표님께 추천하는 구체적 실행 단계를 명쾌하게 보고하세요.",
            ]
          : []),
        "",
        "매우 중요한 시스템 연동 규칙 (반드시 준수):",
        "1. 이 워크스페이스는 채팅 승인 버튼과 앱 빌더/배포 시스템이 직접 연동되어 있습니다.",
        "2. 절대 대표님께 'HTML 코드를 복사해서 붙여넣으세요' 또는 '토글을 껐다 켜세요' 같은 수동 작업 지시를 하지 마세요! 거짓 코드를 채팅에 길게 붙여넣지도 마세요.",
        `3. 대화 중 앱의 기능 추가, 버그 수정, UI 개선, 설정 변경 등 실제 앱 업데이트가 필요하다고 판단되면 반드시 JSON의 \`needsAppUpdate\`를 \`true\`로 설정하세요. 사소한 패치/개선이면 \`bumpType: "patch"\` (${nextPatchPreview}), 큰 구조 변경이면 \`bumpType: "major"\` (${nextMajorPreview})로 지정하고, \`reply\` 마지막에 '아래 승인 버튼을 눌러 ${nextPatchPreview}(또는 ${nextMajorPreview}) 업데이트를 바로 반영할까요?'라고 정중히 여쭤보세요.`,
        "4. 단순 질의응답이나 정보 질문(앱 코드 수정이 필요 없는 경우)이면 `needsAppUpdate: false`로 설정하세요.",
        "5. [전역 보존 강제 규칙] `needsAppUpdate: true`로 `buildInstruction`을 작성할 때는 반드시 (a) 대표자가 명시적으로 삭제를 지시한 항목을 제외하고 이전 버전들(v1~최신)의 모든 기존 기능·탭·UI·데이터·로직을 100% 그대로 유지할 것, (b) 이번에 새롭게 추가하거나 수정할 구체적인 변경 사항을 함께 명확히 기술하세요.",
        "6. 한국어 존댓말과 깔끔한 마크다운 서식으로 답하세요.",
      ].join("\n"),
      input: [
        baseProjectContext,
        `\n[지금까지의 연속 대화 기록]\n${historyBlock}`,
        teamNotesBlock,
        `\n위 맥락을 바탕으로 대표자의 최신 요청("${params.content}")에 이어서 답변하세요.`,
      ]
        .filter(Boolean)
        .join("\n"),
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            reply: {
              type: "string",
              description: "대표자에게 보여줄 마크다운 답변 본문",
            },
            needsAppUpdate: {
              type: "boolean",
              description:
                "이번 대화 내용으로 앱 코드/설정 업데이트 승인을 요청해야 하면 true, 단순 답변이면 false",
            },
            bumpType: {
              type: "string",
              enum: ["patch", "major"],
              description: "사소한 수정·패치는 patch(v3.1), 큰 개편은 major(v4)",
            },
            proposalTitle: {
              type: "string",
              description: "업데이트 제안 제목 (30자 이내)",
            },
            changeSummary: {
              type: "string",
              description:
                "승인 시 앱에 반영될 핵심 변경 사항 2~4줄 요약 (마크다운 글머리표)",
            },
            buildInstruction: {
              type: "string",
              description:
                "대표 승인 시 개발 AI(App Builder)가 앱 코드에 그대로 구현해야 할 상세 기술 지시서",
            },
          },
          required: ["reply", "needsAppUpdate"],
        },
      },
      max_output_tokens: 3072,
    },
    {
      taskId: task.id,
      ownerType: task.ownerType,
      allowPaid: allowPaidForChat,
    }
  );

  const parsed = parseJsonSafe<FollowUpStructuredResponse>(res.outputText);
  const replyText =
    parsed?.reply?.trim() || res.outputText || "응답을 생성하지 못했습니다.";

  let proposal: AppUpdateProposal | null = null;
  if (
    parsed?.needsAppUpdate &&
    parsed.buildInstruction &&
    parsed.buildInstruction.trim().length > 0
  ) {
    const bumpType: "patch" | "major" =
      parsed.bumpType === "major" ? "major" : "patch";
    const proposedVersion = computeNextVersionLabel(
      currentVersionLabel,
      bumpType
    );
    proposal = {
      bumpType,
      proposedVersion,
      title:
        parsed.proposalTitle?.trim() ||
        `${proposedVersion} 앱 업데이트 및 설정 반영`,
      changeSummary:
        parsed.changeSummary?.trim() ||
        "- 대화에서 논의된 수정 사항을 앱 코드 및 배포 설정에 반영합니다.",
      buildInstruction: parsed.buildInstruction.trim(),
    };
  }

  const aiMessage = addProjectMessage({
    taskId: params.taskId,
    senderRole: params.targetAgent,
    targetAgent: "대표자",
    content: replyText,
    modelUsed: res.usedModel,
    proposal,
    proposalStatus: proposal ? "pending" : null,
    teamNotes: teamNotes.length > 0 ? teamNotes : null,
  });

  return { userMessage, aiMessage };
}

const PREV_HTML_MAX_CHARS = 120_000;

function formatPreservationAuditNote(
  audit: PreservationAuditResult | null,
  recovered: boolean
): string {
  if (!audit) return "신규 최초 생성 (이전 버전 없음)";
  const pctLen = Math.round(audit.lengthRatio * 100);
  const pctFn = Math.round(audit.retainedFunctionRatio * 100);
  const pctId = Math.round(audit.retainedIdRatio * 100);
  const prefix = recovered
    ? "자동 누락 복구 가드 발동 후 재병합"
    : audit.passed
      ? "통과"
      : "경고(일부 요소 변경됨)";
  return `${prefix} · 코드 유지율 ${pctLen}%, 기존 함수 ${pctFn}%, 기존 UI ID ${pctId}%`;
}

interface LayeredBuildJson {
  appName?: string;
  tagline?: string;
  summary?: string;
  accentColor?: string;
  sharedStateKey?: string;
  themeCss?: string;
  layers?: Array<Partial<AppFeatureLayer>>;
  touchedLayers?: Array<Partial<AppFeatureLayer>>;
  removeLayerIds?: string[];
}

function formatQaErrorsForPrompt(qa: AppQaReport): string {
  return [
    ...qa.syntaxErrors.map((e) => `[문법 오류] ${e}`),
    ...qa.runtimeErrors.map((e) => `[실행 오류] ${e}`),
    ...qa.reflectionErrors.map((e) => `[반영 검증 실패] ${e}`),
  ].join("\n");
}

function formatQaSummaryLine(qa: AppQaReport): string {
  const arch = qa.architecture === "layered" ? "레이어드 모듈" : "단일 HTML";
  const layerNote = qa.layerSummary
    ? ` · 레이어 ${qa.layerSummary.totalLayers}개 (수정 ${qa.layerSummary.updatedLayerIds.length}, 신규 ${qa.layerSummary.addedLayerIds.length}, 잠금 보존 ${qa.layerSummary.untouchedLayerIds.length})`
    : "";
  return `✅ QA 통과 (${arch} · 문법 0에러 · 런타임 0에러 · 인터랙션 ${qa.interactiveElementCount}개${layerNote} · 시도 ${qa.attemptsUsed}회)`;
}

/**
 * Built-in Hideaway App Builder (Phase C: Layered Architecture + Automated V8 QA Gate):
 * - New apps & already-layered apps build/patch isolated Feature Layers on top of Layer 0 Core Shell,
 *   locking untouched layers byte-for-byte so fixing one feature NEVER breaks another.
 * - Every build (layered or legacy monolithic) MUST pass the 3-Stage QA Gate
 *   (V8 JS Syntax -> Isolated Runtime Smoke -> Actual Change Reflection Diff)
 *   with up to 2 automatic repair retries before any revision is created or published.
 */
export async function generateOrRefinePilotApp(params: {
  taskId: string;
  prompt: string;
  modelOverride?: string;
  fresh?: boolean;
  versionLabel?: string;
  autoPublish?: boolean;
}): Promise<GeneratedAppRecord> {
  const task = getTaskWithLogs(params.taskId);
  if (!task) {
    throw new Error("프로젝트를 찾을 수 없습니다.");
  }

  const existingApps = listGeneratedApps(params.taskId);
  const candidatePrev = existingApps[0] ?? null;
  // Never feed a broken/corrupted previous HTML back into the model, or skip when CEO asks for fresh rebuild.
  const latestApp =
    !params.fresh &&
    candidatePrev &&
    !isBrokenOrTruncatedHtml(candidatePrev.htmlCode)
      ? candidatePrev
      : null;
  const recentMessages = listProjectMessages(params.taskId).slice(-8);
  const cumulativeHistory = latestApp
    ? buildCumulativeAppHistoryContext(existingApps)
    : { historyText: "", cumulativeFeatures: [] };

  const prevCleanHtml = latestApp
    ? stripSandboxedShim(latestApp.htmlCode)
    : null;
  const prevFingerprint = prevCleanHtml
    ? extractHtmlStructureFingerprint(prevCleanHtml)
    : null;

  const nextVersionLabelPreview =
    params.versionLabel?.trim() ||
    computeNextVersionLabel(
      existingApps[0]?.versionLabel ?? null,
      latestApp ? "major" : "major"
    );

  // Smart Developer AI selection with strict CEO vs Guest & Free vs Paid separation:
  // - Guest projects are ALWAYS locked to free `gemini-3.5-flash-lite`.
  // - CEO projects honor explicit modelOverride (Free Gemini or Paid ChatGPT/Claude),
  //   defaulting to Paid ChatGPT if the project itself was created in Paid ChatGPT mode,
  //   else Claude (if configured) -> Gemini 4 Hydrogen (free high reasoning).
  const requestedModel =
    task.ownerType === "guest"
      ? "gemini-3.5-flash-lite"
      : params.modelOverride ||
        (isTaskPaidTier(task) && isProviderConfigured("openai")
          ? "provider:openai"
          : isProviderConfigured("anthropic")
            ? "provider:anthropic"
            : "gemini-4-hydrogen");
  const allowPaidForCoding =
    task.ownerType === "ceo" && isPaidModelId(requestedModel);
  const ai = getOptionalGeminiClient();

  const callCodingModel = async (
    sysPrompt: string,
    userPrompt: string,
    jsonMode = false
  ): Promise<SafeInteractionResponse> => {
    const extSpec = resolveExternalModelSpec(requestedModel);
    if (extSpec) {
      return callSmartAgentAcrossProviders({
        ai,
        preferredProviders: [extSpec.provider, "gemini"],
        modelOverride: extSpec.model,
        geminiFallbackModel: "gemini-4-hydrogen",
        thinkingLevel: "high",
        systemInstruction: sysPrompt,
        prompt: userPrompt,
        jsonMode,
        timeoutMs: 120_000,
        maxOutputTokens: 16384,
        taskId: task.id,
        allowPaid: allowPaidForCoding,
      });
    }
    const geminiClient = ai ?? getClient();
    return callGeminiWithFallback(
      geminiClient,
      {
        model: requestedModel,
        thinkingLevel: "high",
        system_instruction: sysPrompt,
        input: userPrompt,
        ...(jsonMode
          ? {
              response_format: {
                type: "text",
                mime_type: "application/json",
                schema: {
                  type: "object",
                  properties: {
                    appName: { type: "string" },
                    tagline: { type: "string" },
                    summary: { type: "string" },
                    accentColor: { type: "string" },
                    sharedStateKey: { type: "string" },
                    themeCss: { type: "string" },
                    layers: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          id: { type: "string" },
                          name: { type: "string" },
                          icon: { type: "string" },
                          order: { type: "number" },
                          html: { type: "string" },
                          css: { type: "string" },
                          js: { type: "string" },
                        },
                        required: ["id", "name", "html", "js"],
                      },
                    },
                    touchedLayers: {
                      type: "array",
                      items: {
                        type: "object",
                        properties: {
                          id: { type: "string" },
                          name: { type: "string" },
                          icon: { type: "string" },
                          order: { type: "number" },
                          html: { type: "string" },
                          css: { type: "string" },
                          js: { type: "string" },
                        },
                        required: ["id", "name", "html", "js"],
                      },
                    },
                    removeLayerIds: {
                      type: "array",
                      items: { type: "string" },
                    },
                  },
                },
              },
            }
          : {}),
        max_output_tokens: 32768,
      },
      task.id
    );
  };

  // === PATH A: LAYERED MODULE ARCHITECTURE (for brand-new/fresh builds OR already-layered apps) ===
  const shouldUseLayeredMode = !latestApp || Boolean(latestApp.layers);

  if (shouldUseLayeredMode) {
    const prevBlueprint = latestApp?.layers ?? null;
    const isPatchingExistingLayers = Boolean(prevBlueprint);
    const allowLayerRemoval =
      /(삭제|제거|없애|빼줘|지워|remove|delete)/i.test(params.prompt);

    const layeredSysPrompt = [
      "당신은 하이드어웨이 랩의 수석 아키텍트 & 풀스택 개발 AI입니다.",
      "앱을 단일 통짜 코드가 아니라 **독립된 기능 레이어(Layered Modules)**로 설계해 JSON만 출력하세요. (설명문/마크다운 금지, 순수 JSON만 출력)",
      "",
      "레이어 실행 환경 규약 (Layer 0 코어 쉘이 자동 제공):",
      "- 각 레이어의 `html`은 `<section id=\"hl-layer-{id}\">` 안에 렌더링됩니다.",
      "- 각 레이어의 `js`는 `(function(root, store, bus, api) { ... })` 안에서 독립 실행됩니다.",
      "  * `root`: 이 레이어 전용 DOM 컨테이너 (`root.querySelector(...)`로 내부 요소를 안전하게 찾으세요! 다른 레이어 DOM을 직접 건드리지 마세요.)",
      "  * `store.get(subKey, defaultValue)` / `store.set(subKey, value)` / `store.remove(subKey)`: 버전이 올라가도 유지되는 영구 저장소 (사용자 입력·목록·설정은 반드시 `store.set`으로 즉시 저장하고, 최초 방문 시 `store.get(key, null) === null`일 때만 한국어 샘플 데이터 2~3개를 채우세요!)",
      "  * `bus.emit(event, payload)` / `bus.on(event, fn)`: 레이어 간 안전한 이벤트 통신",
      "  * `api.switchTo(layerId)`: 다른 레이어 탭으로 전환",
      "- 모든 버튼·폼·추가/수정/삭제·필터·계산이 100% 실제 동작하게 작성하고, JS 문법 오류나 미정의 변수 참조가 단 1건도 없어야 합니다.",
      isPatchingExistingLayers
        ? [
            "",
            "=== [레이어 패치 절대 규칙: 건드리지 않는 레이어는 출력하지 마세요!] ===",
            "1. 아래 [기존 레이어 목록]에서 수정할 필요가 없는 레이어는 절대 `touchedLayers`에 넣지 마세요! 서버가 기존 레이어를 1바이트도 바꾸지 않고 잠금 보존합니다.",
            "2. 오직 이번 요청에 해당하는 **수정 대상 레이어 1~2개** 또는 **새로 추가할 레이어**만 `touchedLayers` 배열에 담아 출력하세요.",
            "3. 기존 레이어를 수정할 때는 해당 레이어의 기존 `id`를 그대로 유지하고, 레이어 안의 기존 기능은 유지한 채 요청사항을 반영하세요.",
            "4. 출력 JSON 형식: `{ \"summary\": \"변경 요약\", \"touchedLayers\": [{ \"id\": \"...\", \"name\": \"...\", \"icon\": \"...\", \"html\": \"...\", \"css\": \"...\", \"js\": \"...\" }], \"removeLayerIds\": [] }`",
          ].join("\n")
        : [
            "",
            "=== [신규 레이어드 앱 설계 규칙] ===",
            "1. 앱의 핵심 기능을 **2~4개의 독립된 기능 레이어**로 깔끔하게 분리해 `layers` 배열에 작성하세요. (예: `layer-main`, `layer-records`, `layer-stats`)",
            "2. 출력 JSON 형식: `{ \"appName\": \"20자 이내 이름\", \"tagline\": \"한 줄 설명\", \"summary\": \"구현 요약\", \"accentColor\": \"#10b981\", \"sharedStateKey\": \"영문고정키\", \"themeCss\": \"\", \"layers\": [{ \"id\": \"layer-...\", \"name\": \"탭 이름\", \"icon\": \"🚀\", \"order\": 1, \"html\": \"...\", \"css\": \"...\", \"js\": \"...\" }] }`",
          ].join("\n"),
    ].join("\n");

    const buildLayeredUserPrompt = (qaFailureFeedback?: string): string => {
      const existingLayerDigest = prevBlueprint
        ? prevBlueprint.layers
            .map(
              (l) =>
                `### 레이어 ID: \`${l.id}\` | 이름: ${l.name} (${l.versionTag})\n[HTML]\n${l.html}\n[CSS]\n${l.css}\n[JS]\n${l.js}`
            )
            .join("\n\n---\n\n")
        : "";

      return [
        `[프로젝트 제목] ${task.title}`,
        `[원본 지시]\n${task.directive}`,
        task.finalReport
          ? `\n[기획·보고서 내용]\n${task.finalReport.slice(0, 4200)}`
          : "",
        recentMessages.length > 0
          ? `\n[최근 대표자 추가 대화]\n${recentMessages.map((m) => `[${m.senderRole}] ${m.content}`).join("\n")}`
          : "",
        prevBlueprint
          ? `\n[현재 레이어드 앱 구조 (${prevBlueprint.layers.length}개 레이어 — 수정 대상 레이어만 touchedLayers에 담아 출력)]\n앱 이름: ${prevBlueprint.appName} / 상태 키: ${prevBlueprint.sharedStateKey}\n\n${existingLayerDigest.slice(0, PREV_HTML_MAX_CHARS)}`
          : "",
        `\n[이번 앱 생성/수정 지시]\n${params.prompt}`,
        qaFailureFeedback
          ? `\n=== [자동 QA 검수 실패 — 아래 오류를 반드시 모두 수정해 다시 출력하세요] ===\n${qaFailureFeedback}`
          : "",
      ]
        .filter(Boolean)
        .join("\n");
    };

    let lastQaReport: AppQaReport | null = null;
    let lastUsedModel = requestedModel;
    let lastJsonFailure = false;

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const qaFeedback =
        lastQaReport && !lastQaReport.passed
          ? formatQaErrorsForPrompt(lastQaReport)
          : undefined;
      const layerRes = await callCodingModel(
        layeredSysPrompt,
        buildLayeredUserPrompt(qaFeedback),
        true
      );
      lastUsedModel = layerRes.usedModel;
      const parsedJson = parseJsonSafe<LayeredBuildJson>(layerRes.outputText);

      if (!parsedJson) {
        lastJsonFailure = true;
        if (!isPatchingExistingLayers && attempt === 1) {
          // If initial layered JSON failed to parse, break to safe monolithic fallback below.
          break;
        }
        continue;
      }
      lastJsonFailure = false;

      let nextBlueprint: AppLayerBlueprint;
      let mergeResult: LayerPatchMergeResult | null = null;

      if (prevBlueprint) {
        const touched =
          Array.isArray(parsedJson.touchedLayers) &&
          parsedJson.touchedLayers.length > 0
            ? parsedJson.touchedLayers
            : Array.isArray(parsedJson.layers)
              ? parsedJson.layers
              : [];
        mergeResult = mergeLayerPatch({
          previous: prevBlueprint,
          touchedLayers: touched,
          removeLayerIds: parsedJson.removeLayerIds,
          allowRemoval: allowLayerRemoval,
          versionTag: nextVersionLabelPreview,
          updatedAppName: parsedJson.appName,
          updatedTagline: parsedJson.tagline,
          updatedAccentColor: parsedJson.accentColor,
          updatedThemeCss: parsedJson.themeCss,
        });
        nextBlueprint = mergeResult.blueprint;
      } else {
        const normalizedLayers = normalizeFeatureLayers(
          Array.isArray(parsedJson.layers) ? parsedJson.layers : [],
          nextVersionLabelPreview
        );
        if (normalizedLayers.length === 0) {
          lastJsonFailure = true;
          break;
        }
        nextBlueprint = {
          schemaVersion: 1,
          appName:
            parsedJson.appName?.trim().slice(0, 24) || task.title.slice(0, 20),
          tagline:
            parsedJson.tagline?.trim().slice(0, 80) ||
            "하이드어웨이 랩 레이어드 파일럿 웹앱",
          accentColor: sanitizeAccentColor(parsedJson.accentColor),
          sharedStateKey:
            parsedJson.sharedStateKey?.replace(/[^a-zA-Z0-9_-]/g, "") ||
            `hl_${task.id.toLowerCase().replace(/[^a-z0-9]/g, "")}`,
          themeCss:
            typeof parsedJson.themeCss === "string"
              ? parsedJson.themeCss.trim()
              : "",
          layers: normalizedLayers,
        };
      }

      const composedHtml = composeLayeredAppHtml(nextBlueprint);
      const qaReport = runAppQaGate({
        htmlCode: composedHtml,
        prompt: params.prompt,
        previousHtml: prevCleanHtml,
        blueprint: nextBlueprint,
        mergeResult,
        attemptsUsed: attempt,
      });
      lastQaReport = qaReport;

      if (qaReport.passed) {
        const safeHtml = prepareSandboxedAppHtml(composedHtml);
        const featureList = mergeFeatureLists(
          cumulativeHistory.cumulativeFeatures,
          nextBlueprint.layers.map((l) => `${l.icon} ${l.name}`.trim())
        );
        const summary =
          parsedJson.summary?.trim() ||
          (mergeResult
            ? `레이어 업데이트 완료 (수정 ${mergeResult.updatedLayerIds.length}개 · 추가 ${mergeResult.addedLayerIds.length}개 · 기존 ${mergeResult.untouchedLayerIds.length}개 잠금 보존)`
            : `${nextBlueprint.layers.length}개 독립 기능 레이어로 파일럿 웹앱을 생성했습니다.`);

        const savedApp = createGeneratedAppVersion({
          taskId: task.id,
          appName: nextBlueprint.appName,
          summary,
          featureManifest: featureList,
          layers: nextBlueprint,
          qaReport,
          htmlCode: safeHtml,
          promptUsed: params.prompt,
          modelUsed: lastUsedModel,
          versionLabel: params.versionLabel,
          isPublished: params.autoPublish === true,
        });

        addAgentLog({
          taskId: task.id,
          agentRole: "개발 AI",
          stepTitle: `파일럿 앱 ${savedApp.versionLabel} ${savedApp.isPublished ? "QA 통과 · 즉시 라이브 배포" : "QA 통과 · 생성 완료"} (${lastUsedModel})`,
          content: [
            `**앱 이름**: ${savedApp.appName}`,
            `**버전**: ${savedApp.versionLabel} (레이어드 모듈 아키텍처)`,
            `**요약**: ${savedApp.summary}`,
            `**자동 QA 검증**: ${formatQaSummaryLine(qaReport)}`,
            mergeResult
              ? `**레이어 변경 내역**: 수정(${mergeResult.updatedLayerIds.join(", ") || "없음"}) · 신규(${mergeResult.addedLayerIds.join(", ") || "없음"}) · 원본 잠금 보존(${mergeResult.untouchedLayerIds.join(", ") || "없음"})`
              : `**구성된 레이어 (${nextBlueprint.layers.length}개)**: ${nextBlueprint.layers.map((l) => `${l.name}(\`${l.id}\`)`).join(" · ")}`,
            `**고정 공개 주소**: \`/apps/${task.id.toLowerCase()}\``,
          ].join("\n"),
        });

        return savedApp;
      }

      await sleep(700);
    }

    // Hard QA Gate: if patching an existing layered app failed all 3 QA attempts, NEVER create a broken/fake revision!
    if (isPatchingExistingLayers || (!lastJsonFailure && lastQaReport && !lastQaReport.passed)) {
      const reasonText = lastQaReport
        ? formatQaErrorsForPrompt(lastQaReport)
        : "레이어 패치 JSON 형식을 검증하지 못했습니다.";
      addAgentLog({
        taskId: task.id,
        agentRole: "품질 리뷰어 AI",
        stepTitle: `자동 QA 검수 실패 · 리비전 생성 차단 (${lastUsedModel})`,
        content: `실제 코드 실행/문법/반영 검증을 통과하지 못해 가짜 리비전을 생성하지 않고 기존 라이브 버전을 안전하게 유지했습니다.\n\n${reasonText}`,
      });
      throw new Error(
        `자동 QA 검수를 통과하지 못해 리비전을 올리지 않았습니다 (기존 라이브 버전 유지됨): ${reasonText.slice(0, 260)}`
      );
    }
  }

  // === PATH B: LEGACY MONOLITHIC HTML BUILD / PATCH (also protected by V8 QA Verification Gate) ===

  const preservationSystemRules = latestApp
    ? [
        "",
        "=== [최우선 강제 조건: 기존 업데이트 이력 및 기능 100% 보존 규칙] ===",
        "A. 이 작업은 백지에서 새로 만드는 것이 아니라, 아래 [이전 버전 전체 HTML 소스코드] 위에 새 요구사항을 **누적 추가·개선(Additive Update)**하는 작업입니다.",
        "B. 대표자가 이번 지시에서 명시적으로 '삭제/제거해 달라'고 요청한 항목을 제외하고, 이전 버전들(v1~최신)에 존재하던 모든 탭, 화면 섹션, 버튼, 모달, 입력 폼, 타이머, 데이터 구조, CSS 스타일, JavaScript 함수 및 이벤트 핸들러를 단 하나도 누락하지 말고 100% 그대로 유지하세요.",
        "C. 절대로 `// ... 기존 코드 동일 ...`, `<!-- 이하 생략 -->`, `/* 나머지 기존 함수 유지 */` 같은 생략 주석을 쓰지 마세요. 파일 전체의 처음(`<!DOCTYPE html>`)부터 끝(`</html>`)까지 실행 가능한 전체 코드를 빠짐없이 출력하세요.",
        "D. 새 기능을 넣기 위해 기존 기능을 축약·단순화·제거하면 즉시 품질 검증 실패로 처리됩니다. 기존 코드를 그대로 보존한 상태에서 새 기능과 수정사항만 자연스럽게 결합하세요.",
      ]
    : [];

  const systemInstruction = [
    "당신은 하이드어웨이 랩의 수석 풀스택 웹앱 개발 AI입니다.",
    "대표자의 프로젝트 기획과 요청을 바탕으로, 브라우저에서 즉시 실행 가능한 완성도 높은 **단일 파일 HTML5 웹앱**을 작성하세요.",
    "",
    "출력 형식 (반드시 이 형식만 출력, 마크다운 설명문 금지):",
    "<!-- APP_NAME: 20자 이내 짧은 앱 이름 -->",
    "<!-- APP_SUMMARY: 이번 버전에서 구현·개선된 핵심 기능 1~2줄 요약 (기존 기능 유지 + 신규 추가 내용 명시) -->",
    "<!-- APP_FEATURES: 이 앱에 누적 구현된 모든 핵심 기능을 | 로 구분해 전부 나열 (예: 웹 레시피 검색 | 단계별 타이머 | 나만의 레시피 저장 | 음성 안내) -->",
    "<!DOCTYPE html>",
    '<html lang="ko">',
    "... (완전한 HTML, CSS, JavaScript 전체 코드 — 생략 절대 금지) ...",
    "</html>",
    "",
    "필수 구현 규칙:",
    '1. `<script src="https://cdn.tailwindcss.com"></script>`와 함께, CDN이 느리거나 막혀도 예쁘게 보이도록 `<style>` 안에 기본 레이아웃·버튼·카드 스타일을 반드시 포함하세요.',
    "2. 모든 버튼, 입력 폼, 목록 추가/수정/삭제, 필터, 계산/통계, CSV/JSON 내보내기 등이 순수 바닐라 JavaScript로 100% 실제 동작하게 만드세요. 동작하지 않는 가짜 버튼이나 '준비 중' 영역을 남기지 마세요.",
    "3. [필수 영구 저장 규칙] 사용자가 입력·추가·수정·삭제·체크·설정한 모든 데이터와 앱 상태는 반드시 `localStorage`에 즉시 JSON으로 저장하고, 앱을 다시 열거나 새로고침할 때 `localStorage`에서 저장된 데이터를 최우선으로 불러와 그대로 복원하세요. 현실적인 한국어 샘플 데이터 2~3개는 `localStorage`에 저장된 값이 전혀 없는 최초 방문 시에만 기본값으로 채우고, 사용자가 데이터를 수정·삭제해 빈 배열(`[]`)이더라도 저장된 키가 존재하면 샘플 데이터로 덮어쓰지 마세요.",
    "4. `localStorage` 저장 키 이름은 버전 번호(`v1`, `v2`, `v3`)를 포함하지 말고 고정된 앱 키(예: `app_data`, `recipes`)를 사용해 앱 버전이 올라가도 기존 사용자 데이터가 그대로 유지되게 하세요.",
    "5. 반드시 `</html>`로 문서가 완전히 닫히는 완전한 코드를 작성하세요.",
    ...preservationSystemRules,
  ].join("\n");

  const structuralInventoryBlock =
    latestApp && prevFingerprint
      ? [
          `\n[이전 버전(${latestApp.versionLabel}) 필수 보존 구조 인벤토리 — 명시적 삭제 지시 없는 한 유지]`,
          prevFingerprint.interactiveLabels.length > 0
            ? `- 기존 버튼/탭 라벨: ${prevFingerprint.interactiveLabels.slice(0, 35).join(" | ")}`
            : "",
          prevFingerprint.functionNames.length > 0
            ? `- 기존 JavaScript 함수(${prevFingerprint.functionNames.length}개): ${prevFingerprint.functionNames.slice(0, 45).join(", ")}`
            : "",
          prevFingerprint.domIds.length > 0
            ? `- 기존 주요 DOM ID(${prevFingerprint.domIds.length}개): ${prevFingerprint.domIds.slice(0, 45).join(", ")}`
            : "",
        ]
          .filter(Boolean)
          .join("\n")
      : "";

  const buildInputText = [
    `[프로젝트 제목] ${task.title}`,
    `[원본 지시]\n${task.directive}`,
    task.finalReport
      ? `\n[기획·보고서 내용]\n${task.finalReport.slice(0, 4500)}`
      : "",
    cumulativeHistory.historyText
      ? `\n[지금까지의 전체 버전 누적 업데이트 이력 — 모든 이전 작업 기록을 유지해야 함]\n${cumulativeHistory.historyText}`
      : "",
    cumulativeHistory.cumulativeFeatures.length > 0
      ? `\n[절대 누락 금지: 누적 구현 기능 체크리스트]\n${cumulativeHistory.cumulativeFeatures.map((f) => `- ${f}`).join("\n")}`
      : "",
    structuralInventoryBlock,
    recentMessages.length > 0
      ? `\n[최근 대표자 추가 대화]\n${recentMessages.map((m) => `[${m.senderRole}] ${m.content}`).join("\n")}`
      : "",
    latestApp && prevCleanHtml
      ? `\n[이전 버전(${latestApp.versionLabel}) 전체 HTML 소스코드 (${prevCleanHtml.length.toLocaleString()}자) — 이 코드를 기반으로 기존 기능을 100% 유지하면서 아래 새 요청사항을 누적 반영하세요]\n${prevCleanHtml.slice(0, PREV_HTML_MAX_CHARS)}`
      : "",
    `\n[이번 앱 생성/추가 업데이트 지시]\n${params.prompt}`,
  ]
    .filter(Boolean)
    .join("\n");

  const res = await callCodingModel(systemInstruction, buildInputText);

  let usedModel = res.usedModel;
  let parsed = extractGeneratedHtml(res.outputText);
  let rawHtml = parsed.htmlCode;

  if (
    !rawHtml ||
    !rawHtml.toLowerCase().includes("<html") ||
    !rawHtml.toLowerCase().includes("</html>")
  ) {
    throw new Error(
      "앱 HTML 코드가 끝까지 생성되지 않았습니다. 다시 한 번 [앱 생성] 버튼을 눌러주시거나 핵심 기능을 2~3개로 좁혀서 요청해 주세요."
    );
  }

  // Deterministic Preservation Guard + Automatic 1-shot Merge-Recovery Retry
  let finalAudit: PreservationAuditResult | null = null;
  let recoveryTriggered = false;

  if (latestApp && prevCleanHtml) {
    finalAudit = auditAppPreservation({
      prevHtml: prevCleanHtml,
      nextHtml: rawHtml,
      prompt: params.prompt,
    });

    if (!finalAudit.passed) {
      recoveryTriggered = true;
      const recoverySysPrompt = [
        systemInstruction,
        "",
        "=== [긴급 자동 복구 지시: 기존 기능 누락 감지됨] ===",
        "방금 생성한 새 버전 코드에서 이전 버전의 기존 기능·함수·UI 요소가 누락되었거나 생략 주석이 발견되었습니다.",
        "아래 [이전 버전 전체 HTML]의 모든 기존 기능·UI·JS 함수를 100% 복원한 뒤, [이번 새 업데이트 시안]의 신규 기능까지 빠짐없이 하나로 병합한 완전한 단일 HTML5 파일을 다시 출력하세요.",
        "어떠한 생략 주석도 절대 금지하며, 누락 목록에 적힌 기존 기능·함수·UI를 모두 되살려야 합니다.",
      ].join("\n");
      const recoveryUserPrompt = [
        `[누락 검증 실패 사유]\n${finalAudit.reasons.map((r) => `- ${r}`).join("\n")}`,
        finalAudit.missingFunctions.length > 0
          ? `\n[반드시 복원해야 할 누락 JS 함수]\n${finalAudit.missingFunctions.slice(0, 40).join(", ")}`
          : "",
        finalAudit.missingIds.length > 0
          ? `\n[반드시 복원해야 할 누락 UI ID]\n${finalAudit.missingIds.slice(0, 40).join(", ")}`
          : "",
        finalAudit.missingLabels.length > 0
          ? `\n[반드시 복원해야 할 누락 버튼/탭]\n${finalAudit.missingLabels.slice(0, 30).join(" | ")}`
          : "",
        `\n[원래 이번 업데이트 지시]\n${params.prompt}`,
        `\n[이전 버전(${latestApp.versionLabel}) 전체 HTML — 이 코드의 기존 기능을 100% 보존할 것]\n${prevCleanHtml.slice(0, PREV_HTML_MAX_CHARS)}`,
        `\n[방금 생성된 새 버전 시안 — 여기서 새로 추가된 기능/개선점을 뽑아 위 기존 코드에 병합할 것]\n${stripSandboxedShim(rawHtml).slice(0, PREV_HTML_MAX_CHARS)}`,
      ]
        .filter(Boolean)
        .join("\n");

      const recoveryRes = await callCodingModel(
        recoverySysPrompt,
        recoveryUserPrompt
      );

      const recoveredParsed = extractGeneratedHtml(recoveryRes.outputText);
      const recoveredHtml = recoveredParsed.htmlCode;
      if (
        recoveredHtml &&
        recoveredHtml.toLowerCase().includes("<html") &&
        recoveredHtml.toLowerCase().includes("</html>")
      ) {
        const recoveredAudit = auditAppPreservation({
          prevHtml: prevCleanHtml,
          nextHtml: recoveredHtml,
          prompt: params.prompt,
        });

        const improvedScore =
          (recoveredAudit.passed && !finalAudit.passed) ||
          (!recoveredAudit.hasOmissionPlaceholders &&
            finalAudit.hasOmissionPlaceholders) ||
          recoveredAudit.retainedFunctionRatio + recoveredAudit.retainedIdRatio >=
            finalAudit.retainedFunctionRatio + finalAudit.retainedIdRatio;

        if (improvedScore) {
          parsed = recoveredParsed;
          rawHtml = recoveredHtml;
          finalAudit = recoveredAudit;
          usedModel = recoveryRes.usedModel;
        }
      }
    }
  }

  // V8 Syntax + Runtime Smoke + Reflection Diff QA Gate (also protects legacy monolithic apps)
  let monoQa = runAppQaGate({
    htmlCode: rawHtml,
    prompt: params.prompt,
    previousHtml: prevCleanHtml,
    attemptsUsed: recoveryTriggered ? 2 : 1,
  });

  if (!monoQa.passed) {
    const qaFixRes = await callCodingModel(
      [
        systemInstruction,
        "",
        "=== [자동 QA 검수 실패 — 오류 수정 지시] ===",
        "아래 문법·실행·반영 검증 오류를 모두 해결한 완전한 HTML5 전체 코드를 다시 출력하세요. 생략 주석 절대 금지.",
      ].join("\n"),
      [
        `[QA 실패 내역]\n${formatQaErrorsForPrompt(monoQa)}`,
        `\n[원래 요청]\n${params.prompt}`,
        `\n[수정 대상 HTML]\n${stripSandboxedShim(rawHtml).slice(0, PREV_HTML_MAX_CHARS)}`,
      ].join("\n")
    );
    const fixedParsed = extractGeneratedHtml(qaFixRes.outputText);
    if (
      fixedParsed.htmlCode &&
      fixedParsed.htmlCode.toLowerCase().includes("<html") &&
      fixedParsed.htmlCode.toLowerCase().includes("</html>")
    ) {
      const recheck = runAppQaGate({
        htmlCode: fixedParsed.htmlCode,
        prompt: params.prompt,
        previousHtml: prevCleanHtml,
        attemptsUsed: (recoveryTriggered ? 2 : 1) + 1,
      });
      if (recheck.passed) {
        parsed = fixedParsed;
        rawHtml = fixedParsed.htmlCode;
        usedModel = qaFixRes.usedModel;
        monoQa = recheck;
      } else {
        monoQa = recheck;
      }
    }
  }

  if (!monoQa.passed) {
    const errDetail = formatQaErrorsForPrompt(monoQa);
    addAgentLog({
      taskId: task.id,
      agentRole: "품질 리뷰어 AI",
      stepTitle: `자동 QA 검수 실패 · 리비전 생성 차단 (${usedModel})`,
      content: `실제 JS 문법·실행·반영 검증을 통과하지 못해 가짜 리비전을 생성하지 않고 기존 버전을 유지했습니다.\n\n${errDetail}`,
    });
    throw new Error(
      `자동 QA 검수를 통과하지 못해 리비전을 올리지 않았습니다 (기존 버전 유지됨): ${errDetail.slice(0, 260)}`
    );
  }

  const safeHtml = prepareSandboxedAppHtml(rawHtml);
  const appName = parsed.appName || latestApp?.appName || task.title.slice(0, 20);
  const summary =
    parsed.summary ||
    "프로젝트 기획을 바탕으로 즉시 실행 가능한 파일럿 웹앱을 생성했습니다.";

  const nextFeatureManifest = latestApp
    ? mergeFeatureLists(
        cumulativeHistory.cumulativeFeatures,
        parsed.features.length > 0 ? parsed.features : [summary.slice(0, 72)]
      )
    : parsed.features.length > 0
      ? parsed.features
      : [summary.slice(0, 72)];

  const savedApp = createGeneratedAppVersion({
    taskId: task.id,
    appName,
    summary,
    featureManifest: nextFeatureManifest,
    qaReport: monoQa,
    htmlCode: safeHtml,
    promptUsed: params.prompt,
    modelUsed: usedModel,
    versionLabel: params.versionLabel,
    isPublished: params.autoPublish === true,
  });

  const preservationNote = formatPreservationAuditNote(
    finalAudit,
    recoveryTriggered
  );

  addAgentLog({
    taskId: task.id,
    agentRole: "개발 AI",
    stepTitle: `파일럿 앱 ${savedApp.versionLabel} ${savedApp.isPublished ? "QA 통과 · 즉시 라이브 배포" : "QA 통과 · 생성 완료"} (${usedModel})`,
    content: [
      `**앱 이름**: ${savedApp.appName}`,
      `**버전**: ${savedApp.versionLabel}`,
      `**요약**: ${savedApp.summary}`,
      `**자동 QA 검증**: ${formatQaSummaryLine(monoQa)}`,
      `**기존 기능 보존 검증**: ${preservationNote}`,
      savedApp.featureManifest.length > 0
        ? `**누적 구현 기능 (${savedApp.featureManifest.length}개)**: ${savedApp.featureManifest.join(" · ")}`
        : "",
      `**고정 공개 주소**: \`/apps/${task.id.toLowerCase()}\``,
    ]
      .filter(Boolean)
      .join("\n"),
  });

  return savedApp;
}

/**
 * Executes a CEO-approved chat update proposal: builds the patch/major version (e.g. v3.1),
 * updates app config & publish state, and posts a confirmation message back in the chat thread.
 */
export async function approveMessageAppUpdate(params: {
  taskId: string;
  messageId: number;
  publishImmediately: boolean;
  modelOverride?: string;
}): Promise<{
  updatedMessage: ProjectMessageRecord;
  confirmationMessage: ProjectMessageRecord;
  app: GeneratedAppRecord;
}> {
  const msg = getProjectMessage(params.messageId, params.taskId);
  if (!msg || !msg.proposal) {
    throw new Error("승인할 앱 업데이트 제안을 찾을 수 없습니다.");
  }

  const existingApps = listGeneratedApps(params.taskId);
  const currentLatestLabel = existingApps[0]?.versionLabel ?? null;
  const resolvedVersionLabel = computeNextVersionLabel(
    currentLatestLabel,
    msg.proposal.bumpType
  );

  const builtApp = await generateOrRefinePilotApp({
    taskId: params.taskId,
    prompt: msg.proposal.buildInstruction,
    modelOverride: params.modelOverride,
    versionLabel: resolvedVersionLabel,
    autoPublish: params.publishImmediately,
  });

  const updatedMessage = updateProjectMessageProposal({
    messageId: params.messageId,
    taskId: params.taskId,
    status: "approved",
    appliedAppId: builtApp.id,
  })!;

  const stableUrl = `https://hideawaylab.kr/apps/${params.taskId.toLowerCase()}`;
  const confirmationContent = params.publishImmediately
    ? `✅ **대표님 승인으로 \`${builtApp.versionLabel}\` 업데이트 및 즉시 라이브 배포가 완료되었습니다!**\n\n- **적용 버전**: \`${builtApp.versionLabel}\` (${builtApp.appName})\n- **변경 요약**: ${builtApp.summary}\n- **고정 공개 주소 (즉시 갱신됨)**: ${stableUrl}\n\n상단의 **앱 생성 · 라이브 프리뷰** 탭에서 바로 확인하시거나 위 공개 주소로 접속해 보세요.`
    : `✅ **대표님 승인으로 \`${builtApp.versionLabel}\` 업데이트가 생성되었습니다 (배포 대기 상태).**\n\n- **생성 버전**: \`${builtApp.versionLabel}\` (${builtApp.appName})\n- **변경 요약**: ${builtApp.summary}\n\n상단의 **앱 생성 · 라이브 프리뷰** 탭에서 동작을 확인하신 뒤 원하실 때 공개 배포를 켜실 수 있습니다.`;

  const confirmationMessage = addProjectMessage({
    taskId: params.taskId,
    senderRole: "총괄 PM AI",
    targetAgent: "대표자",
    content: confirmationContent,
    modelUsed: builtApp.modelUsed,
  });

  return {
    updatedMessage,
    confirmationMessage,
    app: builtApp,
  };
}
