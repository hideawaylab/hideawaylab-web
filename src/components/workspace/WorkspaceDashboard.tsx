"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  Bot,
  CheckCircle2,
  Clapperboard,
  Clock,
  FolderKanban,
  Globe,
  History,
  Layers,
  Loader2,
  LogOut,
  MessageCircle,
  Paperclip,
  Rocket,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { BrandMark } from "@/components/Navbar";
import { NavbarQuickTabs } from "@/components/NavbarQuickTabs";
import { logoutAction } from "@/app/workspace/actions";
import { ProjectDetailWorkspace } from "./ProjectDetailWorkspace";
import { isPaidModelId, type ProviderStatusInfo } from "@/lib/ai-providers";
import type {
  GuestQuotaStatus,
  LeaderModelId,
  PipelineType,
  ProjectType,
  TaskCategory,
  TaskMode,
  TaskStatus,
  WorkerModelId,
  WorkspaceTaskRecord,
} from "@/lib/db";

const CATEGORIES: readonly TaskCategory[] = [
  "앱 · 서비스 개발",
  "유튜브 · 영상 제작",
  "신규 수익화 · 사업",
  "일반 질문 · 리서치",
  "마케팅 · 콘텐츠",
  "재무 · 운영",
  "기타",
] as const;

const MAX_CLIENT_FILE_BYTES = 5 * 1024 * 1024;

const previewTasks: WorkspaceTaskRecord[] = [
  {
    id: "DEMO-001",
    title: "1인 사업자용 영수증 정리 웹앱 0원 파일럿 기획",
    projectType: "app",
    pipelineType: "app",
    ownerType: "ceo",
    guestSessionId: null,
    category: "앱 · 서비스 개발",
    directive:
      "1인 사업자용 영수증 정리 앱을 비용 0원 파일럿으로 기획하고 바로 테스트 앱까지 만들어 줘",
    mode: "fast",
    model: "gemini-4-hydrogen / gemini-3.5-flash-lite",
    leaderModel: "gemini-4-hydrogen",
    workerModel: "gemini-3.5-flash-lite",
    maxReviewRounds: 2,
    reviewRounds: 2,
    reviewScore: 92,
    reviewVerdict: "PASS",
    referenceUrls: [],
    attachmentName: null,
    attachmentMime: null,
    status: "승인 대기",
    finalReport:
      "## 0원 파일럿 핵심 결론 (리뷰어 92점 통과)\n기보유 오라클 무료 서버와 `hideawaylab.kr/apps` 호스팅을 활용해 **추가 지출 0원**으로 영수증 정리 파일럿 웹앱을 즉시 출시합니다.\n\n## 당장 실행할 다음 액션 3가지\n1. 상단 **앱 생성 · 라이브 프리뷰** 탭에서 v1 파일럿 웹앱 생성\n2. 공개 URL 배포 후 1인 사업자 10명에게 무료 테스트 공유\n3. 실제 재사용률 검증 후 유료 전환 시점 결정",
    financeSummary:
      "### 1단계: 0원 파일럿 개발·출시 비용\n| 항목 | 예상 비용 | 비고 |\n| :--- | :--- | :--- |\n| 서버 (오라클 ARM Always Free) | **0원** | 기보유 |\n| 도메인 (`hideawaylab.kr/apps/...`) | **0원** | 기보유 |\n| AI API (Gemini Free Tier) | **0원** | 무료 한도 내 |\n| **파일럿 총 추가 지출** | **0원** | — |\n\n### 2단계: 추후 정식 확장 시 선택 비용\n- 유료 결제(PG) 도입 시: 매출의 약 3.3% 변동비\n- 무료 API 한도 초과 시: Flash-Lite 기준 월 1~3만 원 수준",
    meetingAgenda: null,
    ceoFeedback: null,
    errorMessage: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    logs: [
      {
        id: 1,
        taskId: "DEMO-001",
        agentRole: "재무 분석가 AI",
        stepTitle: "0원 파일럿 기준 재무 분석",
        content:
          "기보유 오라클 무료 서버와 `hideawaylab.kr`을 활용해 파일럿 추가 비용은 **0원**입니다.",
        createdAt: new Date().toISOString(),
      },
      {
        id: 2,
        taskId: "DEMO-001",
        agentRole: "품질 리뷰어 AI",
        stepTitle: "검수 통과 (92점)",
        content:
          "**판정**: ✅ 통과 (PASS) · **92 / 100점**\n불필요한 유료 비용 없이 0원 파일럿 목표를 정확히 충족했습니다.",
        createdAt: new Date().toISOString(),
      },
    ],
    messageCount: 0,
    appVersionCount: 0,
  },
];

interface WorkspaceDashboardProps {
  mode: "authenticated" | "guest" | "preview";
  ceoEmail?: string;
  guestQuota?: GuestQuotaStatus | null;
  providerStatuses?: ProviderStatusInfo[];
  initialPipeline?: PipelineType;
  initialTasks?: WorkspaceTaskRecord[];
  hasGeminiApiKey?: boolean;
  onExitPreview?: () => void;
}

export function WorkspaceDashboard({
  mode,
  ceoEmail,
  guestQuota: initialGuestQuota = null,
  providerStatuses = [],
  initialPipeline = "app",
  initialTasks = [],
  hasGeminiApiKey = false,
  onExitPreview,
}: WorkspaceDashboardProps) {
  const router = useRouter();
  const isCeo = mode === "authenticated";
  const isGuest = mode === "guest";
  const isAuthenticated = isCeo || isGuest;
  const isOpenAiConnected =
    isCeo &&
    providerStatuses.some((p) => p.id === "openai" && p.configured);

  const [tasks, setTasks] = useState<WorkspaceTaskRecord[]>(
    isAuthenticated ? initialTasks : previewTasks
  );
  const [guestQuota, setGuestQuota] = useState<GuestQuotaStatus | null>(
    initialGuestQuota
  );
  const [previewOpenTaskId, setPreviewOpenTaskId] = useState<string | null>(
    null
  );

  // Command Bar inputs
  const [projectType, setProjectType] = useState<ProjectType>(
    initialPipeline === "youtube" ? "youtube" : "app"
  );
  const [category, setCategory] = useState<TaskCategory>(
    initialPipeline === "youtube" ? "유튜브 · 영상 제작" : "앱 · 서비스 개발"
  );

  // Sync active pipeline smoothly when switching top quick-tabs (/workspace?pipeline=app <-> youtube)
  useEffect(() => {
    setProjectType(initialPipeline === "youtube" ? "youtube" : "app");
    setCategory(
      initialPipeline === "youtube" ? "유튜브 · 영상 제작" : "앱 · 서비스 개발"
    );
  }, [initialPipeline]);
  const [directive, setDirective] = useState("");
  const [collabMode, setCollabMode] = useState<TaskMode>("fast");
  const [leaderModel, setLeaderModel] = useState<LeaderModelId>(
    isGuest ? "gemini-3.5-flash-lite" : "gemini-4-hydrogen"
  );
  const [workerModel, setWorkerModel] = useState<WorkerModelId>(
    "gemini-3.5-flash-lite"
  );
  const [crossCheckEnabled, setCrossCheckEnabled] = useState<boolean>(isCeo);
  const [maxReviewRounds, setMaxReviewRounds] = useState<number>(2);
  const [referenceUrlsInput, setReferenceUrlsInput] = useState("");
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [showToolsRow, setShowToolsRow] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // List filters
  const [filterType, setFilterType] = useState<"전체" | ProjectType>("전체");
  const [filterCategory, setFilterCategory] = useState<"전체" | TaskCategory>(
    "전체"
  );
  const [searchQuery, setSearchQuery] = useState("");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedTaskIds, setSelectedTaskIds] = useState<string[]>([]);
  const [isDeletingTasks, setIsDeletingTasks] = useState(false);

  // If preview mode opened a card, render the full-width detail view
  if (!isAuthenticated && previewOpenTaskId) {
    const target = tasks.find((t) => t.id === previewOpenTaskId);
    if (target) {
      return (
        <ProjectDetailWorkspace
          mode="preview"
          initialTask={target}
          initialMessages={[]}
          initialApps={[]}
          hasGeminiApiKey={false}
          onBackToList={() => setPreviewOpenTaskId(null)}
        />
      );
    }
  }

  const toggleSelectTask = (taskId: string) => {
    setSelectedTaskIds((prev) =>
      prev.includes(taskId)
        ? prev.filter((id) => id !== taskId)
        : [...prev, taskId]
    );
  };

  const handleDeleteTasks = async (ids: string[]) => {
    if (!isAuthenticated || ids.length === 0 || isDeletingTasks) return;
    const confirmMsg =
      ids.length === 1
        ? `선택한 프로젝트(${ids[0]})와 내부 대화·생성물을 삭제할까요?`
        : `선택한 프로젝트 ${ids.length}건과 내부 대화·생성물을 모두 삭제할까요?`;
    if (!window.confirm(confirmMsg)) return;

    setIsDeletingTasks(true);
    setActionError(null);
    try {
      const res = await fetch("/api/workspace/tasks", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok) {
        setActionError(data.error ?? "프로젝트 삭제에 실패했습니다.");
        return;
      }
      const deletedSet = new Set(ids);
      setTasks((prev) => prev.filter((t) => !deletedSet.has(t.id)));
      setSelectedTaskIds((prev) => prev.filter((id) => !deletedSet.has(id)));
    } catch {
      setActionError("프로젝트 삭제 중 네트워크 오류가 발생했습니다.");
    } finally {
      setIsDeletingTasks(false);
    }
  };

  const isPaidModeSelected =
    isCeo && (isPaidModelId(leaderModel) || isPaidModelId(workerModel));

  function handleSelectFreeTier() {
    setLeaderModel("gemini-4-hydrogen");
    setWorkerModel("gemini-3.5-flash-lite");
  }

  function handleSelectPaidChatGptTier() {
    if (!isOpenAiConnected) return;
    setLeaderModel("provider:openai-astra");
    setWorkerModel("provider:openai-sol");
    setCrossCheckEnabled(true);
  }

  function handleSwitchProjectType(nextType: ProjectType) {
    setProjectType(nextType);
    if (nextType === "youtube") {
      setCategory("유튜브 · 영상 제작");
    } else if (nextType === "general") {
      setCategory("일반 질문 · 리서치");
    } else if (nextType === "app") {
      setCategory("앱 · 서비스 개발");
    }
  }

  async function handleExitGuest() {
    await fetch("/api/workspace/guest", { method: "DELETE" });
    router.push("/workspace");
    router.refresh();
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null;
    if (!file) return;
    if (file.size > MAX_CLIENT_FILE_BYTES) {
      setActionError("첨부 파일은 최대 5MB까지만 업로드할 수 있습니다.");
      e.target.value = "";
      return;
    }
    setActionError(null);
    setAttachedFile(file);
    setShowToolsRow(true);
  }

  function clearAttachedFile() {
    setAttachedFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  async function handleAddDirective(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = directive.trim();
    if (!trimmed) return;
    setActionError(null);

    if (!isAuthenticated) {
      const now = new Date().toISOString();
      const id = `DEMO-00${tasks.length + 1}`;
      const demoTask: WorkspaceTaskRecord = {
        id,
        title: trimmed.length > 36 ? `${trimmed.slice(0, 36)}…` : trimmed,
        projectType,
        pipelineType: projectType === "youtube" ? "youtube" : "app",
        ownerType: "ceo",
        guestSessionId: null,
        category,
        directive: trimmed,
        mode: collabMode,
        model: `${leaderModel} / ${workerModel}`,
        leaderModel,
        workerModel,
        maxReviewRounds,
        reviewRounds: 1,
        reviewScore: 89,
        reviewVerdict: "PASS",
        referenceUrls: [],
        attachmentName: attachedFile?.name ?? null,
        attachmentMime: attachedFile?.type ?? null,
        status: "승인 대기",
        finalReport:
          "## 미리보기 안내\n대표자 로그인 후 실행하면 6인 AI 팀이 실제 보고서를 생성하고 상세 작업실로 바로 이동합니다.",
        financeSummary: "추가 비용: 0원 (미리보기)",
        meetingAgenda: null,
        ceoFeedback: null,
        errorMessage: null,
        createdAt: now,
        updatedAt: now,
        logs: [],
      };
      setTasks((prev) => [demoTask, ...prev]);
      setDirective("");
      setPreviewOpenTaskId(id);
      return;
    }

    setIsSubmitting(true);
    try {
      const formData = new FormData();
      formData.append("directive", trimmed);
      formData.append("projectType", projectType);
      formData.append("category", category);
      formData.append("mode", collabMode);
      formData.append("leaderModel", leaderModel);
      formData.append("workerModel", workerModel);
      formData.append("maxReviewRounds", String(maxReviewRounds));
      formData.append("crossCheck", String(isCeo && crossCheckEnabled));
      if (referenceUrlsInput.trim()) {
        formData.append("referenceUrls", referenceUrlsInput.trim());
      }
      if (attachedFile) {
        formData.append("attachment", attachedFile);
      }

      const res = await fetch("/api/workspace/tasks", {
        method: "POST",
        body: formData,
      });
      const data = (await res.json()) as {
        task?: WorkspaceTaskRecord;
        guestQuota?: GuestQuotaStatus | null;
        error?: string;
      };
      if (data.guestQuota) {
        setGuestQuota(data.guestQuota);
      }
      if (!res.ok || !data.task) {
        setActionError(data.error ?? "프로젝트 생성 중 오류가 발생했습니다.");
        return;
      }

      // Immediately jump straight into the new project's dedicated detail workspace!
      router.push(`/workspace/${data.task.id}`);
      router.refresh();
    } catch {
      setActionError("서버와 통신하지 못했습니다. 잠시 후 다시 시도해 주세요.");
    } finally {
      setIsSubmitting(false);
    }
  }

  function formatTime(iso: string): string {
    try {
      return new Intl.DateTimeFormat("ko-KR", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(iso));
    } catch {
      return "";
    }
  }

  const filteredTasks = tasks.filter((task) => {
    const matchesType =
      filterType === "전체" || task.projectType === filterType;
    const matchesCategory =
      filterCategory === "전체" || task.category === filterCategory;
    const q = searchQuery.trim().toLowerCase();
    const matchesQuery =
      !q ||
      task.title.toLowerCase().includes(q) ||
      task.directive.toLowerCase().includes(q) ||
      task.id.toLowerCase().includes(q);
    return matchesType && matchesCategory && matchesQuery;
  });

  const statusCounts: Record<"전체" | TaskStatus, number> = {
    전체: tasks.length,
    "진행 중": tasks.filter((t) => t.status === "진행 중").length,
    "회의 소집": tasks.filter((t) => t.status === "회의 소집").length,
    "승인 대기": tasks.filter((t) => t.status === "승인 대기").length,
    완료: tasks.filter((t) => t.status === "완료").length,
    오류: tasks.filter((t) => t.status === "오류").length,
  };

  return (
    <div className="min-h-screen bg-[#090a0c] text-zinc-100">
      <header className="sticky top-0 z-40 border-b border-white/8 bg-[#090a0c]/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-6">
          <div className="flex items-center gap-3">
            <BrandMark />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-white">
                  Hideaway AI Workspace
                </span>
                {isCeo ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                    <ShieldCheck className="h-3 w-3" />
                    CEO AUTHENTICATED
                  </span>
                ) : isGuest ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-sky-400/35 bg-sky-500/15 px-2.5 py-0.5 text-[10px] font-medium text-sky-200">
                    <Sparkles className="h-3 w-3" />
                    게스트 체험 · 오늘 남음{" "}
                    {guestQuota ? `${guestQuota.remaining}/${guestQuota.limit}회` : "3/3회"}
                  </span>
                ) : (
                  <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                    PREVIEW MODE
                  </span>
                )}
              </div>
              <p className="text-[11px] text-zinc-500">
                {isCeo
                  ? `${ceoEmail ?? "CEO"} · 앱 개발 & 유튜브 제작 듀얼 파이프라인`
                  : isGuest
                    ? "게스트 전용 격리 워크스페이스 · 무료 경량 모델 1일 3회 체험"
                    : "공개 UI 미리보기 (실제 AI 협업은 게스트 체험 또는 CEO 로그인 후 가능)"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAuthenticated && (
              <Link
                href="/history"
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-200 transition hover:bg-sky-500/20"
              >
                <History className="h-3.5 w-3.5" />
                <span>히스토리</span>
              </Link>
            )}
            {isCeo ? (
              <form action={logoutAction}>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-zinc-300 transition hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-200"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>로그아웃</span>
                </button>
              </form>
            ) : isGuest ? (
              <button
                type="button"
                onClick={() => void handleExitGuest()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-zinc-300 transition hover:bg-white/10"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>게스트 종료 · CEO 로그인</span>
              </button>
            ) : (
              onExitPreview && (
                <button
                  type="button"
                  onClick={onExitPreview}
                  className="rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-zinc-300 transition hover:bg-white/10"
                >
                  로그인 화면으로
                </button>
              )
            )}
            <Link
              href="/"
              className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-zinc-400 transition hover:text-white"
            >
              홈으로
            </Link>
          </div>
        </div>
        <NavbarQuickTabs />
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        {/* Multi-AI Cross-Check Provider Status Strip (CEO view) */}
        {isCeo && providerStatuses.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#0e1117]/90 px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] font-semibold text-zinc-400">
                MULTI-AI ENGINE
              </span>
              {providerStatuses.map((p) => (
                <span
                  key={p.id}
                  title={`${p.label} (${p.defaultModel}) · ${p.tierNote}${p.configured ? "" : ` — 서버 .env.local에 ${p.envKeyName} 추가 시 자동 연결`}`}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                    p.configured
                      ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-200"
                      : "border-white/10 bg-white/[0.03] text-zinc-500"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      p.configured ? "bg-emerald-400" : "bg-zinc-600"
                    }`}
                  />
                  <span>{p.shortLabel}</span>
                  <span className="text-[10px] opacity-80">
                    {p.configured ? "연결됨" : "미연결"}
                  </span>
                </span>
              ))}
            </div>
            <span className="text-[11px] text-zinc-500">
              {providerStatuses.filter((p) => p.configured).length >= 2
                ? "이종 AI 모델 상호 크로스체크 활성화 중"
                : "0원 모드: Gemini High 독립 감사관 크로스체크 가동 (타사 키 추가 시 자동 3사 토론)"}
            </span>
          </div>
        )}

        {isAuthenticated && !hasGeminiApiKey && (
          <div className="flex items-start gap-3 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4 text-xs leading-relaxed text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <div>
              <p className="font-semibold text-amber-100">
                GEMINI_API_KEY가 아직 서버에 설정되지 않았습니다
              </p>
              <p className="mt-1 text-amber-200/80">
                오라클 서버 <code>~/hideawaylab-web/.env.local</code>에{" "}
                <code>GEMINI_API_KEY=...</code>를 추가하고 재시작해 주세요.
              </p>
            </div>
          </div>
        )}

        {/* CEO Command Bar */}
        <section className="rounded-2xl border border-emerald-400/25 bg-gradient-to-br from-[#101616] to-[#0e1015] p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-300">
              <Sparkles className="h-4 w-4" />
              <span>새 프로젝트 · 업무 지시</span>
            </div>

            {/* Pipeline & Project Type Selector: App / YouTube / General */}
            <div className="inline-flex flex-wrap rounded-xl border border-white/12 bg-black/45 p-1 text-xs">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => handleSwitchProjectType("app")}
                className={`rounded-lg px-3 py-1.5 font-medium transition ${
                  projectType === "app"
                    ? "bg-emerald-500/25 text-emerald-100"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                🚀 앱 개발 파이프라인
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => handleSwitchProjectType("youtube")}
                className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-medium transition ${
                  projectType === "youtube"
                    ? "bg-rose-500/25 text-rose-100"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Clapperboard className="h-3.5 w-3.5" />
                <span>유튜브 제작 파이프라인</span>
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => handleSwitchProjectType("general")}
                className={`rounded-lg px-3 py-1.5 font-medium transition ${
                  projectType === "general"
                    ? "bg-sky-500/25 text-sky-100"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                💬 일반 프로젝트 · 질문
              </button>
            </div>
          </div>

          <h1 className="mt-3 text-xl font-bold text-white">
            {projectType === "youtube"
              ? "유튜브에 업로드할 영상 주제·사진·소재를 지시하세요"
              : projectType === "general"
                ? "일반 질문이나 비즈니스 과제를 지시하세요"
                : "0원 파일럿으로 만들 앱·서비스 아이디어를 지시하세요"}
          </h1>
          <p className="mt-1 text-xs text-zinc-400">
            {projectType === "youtube"
              ? "3초 후킹 오프닝, 나레이션 대본, 타임코드 자막 스토리보드, 썸네일 문구, SEO 태그 기획 후 상세 작업실에서 사진·영상 업로드 기반 1080p MP4 자동 렌더링까지 바로 완료합니다."
              : projectType === "general"
                ? "앱 개발로 억지 연결하지 않고 질문 자체에 정확히 답합니다. 완료 후 상세 창으로 바로 이동해 연속 대화를 이어갈 수 있습니다."
                : "기보유 무료 서버(오라클·hideawaylab.kr) 기준으로 0원 파일럿 기획과 재무 분석을 완료한 뒤, 상세 창에서 바로 앱 코드까지 생성할 수 있습니다."}
          </p>

          {/* CEO-only Free (0원) vs Paid (ChatGPT API) Quality Comparison Switcher */}
          {isCeo && (
            <div
              className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs ${
                isPaidModeSelected
                  ? "border-amber-400/40 bg-amber-500/10"
                  : "border-emerald-400/25 bg-black/35"
              }`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-zinc-200">
                  CEO AI 버전 선택
                </span>
                <div className="inline-flex rounded-lg border border-white/12 bg-black/55 p-0.5">
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={handleSelectFreeTier}
                    className={`rounded-md px-3 py-1 font-semibold transition ${
                      !isPaidModeSelected
                        ? "bg-emerald-500/25 text-emerald-100"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    🆓 무료 버전 (0원 · Gemini)
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting || !isOpenAiConnected}
                    onClick={handleSelectPaidChatGptTier}
                    title={
                      isOpenAiConnected
                        ? "최신 유료 OpenAI GPT-6 (6.3 Astra / 6.2 Sol)로 실행하고 Gemini와 교차 검증합니다."
                        : "오라클 서버 .env.local에 OPENAI_API_KEY를 설정하고 재시작하면 활성화됩니다."
                    }
                    className={`rounded-md px-3 py-1 font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                      isPaidModeSelected
                        ? "bg-amber-400/25 text-amber-100"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    💎 유료 버전 (GPT-6 API
                    {isOpenAiConnected ? "" : " · 미연결"})
                  </button>
                </div>
              </div>
              <span
                className={`text-[11px] ${
                  isPaidModeSelected ? "text-amber-200" : "text-zinc-400"
                }`}
              >
                {isPaidModeSelected
                  ? "유료 과금 활성 · GPT-6.3 Astra / 6.2 Sol + Gemini 크로스체크 (CEO 전용 · 게스트 차단)"
                  : "0원 무료 모드 · 유료 OpenAI 호출 완전 차단 (게스트는 항상 무료 버전 고정)"}
              </span>
            </div>
          )}

          {isGuest && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-400/25 bg-sky-500/10 px-3.5 py-2 text-[11px] text-sky-200">
              <span>
                🆓 게스트 체험 모드는 <strong>무료 경량 버전(Flash-Lite)</strong>
                으로만 안전하게 실행됩니다. (유료 API 접근 차단)
              </span>
            </div>
          )}

          <form onSubmit={handleAddDirective} className="mt-4 space-y-3">
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                type="text"
                value={directive}
                onChange={(e) => setDirective(e.target.value)}
                disabled={isSubmitting}
                placeholder={
                  projectType === "youtube"
                    ? "예: 직장인 10분 자취 요리 쇼츠(9:16, 45초) — 첨부 사진 3장으로 후킹 대본, 컷별 자막, 썸네일 카피, 유튜브 SEO 태그 만들어 줘"
                    : projectType === "general"
                      ? "예: 1인 사업자가 종합소득세 신고 전에 매달 챙겨야 할 경비 정리 체크리스트와 절세 팁 정리해 줘"
                      : "예: 1인 사업자용 영수증·경비 정리 파일럿 웹앱 기획하고 0원 출시 방안 분석해 줘"
                }
                className="flex-1 rounded-xl border border-white/12 bg-black/40 px-4 py-3 text-sm text-white placeholder:text-zinc-500 focus:border-emerald-400/60 focus:outline-none disabled:opacity-60"
              />
              <button
                type="submit"
                disabled={isSubmitting || !directive.trim()}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-3 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>6인 AI 협업 중...</span>
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    <span>지시 시작</span>
                  </>
                )}
              </button>
            </div>

            {/* Category, Mode, Tiered Models (with Free options + auto-fallback), Tools */}
            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
              <label className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-black/30 px-3 py-1.5 text-zinc-400">
                <FolderKanban className="h-3.5 w-3.5 text-emerald-400" />
                <select
                  value={category}
                  disabled={isSubmitting}
                  onChange={(e) => setCategory(e.target.value as TaskCategory)}
                  className="bg-transparent font-medium text-zinc-100 focus:outline-none"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat} className="bg-[#101217]">
                      {cat}
                    </option>
                  ))}
                </select>
              </label>

              <div className="inline-flex rounded-xl border border-white/10 bg-black/30 p-1">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setCollabMode("fast")}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
                    collabMode === "fast"
                      ? "bg-emerald-500/20 text-emerald-200"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Zap className="h-3 w-3" />
                  <span>빠른 협업</span>
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setCollabMode("deep")}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
                    collabMode === "deep"
                      ? "bg-emerald-500/20 text-emerald-200"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Layers className="h-3 w-3" />
                  <span>정밀 6인</span>
                </button>
              </div>

              <label className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/20 bg-rose-500/[0.06] px-2.5 py-1.5 text-zinc-300">
                <span className="text-rose-300">PM·리뷰어</span>
                <select
                  value={leaderModel}
                  disabled={isSubmitting || isGuest}
                  onChange={(e) =>
                    setLeaderModel(e.target.value as LeaderModelId)
                  }
                  className="bg-transparent font-medium text-white focus:outline-none disabled:opacity-60"
                >
                  {isGuest ? (
                    <option
                      value="gemini-3.5-flash-lite"
                      className="bg-[#101217]"
                    >
                      Flash-Lite (게스트 무료 전용)
                    </option>
                  ) : (
                    <>
                      <option
                        value="gemini-4-hydrogen"
                        className="bg-[#101217]"
                      >
                        🆓 Hydrogen High (무료 최상위 · 429 폴백)
                      </option>
                      <option
                        value="gemini-3.5-flash-lite"
                        className="bg-[#101217]"
                      >
                        🆓 Flash-Lite (무료 · 가장 안정적)
                      </option>
                      <option
                        value="gemini-3.1-flash-lite"
                        className="bg-[#101217]"
                      >
                        🆓 3.1 Flash-Lite (무료 · 경량)
                      </option>
                      <option
                        value="provider:openai-astra"
                        disabled={!isOpenAiConnected}
                        className="bg-[#101217]"
                      >
                        💎 GPT-6.3 Astra (최상위 플래그십{" "}
                        {isOpenAiConnected ? "연결됨" : "키 미연결"})
                      </option>
                      <option
                        value="provider:openai-sol"
                        disabled={!isOpenAiConnected}
                        className="bg-[#101217]"
                      >
                        💎 GPT-6.2 Sol (밸런스 최강{" "}
                        {isOpenAiConnected ? "연결됨" : "키 미연결"})
                      </option>
                      <option
                        value="provider:openai-terra"
                        disabled={!isOpenAiConnected}
                        className="bg-[#101217]"
                      >
                        💎 GPT-6.1 Terra (시각·작문 특화{" "}
                        {isOpenAiConnected ? "연결됨" : "키 미연결"})
                      </option>
                      <option
                        value="provider:openai-luna"
                        disabled={!isOpenAiConnected}
                        className="bg-[#101217]"
                      >
                        💎 GPT-6 Luna (초고속 가성비{" "}
                        {isOpenAiConnected ? "연결됨" : "키 미연결"})
                      </option>
                      <option value="gemini-4-neon" className="bg-[#101217]">
                        💎 Gemini 4 Neon High (유료 Paid 전용)
                      </option>
                      <option value="gemini-4-argon" className="bg-[#101217]">
                        💎 Gemini 4 Argon (유료 Paid 전용)
                      </option>
                    </>
                  )}
                </select>
              </label>

              {isCeo && (
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setCrossCheckEnabled((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-medium transition ${
                    crossCheckEnabled
                      ? "border-indigo-400/45 bg-indigo-500/20 text-indigo-100"
                      : "border-white/10 bg-black/30 text-zinc-400 hover:text-zinc-200"
                  }`}
                  title="켜면 1차 보고서 작성 후 전략·기술 독립 감사 AI가 서로 크로스체크한 뒤 최종 통합합니다. 무료 모드에서는 0원 모델만, 유료 모드에서는 ChatGPT↔Gemini 교차검증을 사용합니다."
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>
                    {crossCheckEnabled
                      ? "크로스체크 감사 ON"
                      : "크로스체크 감사 OFF"}
                  </span>
                </button>
              )}

              <label className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-black/30 px-2.5 py-1.5 text-zinc-400">
                <span>실무 4인</span>
                <select
                  value={workerModel}
                  disabled={isSubmitting || isGuest}
                  onChange={(e) =>
                    setWorkerModel(e.target.value as WorkerModelId)
                  }
                  className="bg-transparent font-medium text-zinc-100 focus:outline-none disabled:opacity-60"
                >
                  {isGuest ? (
                    <option
                      value="gemini-3.5-flash-lite"
                      className="bg-[#101217]"
                    >
                      Flash-Lite (게스트 무료 전용)
                    </option>
                  ) : (
                    <>
                      <option
                        value="gemini-3.5-flash-lite"
                        className="bg-[#101217]"
                      >
                        🆓 Flash-Lite (무료 · 기본)
                      </option>
                      <option
                        value="gemini-3.1-flash-lite"
                        className="bg-[#101217]"
                      >
                        🆓 3.1 Flash-Lite (무료 · 경량)
                      </option>
                      <option
                        value="gemini-4-hydrogen"
                        className="bg-[#101217]"
                      >
                        🆓 Hydrogen (무료 상향 · 폴백)
                      </option>
                      <option
                        value="provider:openai-sol"
                        disabled={!isOpenAiConnected}
                        className="bg-[#101217]"
                      >
                        💎 GPT-6.2 Sol (밸런스 추천{" "}
                        {isOpenAiConnected ? "연결됨" : "키 미연결"})
                      </option>
                      <option
                        value="provider:openai-terra"
                        disabled={!isOpenAiConnected}
                        className="bg-[#101217]"
                      >
                        💎 GPT-6.1 Terra (시각·작문 가성비{" "}
                        {isOpenAiConnected ? "연결됨" : "키 미연결"})
                      </option>
                      <option
                        value="provider:openai-luna"
                        disabled={!isOpenAiConnected}
                        className="bg-[#101217]"
                      >
                        💎 GPT-6 Luna (초고속 경제형{" "}
                        {isOpenAiConnected ? "연결됨" : "키 미연결"})
                      </option>
                      <option
                        value="provider:openai-astra"
                        disabled={!isOpenAiConnected}
                        className="bg-[#101217]"
                      >
                        💎 GPT-6.3 Astra (최상위{" "}
                        {isOpenAiConnected ? "연결됨" : "키 미연결"})
                      </option>
                    </>
                  )}
                </select>
              </label>

              <label className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-black/30 px-2.5 py-1.5 text-zinc-400">
                <span>리뷰</span>
                <select
                  value={maxReviewRounds}
                  disabled={isSubmitting}
                  onChange={(e) => setMaxReviewRounds(Number(e.target.value))}
                  className="bg-transparent font-medium text-zinc-100 focus:outline-none"
                >
                  <option value={1} className="bg-[#101217]">
                    1회
                  </option>
                  <option value={2} className="bg-[#101217]">
                    2회 (추천)
                  </option>
                  <option value={3} className="bg-[#101217]">
                    3회
                  </option>
                </select>
              </label>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setShowToolsRow((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-medium transition ${
                  showToolsRow || attachedFile || referenceUrlsInput.trim()
                    ? "border-teal-400/40 bg-teal-500/15 text-teal-200"
                    : "border-white/12 bg-white/5 text-zinc-300 hover:bg-white/10"
                }`}
              >
                <Paperclip className="h-3.5 w-3.5" />
                <span>참고 파일 · URL 첨부</span>
              </button>
            </div>

            {projectType === "youtube" && (
              <div className="rounded-xl border border-rose-400/25 bg-rose-500/[0.07] px-3.5 py-2.5 text-[11px] leading-relaxed text-rose-100/90">
                🎬 <strong>여행 영상 · 대용량 클립 업로드 안내:</strong> 여러 개의
                큰 동영상(파일당 최대 300MB · 최대 25개)과 배경음악(BGM)은 위 5MB
                참고 첨부가 아니라, 먼저 영상 주제만 입력해 프로젝트를 시작하신 뒤
                바로 열리는{" "}
                <strong className="text-white">
                  [유튜브 스튜디오 PRO] 클립 보관함
                </strong>
                에서 분할 업로드하고 제목·자막·스타일을 직접 수정하실 수 있습니다.
              </div>
            )}

            {(showToolsRow || attachedFile || referenceUrlsInput.trim()) && (
              <div className="grid gap-3 rounded-xl border border-teal-400/20 bg-black/35 p-3.5 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="flex items-center gap-1.5 text-[11px] font-medium text-teal-300">
                    <Paperclip className="h-3.5 w-3.5" />
                    <span>첨부 파일 (이미지 · PDF · TXT/CSV/MD, 최대 5MB)</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      ref={fileInputRef}
                      type="file"
                      disabled={isSubmitting}
                      accept="image/png,image/jpeg,image/webp,image/gif,application/pdf,.txt,.md,.csv,.json"
                      onChange={handleFileChange}
                      className="block w-full text-xs text-zinc-400 file:mr-2.5 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-zinc-100 hover:file:bg-white/15"
                    />
                    {attachedFile && (
                      <button
                        type="button"
                        onClick={clearAttachedFile}
                        className="rounded-lg border border-white/10 p-1.5 text-zinc-400 hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="refUrls"
                    className="flex items-center gap-1.5 text-[11px] font-medium text-teal-300"
                  >
                    <Globe className="h-3.5 w-3.5" />
                    <span>참고 URL 실시간 분석 (최대 2개)</span>
                  </label>
                  <input
                    id="refUrls"
                    type="text"
                    disabled={isSubmitting}
                    value={referenceUrlsInput}
                    onChange={(e) => setReferenceUrlsInput(e.target.value)}
                    placeholder="https://example.com"
                    className="w-full rounded-lg border border-white/12 bg-black/50 px-3 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:border-teal-400/60 focus:outline-none"
                  />
                </div>
              </div>
            )}
          </form>

          {isSubmitting && (
            <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-emerald-400/20 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
              <span>
                6인 AI 팀이 협업·리뷰를 진행 중입니다. (Hydrogen 한도 도달 시
                Flash-Lite로 자동 전환) 완료되면 프로젝트 상세 창으로 바로
                이동합니다...
              </span>
            </div>
          )}

          {actionError && (
            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-400/25 bg-red-500/10 px-4 py-3 text-xs text-red-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
              <span>{actionError}</span>
            </div>
          )}
        </section>

        {/* Status Summary */}
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {(["전체", "회의 소집", "승인 대기", "완료", "오류"] as const).map(
            (label) => {
              const isUrgentMeeting =
                label === "회의 소집" && statusCounts["회의 소집"] > 0;
              return (
                <div
                  key={label}
                  className={`rounded-2xl border p-4 ${
                    isUrgentMeeting
                      ? "border-rose-400/45 bg-rose-500/10"
                      : "border-white/8 bg-[#101217]"
                  }`}
                >
                  <p
                    className={`text-xs ${
                      isUrgentMeeting
                        ? "font-semibold text-rose-300"
                        : "text-zinc-500"
                    }`}
                  >
                    {isUrgentMeeting ? "🚨 회의 소집" : label}
                  </p>
                  <p className="mt-1 text-2xl font-bold text-white">
                    {statusCounts[label]}
                  </p>
                </div>
              );
            }
          )}
        </section>

        {/* Full-Width Project Hub List — Clicking opens dedicated /workspace/[id] room */}
        <section className="space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-semibold text-white">
                프로젝트 목록 ({filteredTasks.length}/{tasks.length})
              </h2>
              <p className="text-xs text-zinc-500">
                프로젝트 카드를 클릭하면 상세 보고서 · 연속 대화 · 앱 생성 전용
                작업실로 바로 이동합니다.
              </p>
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="프로젝트 제목 · 지시 검색..."
                className="w-full rounded-xl border border-white/10 bg-[#101217] py-2 pl-8 pr-3 text-xs text-white placeholder:text-zinc-500 focus:border-emerald-400/50 focus:outline-none"
              />
            </div>
          </div>

          {/* Type + Category Filters + Multi-Select Bulk Delete Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-full border border-white/10 bg-black/40 p-0.5 text-[11px]">
                {(
                  [
                    { id: "전체", label: "전체 유형" },
                    { id: "app", label: "🚀 앱 개발" },
                    { id: "youtube", label: "🎬 유튜브" },
                    { id: "general", label: "💬 일반" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setFilterType(item.id)}
                    className={`rounded-full px-3 py-1 transition ${
                      filterType === item.id
                        ? "bg-white/15 font-medium text-white"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(["전체", ...CATEGORIES] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setFilterCategory(cat)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] transition ${
                      filterCategory === cat
                        ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
                        : "border-white/8 bg-white/[0.02] text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>

            {isAuthenticated && filteredTasks.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const visibleIds = filteredTasks.map((t) => t.id);
                    const allSelected = visibleIds.every((id) =>
                      selectedTaskIds.includes(id)
                    );
                    setSelectedTaskIds(allSelected ? [] : visibleIds);
                  }}
                  className="rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:bg-white/10 hover:text-white"
                >
                  {filteredTasks.every((t) => selectedTaskIds.includes(t.id))
                    ? "전체 선택 해제"
                    : "현재 목록 전체 선택"}
                </button>

                {selectedTaskIds.length > 0 && (
                  <button
                    type="button"
                    disabled={isDeletingTasks}
                    onClick={() => void handleDeleteTasks(selectedTaskIds)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-400/45 bg-red-500/20 px-3 py-1.5 text-[11px] font-bold text-red-100 transition hover:bg-red-500/30 disabled:opacity-50"
                  >
                    {isDeletingTasks ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                    <span>선택 삭제 ({selectedTaskIds.length})</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {filteredTasks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/12 bg-[#101217]/50 p-12 text-center text-xs text-zinc-400">
              <Bot className="mx-auto h-8 w-8 text-zinc-600" />
              <p className="mt-3 text-sm font-medium text-zinc-300">
                표시할 프로젝트가 없습니다
              </p>
              <p className="mt-1 text-zinc-500">
                상단에서 일반 질문이나 0원 파일럿 앱 프로젝트를 새로 지시해
                보세요.
              </p>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {filteredTasks.map((task) => {
                const isSelected = selectedTaskIds.includes(task.id);
                const cardTopContent = (
                  <>
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          {isAuthenticated && (
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectTask(task.id)}
                              onClick={(e) => e.stopPropagation()}
                              aria-label={`${task.title} 선택`}
                              className="h-3.5 w-3.5 cursor-pointer rounded border-white/25 bg-black/60 accent-emerald-400"
                            />
                          )}
                          <span className="font-mono text-[11px] text-zinc-500">
                            {task.id}
                          </span>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                              task.projectType === "youtube"
                                ? "bg-rose-500/15 text-rose-300"
                                : task.projectType === "general"
                                  ? "bg-sky-500/15 text-sky-300"
                                  : "bg-emerald-500/15 text-emerald-300"
                            }`}
                          >
                            {task.projectType === "youtube"
                              ? "유튜브"
                              : task.projectType === "general"
                                ? "일반"
                                : "앱"}
                          </span>
                          {isCeo && (
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                isPaidModelId(task.leaderModel) ||
                                isPaidModelId(task.workerModel)
                                  ? "bg-amber-500/20 text-amber-200"
                                  : "bg-white/8 text-zinc-400"
                              }`}
                            >
                              {isPaidModelId(task.leaderModel) ||
                              isPaidModelId(task.workerModel)
                                ? "💎 유료"
                                : "🆓 무료"}
                            </span>
                          )}
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            task.status === "완료"
                              ? "bg-emerald-500/15 text-emerald-300"
                              : task.status === "회의 소집"
                                ? "bg-rose-500/20 text-rose-200"
                                : task.status === "승인 대기"
                                  ? "bg-amber-500/15 text-amber-300"
                                  : task.status === "오류"
                                    ? "bg-red-500/15 text-red-300"
                                    : "bg-sky-500/15 text-sky-300"
                          }`}
                        >
                          {task.status === "완료" ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : task.status === "회의 소집" ? (
                            <BellRing className="h-3 w-3" />
                          ) : task.status === "오류" ? (
                            <AlertTriangle className="h-3 w-3" />
                          ) : (
                            <Clock className="h-3 w-3" />
                          )}
                          {task.status}
                        </span>
                      </div>

                      {isAuthenticated ? (
                        <Link
                          href={`/workspace/${task.id}`}
                          className="block"
                        >
                          <h3 className="mt-3 line-clamp-2 break-keep text-base font-semibold text-white group-hover:text-emerald-200">
                            {task.title}
                          </h3>
                          <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-zinc-400">
                            {task.directive}
                          </p>
                        </Link>
                      ) : (
                        <>
                          <h3 className="mt-3 line-clamp-2 break-keep text-base font-semibold text-white group-hover:text-emerald-200">
                            {task.title}
                          </h3>
                          <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-zinc-400">
                            {task.directive}
                          </p>
                        </>
                      )}
                    </div>

                    <div className="mt-5 space-y-2.5 border-t border-white/8 pt-3 text-[11px] text-zinc-500">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-white/6 px-2 py-0.5 text-zinc-300">
                          {task.category}
                        </span>
                        {task.reviewScore !== null && (
                          <span className="text-emerald-300">
                            리뷰 {task.reviewScore}점
                          </span>
                        )}
                        {(task.messageCount ?? 0) > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-sky-300">
                            <MessageCircle className="h-3 w-3" />
                            대화 {task.messageCount}
                          </span>
                        )}
                        {(task.appVersionCount ?? 0) > 0 && (
                          <span className="inline-flex items-center gap-0.5 text-emerald-300">
                            <Rocket className="h-3 w-3" />
                            앱 v{task.appVersionCount}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span>{formatTime(task.updatedAt)}</span>
                        <div className="flex items-center gap-2">
                          {isAuthenticated && (
                            <button
                              type="button"
                              disabled={isDeletingTasks}
                              onClick={() => void handleDeleteTasks([task.id])}
                              className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 text-[11px] text-zinc-400 transition hover:border-red-400/40 hover:bg-red-500/15 hover:text-red-200 disabled:opacity-40"
                              title="이 프로젝트 삭제"
                            >
                              <Trash2 className="h-3 w-3" />
                              <span>삭제</span>
                            </button>
                          )}
                          {isAuthenticated ? (
                            <Link
                              href={`/workspace/${task.id}`}
                              className="inline-flex items-center gap-1 font-medium text-emerald-300 transition group-hover:translate-x-0.5"
                            >
                              <span>상세 작업실 열기</span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </Link>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-medium text-emerald-300 transition group-hover:translate-x-0.5">
                              <span>상세 작업실 열기</span>
                              <ArrowRight className="h-3.5 w-3.5" />
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </>
                );

                const cardClasses = `group flex flex-col justify-between rounded-2xl border p-5 text-left transition ${
                  isSelected
                    ? "border-red-400/55 bg-red-500/[0.06]"
                    : task.status === "회의 소집"
                      ? "border-rose-400/40 bg-[#151016] hover:border-rose-400/70"
                      : "border-white/8 bg-[#101217] hover:border-emerald-400/40 hover:bg-[#131720]"
                }`;

                if (isAuthenticated) {
                  return (
                    <div key={task.id} className={cardClasses}>
                      {cardTopContent}
                    </div>
                  );
                }

                return (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => setPreviewOpenTaskId(task.id)}
                    className={cardClasses}
                  >
                    {cardTopContent}
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
