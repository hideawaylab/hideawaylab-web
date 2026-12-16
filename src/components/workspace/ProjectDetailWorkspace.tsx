"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  BellRing,
  Bot,
  Calculator,
  Check,
  CheckCircle2,
  Clapperboard,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  History,
  Loader2,
  LogOut,
  MessageCircle,
  MessageSquarePlus,
  MessagesSquare,
  Monitor,
  Paperclip,
  Printer,
  RefreshCw,
  Rocket,
  Send,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react";
import { BrandMark } from "@/components/Navbar";
import { NavbarQuickTabs } from "@/components/NavbarQuickTabs";
import { logoutAction } from "@/app/workspace/actions";
import { MarkdownRenderer } from "./MarkdownRenderer";
import { YoutubeStudioPanel } from "./YoutubeStudioPanel";
import { SandboxedAppFrame } from "@/components/apps/SandboxedAppFrame";
import { stripSandboxedShim } from "@/lib/app-html";
import { isPaidModelId, type ProviderStatusInfo } from "@/lib/ai-providers";
import type { YoutubeRenderEnvironment } from "@/lib/youtube-studio";
import type {
  AgentRoleName,
  GeneratedAppRecord,
  GuestQuotaStatus,
  ProjectMessageRecord,
  WorkspaceTaskRecord,
  YoutubeVideoRecord,
} from "@/lib/db";

const FOLLOWUP_ROLES: readonly AgentRoleName[] = [
  "총괄 PM AI",
  "기획 · 리서치 AI",
  "개발 AI",
  "마케팅 · 카피 AI",
  "재무 분석가 AI",
  "품질 리뷰어 AI",
] as const;

const roleBadgeStyles: Record<AgentRoleName, string> = {
  "총괄 PM AI": "border-emerald-400/30 bg-emerald-500/10 text-emerald-300",
  "품질 리뷰어 AI": "border-rose-400/30 bg-rose-500/10 text-rose-300",
  "재무 분석가 AI": "border-cyan-400/30 bg-cyan-500/10 text-cyan-300",
  "기획 · 리서치 AI": "border-sky-400/30 bg-sky-500/10 text-sky-300",
  "개발 AI": "border-amber-400/30 bg-amber-500/10 text-amber-300",
  "마케팅 · 카피 AI": "border-violet-400/30 bg-violet-500/10 text-violet-300",
  "AI 팀 토론": "border-orange-400/30 bg-orange-500/10 text-orange-200",
  "실무 도구": "border-teal-400/30 bg-teal-500/10 text-teal-200",
  대표자: "border-white/25 bg-white/10 text-white",
};

interface ProjectDetailWorkspaceProps {
  mode: "authenticated" | "guest" | "preview";
  ceoEmail?: string;
  guestQuota?: GuestQuotaStatus | null;
  providerStatuses?: ProviderStatusInfo[];
  initialTask: WorkspaceTaskRecord;
  initialMessages: ProjectMessageRecord[];
  initialApps: GeneratedAppRecord[];
  initialVideos?: YoutubeVideoRecord[];
  youtubeRenderEnv?: YoutubeRenderEnvironment | null;
  hasGeminiApiKey: boolean;
  onBackToList?: () => void;
}

export function ProjectDetailWorkspace({
  mode,
  ceoEmail,
  guestQuota = null,
  providerStatuses = [],
  initialTask,
  initialMessages,
  initialApps,
  initialVideos = [],
  youtubeRenderEnv = null,
  hasGeminiApiKey,
  onBackToList,
}: ProjectDetailWorkspaceProps) {
  const router = useRouter();
  const isCeo = mode === "authenticated";
  const isGuest = mode === "guest";
  const isAuthenticated = isCeo || isGuest;

  const isClaudeConnected =
    isCeo &&
    providerStatuses.some((p) => p.id === "anthropic" && p.configured);
  const isOpenAiConnected =
    isCeo && providerStatuses.some((p) => p.id === "openai" && p.configured);
  const isOpenRouterConnected =
    isCeo &&
    providerStatuses.some((p) => p.id === "openrouter" && p.configured);
  const hasAnyAiKey = hasGeminiApiKey || isOpenAiConnected;
  const isTaskPaidTier =
    isCeo &&
    (isPaidModelId(initialTask.leaderModel) ||
      isPaidModelId(initialTask.workerModel));

  const [task, setTask] = useState<WorkspaceTaskRecord>(initialTask);
  const [messages, setMessages] =
    useState<ProjectMessageRecord[]>(initialMessages);
  const [apps, setApps] = useState<GeneratedAppRecord[]>(initialApps);
  const [selectedAppId, setSelectedAppId] = useState<number | null>(
    initialApps[0]?.id ?? null
  );

  const [activeTab, setActiveTab] = useState<
    "report" | "chat" | "app" | "youtube" | "finance" | "logs"
  >(initialTask.projectType === "youtube" ? "youtube" : "report");

  // Follow-up chat state
  const [chatInput, setChatInput] = useState("");
  const [chatAgent, setChatAgent] = useState<AgentRoleName>("총괄 PM AI");
  const [chatModel, setChatModel] = useState<string>(
    isGuest
      ? "gemini-3.5-flash-lite"
      : isTaskPaidTier && isOpenAiConnected
        ? "provider:openai-sol"
        : "gemini-4-hydrogen"
  );
  const [chatTeamDiscussion, setChatTeamDiscussion] = useState(false);
  const [isSendingChat, setIsSendingChat] = useState(false);
  const [busyProposalId, setBusyProposalId] = useState<number | null>(null);

  // App Builder state — CEO chooses Free (Gemini High) vs Paid (GPT-6.3 Astra / Claude); Guest locked to Flash-Lite
  const [appPrompt, setAppPrompt] = useState("");
  const [appModel, setAppModel] = useState<string>(
    isGuest
      ? "gemini-3.5-flash-lite"
      : isTaskPaidTier && isOpenAiConnected
        ? "provider:openai-astra"
        : isClaudeConnected
          ? "provider:anthropic"
          : "gemini-4-hydrogen"
  );
  const [isGeneratingApp, setIsGeneratingApp] = useState(false);
  const [appViewport, setAppViewport] = useState<"desktop" | "mobile">(
    "desktop"
  );
  const [showHtmlSource, setShowHtmlSource] = useState(false);
  const [isTogglingPublish, setIsTogglingPublish] = useState(false);

  // Task actions state
  const [isBusy, setIsBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [revisionText, setRevisionText] = useState("");
  const [meetingGuidance, setMeetingGuidance] = useState("");
  const [copiedFlag, setCopiedFlag] = useState<string | null>(null);

  const activeApp =
    apps.find((a) => a.id === selectedAppId) ?? apps[0] ?? null;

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

  async function handleCopy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFlag(key);
      setTimeout(() => setCopiedFlag(null), 2000);
    } catch {
      setActionError("클립보드 복사에 실패했습니다.");
    }
  }

  function handleDownloadMarkdown() {
    const sections: string[] = [
      `# ${task.title}`,
      "",
      `- **프로젝트 ID**: ${task.id}`,
      `- **유형**: ${task.projectType === "general" ? "일반 프로젝트 · 질문" : "수익화 앱 · 웹서비스 (0원 파일럿)"}`,
      `- **카테고리**: ${task.category}`,
      `- **상태**: ${task.status}`,
      `- **품질 리뷰어 점수**: ${task.reviewScore !== null ? `${task.reviewScore} / 100점 (${task.reviewRounds}라운드)` : "미측정"}`,
      "",
      "## 대표자 원본 지시",
      task.directive,
    ];

    if (task.finalReport) {
      sections.push("", "---", "", "# 총괄 PM 최종 보고서", "", task.finalReport);
    }
    if (task.financeSummary) {
      sections.push("", "---", "", "# 재무 분석가 AI 비용 · 손익 보고", "", task.financeSummary);
    }
    if (messages.length > 0) {
      sections.push(
        "",
        "---",
        "",
        "# 연속 대화 · 추가 요청 기록",
        "",
        ...messages.map(
          (m) => `### [${m.senderRole}] (${formatTime(m.createdAt)})\n${m.content}\n`
        )
      );
    }

    const blob = new Blob([sections.join("\n")], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${task.id}-hideaway-report.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  function handleDownloadAppHtml(app: GeneratedAppRecord) {
    const blob = new Blob([stripSandboxedShim(app.htmlCode)], {
      type: "text/html;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${app.slug}.html`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function handleApprove() {
    setActionError(null);
    if (!isAuthenticated) {
      setTask((prev) => ({
        ...prev,
        status: "완료",
        meetingAgenda: null,
        ceoFeedback: "대표자 승인 완료 (미리보기)",
      }));
      return;
    }

    setIsBusy(true);
    try {
      const res = await fetch(`/api/workspace/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve" }),
      });
      const data = (await res.json()) as {
        task?: WorkspaceTaskRecord;
        error?: string;
      };
      if (!res.ok || !data.task) {
        setActionError(data.error ?? "승인 처리에 실패했습니다.");
        return;
      }
      setTask(data.task);
    } catch {
      setActionError("승인 요청 중 오류가 발생했습니다.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleGuidedDebate(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = meetingGuidance.trim();
    if (!trimmed || !isAuthenticated) return;
    setActionError(null);
    setIsBusy(true);

    try {
      const res = await fetch(`/api/workspace/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "debate", feedback: trimmed }),
      });
      const data = (await res.json()) as {
        task?: WorkspaceTaskRecord;
        error?: string;
      };
      if (!res.ok || !data.task) {
        setActionError(data.error ?? "추가 토론 실행에 실패했습니다.");
        return;
      }
      setTask(data.task);
      setMeetingGuidance("");
      setActiveTab("logs");
    } catch {
      setActionError("추가 토론 요청 중 오류가 발생했습니다.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleRevise(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = revisionText.trim();
    if (!trimmed || !isAuthenticated) return;
    setActionError(null);
    setIsBusy(true);

    try {
      const res = await fetch(`/api/workspace/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "revise", feedback: trimmed }),
      });
      const data = (await res.json()) as {
        task?: WorkspaceTaskRecord;
        error?: string;
      };
      if (!res.ok || !data.task) {
        setActionError(data.error ?? "수정 지시 처리에 실패했습니다.");
        return;
      }
      setTask(data.task);
      setRevisionText("");
    } catch {
      setActionError("수정 지시 요청 중 오류가 발생했습니다.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleRetry() {
    if (!isAuthenticated) return;
    setActionError(null);
    setIsBusy(true);
    try {
      const res = await fetch(`/api/workspace/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "retry" }),
      });
      const data = (await res.json()) as {
        task?: WorkspaceTaskRecord;
        error?: string;
      };
      if (!res.ok || !data.task) {
        setActionError(data.error ?? "재시도에 실패했습니다.");
        return;
      }
      setTask(data.task);
    } catch {
      setActionError("재시도 요청 중 오류가 발생했습니다.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleDelete() {
    if (!window.confirm("이 프로젝트와 모든 대화·생성 앱을 삭제할까요?")) {
      return;
    }
    if (!isAuthenticated) {
      onBackToList?.();
      return;
    }

    setIsBusy(true);
    try {
      const res = await fetch(`/api/workspace/tasks/${task.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        setActionError("삭제 처리에 실패했습니다.");
        return;
      }
      router.push("/workspace");
      router.refresh();
    } catch {
      setActionError("삭제 요청 중 오류가 발생했습니다.");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleSendFollowUp(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed) return;
    setActionError(null);

    if (!isAuthenticated) {
      const now = new Date().toISOString();
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now(),
          taskId: task.id,
          senderRole: "대표자",
          targetAgent: chatAgent,
          content: trimmed,
          modelUsed: null,
          proposal: null,
          proposalStatus: null,
          appliedAppId: null,
          teamNotes: [],
          createdAt: now,
        },
        {
          id: Date.now() + 1,
          taskId: task.id,
          senderRole: chatAgent,
          targetAgent: "대표자",
          content:
            "미리보기 모드에서는 실제 AI 호출을 하지 않습니다. 대표자 로그인 후 이어서 질문하시면 프로젝트 맥락을 유지하며 무제한 대화를 이어갈 수 있습니다.",
          modelUsed: "preview",
          proposal: null,
          proposalStatus: null,
          appliedAppId: null,
          teamNotes: [],
          createdAt: now,
        },
      ]);
      setChatInput("");
      return;
    }

    setIsSendingChat(true);
    try {
      const res = await fetch(`/api/workspace/tasks/${task.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: trimmed,
          targetAgent: chatAgent,
          model: chatModel,
          teamDiscussion: chatTeamDiscussion,
        }),
      });
      const data = (await res.json()) as {
        userMessage?: ProjectMessageRecord;
        aiMessage?: ProjectMessageRecord;
        error?: string;
      };
      if (!res.ok || !data.userMessage || !data.aiMessage) {
        setActionError(data.error ?? "후속 답변 생성에 실패했습니다.");
        return;
      }
      setMessages((prev) => [...prev, data.userMessage!, data.aiMessage!]);
      setChatInput("");
    } catch {
      setActionError("대화 요청 중 네트워크 오류가 발생했습니다.");
    } finally {
      setIsSendingChat(false);
    }
  }

  async function handleGenerateApp(
    e?: React.FormEvent,
    options?: { fresh?: boolean }
  ) {
    e?.preventDefault();
    setActionError(null);

    if (!isAuthenticated) {
      setActionError("실제 앱 생성과 라이브 배포는 대표자 로그인 후 사용할 수 있습니다.");
      return;
    }

    const isFresh = Boolean(options?.fresh);
    const promptToSend =
      appPrompt.trim() ||
      (apps.length === 0 || isFresh
        ? "이 프로젝트 기획을 바탕으로 0원 파일럿으로 바로 써볼 수 있는 깔끔한 반응형 웹앱을 처음부터 완성도 있게 만들어 줘"
        : "기존 앱 UI와 사용성을 한 단계 더 다듬어 줘");

    setIsGeneratingApp(true);
    try {
      const res = await fetch(`/api/workspace/tasks/${task.id}/apps`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: promptToSend,
          model: appModel,
          fresh: isFresh,
        }),
      });
      const data = (await res.json()) as {
        app?: GeneratedAppRecord;
        error?: string;
      };
      if (!res.ok || !data.app) {
        setActionError(data.error ?? "앱 생성에 실패했습니다.");
        return;
      }
      setApps((prev) => [data.app!, ...prev]);
      setSelectedAppId(data.app.id);
      setAppPrompt("");
      setActiveTab("app");
    } catch {
      setActionError("앱 생성 요청 중 오류가 발생했습니다.");
    } finally {
      setIsGeneratingApp(false);
    }
  }

  async function handleTogglePublish(app: GeneratedAppRecord) {
    if (!isAuthenticated) return;
    setActionError(null);
    setIsTogglingPublish(true);
    try {
      const res = await fetch(`/api/workspace/tasks/${task.id}/apps`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appId: app.id,
          isPublished: !app.isPublished,
        }),
      });
      const data = (await res.json()) as {
        app?: GeneratedAppRecord;
        error?: string;
      };
      if (!res.ok || !data.app) {
        setActionError(data.error ?? "공개 설정 변경에 실패했습니다.");
        return;
      }
      setApps((prev) =>
        prev.map((a) => (a.id === data.app!.id ? data.app! : a))
      );
    } catch {
      setActionError("공개 설정 변경 중 오류가 발생했습니다.");
    } finally {
      setIsTogglingPublish(false);
    }
  }

  async function handleApproveProposal(
    messageId: number,
    publishImmediately: boolean
  ) {
    if (!isAuthenticated) return;
    setActionError(null);
    setBusyProposalId(messageId);
    try {
      const res = await fetch(
        `/api/workspace/tasks/${task.id}/messages/${messageId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "approve",
            publishImmediately,
            model: appModel,
          }),
        }
      );
      const data = (await res.json()) as {
        updatedMessage?: ProjectMessageRecord;
        confirmationMessage?: ProjectMessageRecord;
        app?: GeneratedAppRecord;
        error?: string;
      };
      if (!res.ok || !data.updatedMessage || !data.app) {
        setActionError(data.error ?? "앱 업데이트 승인 적용에 실패했습니다.");
        return;
      }

      setMessages((prev) => {
        const replaced = prev.map((m) =>
          m.id === data.updatedMessage!.id ? data.updatedMessage! : m
        );
        return data.confirmationMessage
          ? [...replaced, data.confirmationMessage]
          : replaced;
      });
      setApps((prev) => [data.app!, ...prev]);
      setSelectedAppId(data.app.id);
    } catch {
      setActionError("업데이트 승인 처리 중 네트워크 오류가 발생했습니다.");
    } finally {
      setBusyProposalId(null);
    }
  }

  async function handleDismissProposal(messageId: number) {
    if (!isAuthenticated) return;
    setActionError(null);
    setBusyProposalId(messageId);
    try {
      const res = await fetch(
        `/api/workspace/tasks/${task.id}/messages/${messageId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "dismiss" }),
        }
      );
      const data = (await res.json()) as {
        updatedMessage?: ProjectMessageRecord;
        error?: string;
      };
      if (!res.ok || !data.updatedMessage) {
        setActionError(data.error ?? "제안 보류 처리에 실패했습니다.");
        return;
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === data.updatedMessage!.id ? data.updatedMessage! : m
        )
      );
    } catch {
      setActionError("제안 보류 처리 중 오류가 발생했습니다.");
    } finally {
      setBusyProposalId(null);
    }
  }

  const stableSlug = task.id.toLowerCase();
  const stablePublicAppUrl = `https://hideawaylab.kr/apps/${stableSlug}`;
  const versionPublicAppUrl = activeApp
    ? `https://hideawaylab.kr/apps/${activeApp.slug}`
    : "";

  return (
    <div className="min-h-screen bg-[#090a0c] text-zinc-100">
      {/* Sticky Header */}
      <header className="no-print sticky top-0 z-40 border-b border-white/8 bg-[#090a0c]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-6">
          <div className="flex items-center gap-3">
            {onBackToList ? (
              <button
                type="button"
                onClick={onBackToList}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/10"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>목록으로</span>
              </button>
            ) : (
              <Link
                href="/workspace"
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-white/10"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>프로젝트 목록으로</span>
              </Link>
            )}

            <div className="hidden items-center gap-2 sm:flex">
              <BrandMark />
              <span className="font-mono text-xs text-emerald-400">
                {task.id}
              </span>
              {isCeo ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300">
                  <ShieldCheck className="h-3 w-3" />
                  {ceoEmail ?? "CEO"}
                </span>
              ) : isGuest ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-sky-400/30 bg-sky-500/15 px-2.5 py-0.5 text-[10px] text-sky-200">
                  게스트 · 남음{" "}
                  {guestQuota ? `${guestQuota.remaining}/${guestQuota.limit}회` : "3회"}
                </span>
              ) : (
                <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-300">
                  PREVIEW
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isAuthenticated && (
              <Link
                href="/history"
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-200 transition hover:bg-sky-500/20"
              >
                <History className="h-3.5 w-3.5" />
                <span>히스토리</span>
              </Link>
            )}
            {isCeo && (
              <form action={logoutAction}>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-zinc-300 transition hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-200"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>로그아웃</span>
                </button>
              </form>
            )}
            <Link
              href="/"
              className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-zinc-400 transition hover:text-white"
            >
              홈
            </Link>
          </div>
        </div>
        <NavbarQuickTabs />
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        {/* Project Header Card */}
        <section className="print-report rounded-2xl border border-white/10 bg-[#101217] p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/8 pb-5">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs text-emerald-400">
                  {task.id}
                </span>
                <span
                  className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                    task.projectType === "youtube"
                      ? "border-rose-400/30 bg-rose-500/15 text-rose-200"
                      : task.projectType === "general"
                        ? "border-sky-400/30 bg-sky-500/10 text-sky-200"
                        : "border-emerald-400/30 bg-emerald-500/10 text-emerald-200"
                  }`}
                >
                  {task.projectType === "youtube"
                    ? "🎬 유튜브 제작 파이프라인"
                    : task.projectType === "general"
                      ? "일반 프로젝트 · 질문"
                      : "수익화 앱 · 0원 파일럿"}
                </span>
                <span className="rounded-md bg-white/6 px-2 py-0.5 text-[11px] text-zinc-300">
                  {task.category}
                </span>
                {isCeo && (
                  <span
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                      isPaidModelId(task.leaderModel) ||
                      isPaidModelId(task.workerModel)
                        ? "border-amber-400/35 bg-amber-500/15 text-amber-200"
                        : "border-white/12 bg-white/5 text-zinc-300"
                    }`}
                  >
                    {isPaidModelId(task.leaderModel) ||
                    isPaidModelId(task.workerModel)
                      ? "💎 유료 ChatGPT 버전"
                      : "🆓 무료 Gemini 버전"}
                  </span>
                )}
                {task.reviewScore !== null && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                      task.reviewScore >= 85
                        ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-300"
                        : "border-rose-400/30 bg-rose-500/10 text-rose-200"
                    }`}
                  >
                    <Award className="h-3 w-3" />
                    리뷰어 {task.reviewScore}점 ({task.reviewRounds}라운드)
                  </span>
                )}
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                    task.status === "완료"
                      ? "bg-emerald-500/15 text-emerald-300"
                      : task.status === "회의 소집"
                        ? "bg-rose-500/20 text-rose-200"
                        : task.status === "오류"
                          ? "bg-red-500/15 text-red-300"
                          : "bg-amber-500/15 text-amber-300"
                  }`}
                >
                  {task.status}
                </span>
              </div>

              <h1 className="break-keep text-2xl font-bold text-white">
                {task.title}
              </h1>
              <p className="text-xs leading-relaxed text-zinc-400">
                <span className="text-zinc-500">대표 원본 지시: </span>
                {task.directive}
              </p>

              {(task.attachmentName || task.referenceUrls.length > 0) && (
                <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                  {task.attachmentName && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-teal-400/25 bg-teal-500/10 px-2 py-0.5 text-teal-200">
                      <Paperclip className="h-3 w-3" />
                      {task.attachmentName}
                    </span>
                  )}
                  {task.referenceUrls.map((url) => (
                    <a
                      key={url}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-teal-400/25 bg-teal-500/10 px-2 py-0.5 text-teal-200 hover:bg-teal-500/20"
                    >
                      <Globe className="h-3 w-3" />
                      <span className="max-w-[220px] truncate">{url}</span>
                    </a>
                  ))}
                </div>
              )}
            </div>

            {/* Export & Delete Toolbar */}
            <div className="no-print flex flex-wrap items-center gap-2">
              {task.finalReport && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(
                        activeTab === "finance" && task.financeSummary
                          ? task.financeSummary
                          : task.finalReport ?? "",
                        "report"
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-white/10"
                  >
                    {copiedFlag === "report" ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        <span className="text-emerald-300">복사됨</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>복사</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadMarkdown}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-white/10"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>MD</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-white/10"
                  >
                    <Printer className="h-3.5 w-3.5" />
                    <span>PDF</span>
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={isBusy}
                onClick={handleDelete}
                className="inline-flex items-center justify-center rounded-lg border border-white/10 p-1.5 text-zinc-500 transition hover:border-red-400/40 hover:bg-red-500/10 hover:text-red-300"
                title="프로젝트 삭제"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Global Action Error */}
          {actionError && (
            <div className="no-print mt-4 flex items-start gap-2.5 rounded-xl border border-red-400/25 bg-red-500/10 p-3.5 text-xs text-red-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
              <span>{actionError}</span>
            </div>
          )}

          {/* Task Error Banner + Retry */}
          {task.errorMessage && (
            <div className="no-print mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-400/25 bg-red-500/10 p-4 text-xs text-red-200">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
                <p>{task.errorMessage}</p>
              </div>
              {isAuthenticated && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleRetry}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-500/20 px-3 py-1.5 font-medium text-red-100 hover:bg-red-500/30"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isBusy ? "animate-spin" : ""}`}
                  />
                  <span>다시 실행</span>
                </button>
              )}
            </div>
          )}

          {/* Emergency Meeting Callout */}
          {task.status === "회의 소집" && task.meetingAgenda && (
            <div className="mt-5 space-y-4 rounded-2xl border border-rose-400/45 bg-gradient-to-br from-rose-500/15 via-amber-500/[0.07] to-[#121015] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-rose-200">
                  <BellRing className="h-4 w-4 text-rose-300" />
                  <span>품질 리뷰어 긴급 회의 소집 · 대표님 결정 요청</span>
                </div>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleApprove}
                  className="no-print inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>이 수준으로 승인</span>
                </button>
              </div>

              <div className="rounded-xl border border-white/10 bg-black/40 p-4">
                <MarkdownRenderer content={task.meetingAgenda} compact />
              </div>

              {isAuthenticated && (
                <form
                  onSubmit={handleGuidedDebate}
                  className="no-print flex flex-col gap-2 sm:flex-row"
                >
                  <input
                    type="text"
                    value={meetingGuidance}
                    onChange={(e) => setMeetingGuidance(e.target.value)}
                    disabled={isBusy}
                    placeholder="대표님 회의 지침 입력 (예: 0원 파일럿 기준으로 기능 3개만 남기고 다시 토론해 줘)"
                    className="flex-1 rounded-xl border border-rose-300/25 bg-black/50 px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-400 focus:border-rose-400/60 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isBusy || !meetingGuidance.trim()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-rose-500 px-4 py-2.5 text-xs font-semibold text-white hover:bg-rose-400 disabled:opacity-50"
                  >
                    {isBusy ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>추가 토론 중...</span>
                      </>
                    ) : (
                      <>
                        <MessagesSquare className="h-3.5 w-3.5" />
                        <span>추가 토론 지시</span>
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* 5 Full-Width Workspace Tabs */}
          <div className="no-print mt-6 flex flex-wrap items-center gap-2 border-b border-white/8 pb-3">
            <button
              type="button"
              onClick={() => setActiveTab("report")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
                activeTab === "report"
                  ? "bg-white/14 text-white"
                  : "text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              <span>최종 보고서</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("chat")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
                activeTab === "chat"
                  ? "bg-sky-500/20 text-sky-200"
                  : "text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
              }`}
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span>연속 대화 · 추가 요청 ({messages.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("app")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
                activeTab === "app"
                  ? "bg-emerald-500/20 text-emerald-200"
                  : "text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
              }`}
            >
              <Rocket className="h-3.5 w-3.5" />
              <span>
                앱 생성 · 라이브 프리뷰
                {apps.length > 0 ? ` (${apps[0].versionLabel})` : ""}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("youtube")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
                activeTab === "youtube"
                  ? "bg-rose-500/20 text-rose-200"
                  : "text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
              }`}
            >
              <Clapperboard className="h-3.5 w-3.5" />
              <span>
                유튜브 영상 제작 스튜디오
                {initialVideos.length > 0 ? ` (v${initialVideos[0].version})` : ""}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("finance")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
                activeTab === "finance"
                  ? "bg-cyan-500/20 text-cyan-200"
                  : "text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
              }`}
            >
              <Calculator className="h-3.5 w-3.5" />
              <span>재무 · 0원 파일럿 분석</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("logs")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
                activeTab === "logs"
                  ? "bg-white/14 text-white"
                  : "text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
              }`}
            >
              <MessagesSquare className="h-3.5 w-3.5" />
              <span>토론 · 리뷰 로그 ({task.logs.length})</span>
            </button>
          </div>

          {/* TAB 1: Final Report */}
          {activeTab === "report" && (
            <div className="mt-5 space-y-5">
              {/* Clear CTA banner when this is an App project and v1 code hasn't been built yet */}
              {task.projectType === "app" && apps.length === 0 && (
                <div className="no-print flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-400/35 bg-gradient-to-r from-emerald-500/15 via-teal-500/10 to-[#101417] p-4">
                  <div className="space-y-1">
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-200">
                      <Rocket className="h-4 w-4 text-emerald-300" />
                      <span>
                        현재는 기획·재무 보고서 단계입니다 — 아직 실제 앱 코드는
                        생성 전입니다
                      </span>
                    </p>
                    <p className="text-xs text-zinc-300">
                      오른쪽 버튼을 누르면 이 기획서를 바탕으로 바로 클릭해서
                      써볼 수 있는 파일럿 웹앱(v1) 코드를 실제로 생성합니다.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isGeneratingApp || !hasGeminiApiKey}
                    onClick={() => {
                      setActiveTab("app");
                      void handleGenerateApp();
                    }}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
                  >
                    {isGeneratingApp ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>앱 코드 생성 중...</span>
                      </>
                    ) : (
                      <>
                        <Rocket className="h-4 w-4" />
                        <span>지금 바로 v1 웹앱 코드 생성하기</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              <div className="rounded-xl border border-white/8 bg-black/30 p-6">
                {task.finalReport ? (
                  <MarkdownRenderer content={task.finalReport} />
                ) : (
                  <p className="text-xs text-zinc-500">
                    아직 최종 보고서가 생성되지 않았습니다.
                  </p>
                )}
              </div>

              {/* Quick jump buttons */}
              <div className="no-print flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setActiveTab("chat")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/30 bg-sky-500/10 px-4 py-2 text-xs font-medium text-sky-200 hover:bg-sky-500/20"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>이 프로젝트에 추가 질문 이어가기 →</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("app")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-4 py-2 text-xs font-medium text-emerald-200 hover:bg-emerald-500/20"
                >
                  <Rocket className="h-3.5 w-3.5" />
                  <span>이 기획으로 실제 파일럿 앱 만들기 →</span>
                </button>
              </div>

              {/* Human-in-the-loop Approval & Direct Revision */}
              <div className="no-print space-y-3 border-t border-white/8 pt-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs text-zinc-400">
                    <UserCheck className="h-4 w-4 text-emerald-400" />
                    <span>대표자 최종 검수 (Human-in-the-Loop)</span>
                  </div>
                  {task.status !== "완료" && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={handleApprove}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-60"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>대표 최종 승인</span>
                    </button>
                  )}
                </div>

                {isAuthenticated && (
                  <form
                    onSubmit={handleRevise}
                    className="flex flex-col gap-2 sm:flex-row"
                  >
                    <input
                      type="text"
                      value={revisionText}
                      onChange={(e) => setRevisionText(e.target.value)}
                      disabled={isBusy}
                      placeholder="보고서 전체를 수정하려면 직접 수정 지시를 입력하세요 (단순 추가 질문은 '연속 대화' 탭 추천)"
                      className="flex-1 rounded-xl border border-white/12 bg-black/40 px-3.5 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:border-emerald-400/60 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={isBusy || !revisionText.trim()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-4 py-2.5 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-50"
                    >
                      {isBusy ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>반영 중...</span>
                        </>
                      ) : (
                        <>
                          <MessageSquarePlus className="h-3.5 w-3.5" />
                          <span>보고서 개정</span>
                        </>
                      )}
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: Continuous Follow-Up Chat Thread */}
          {activeTab === "chat" && (
            <div className="mt-5 space-y-4">
              <div className="rounded-xl border border-sky-400/20 bg-sky-500/[0.06] px-4 py-3 text-xs text-sky-200">
                이 프로젝트의 보고서·재무 분석·이전 대화를 모두 기억한 상태로{" "}
                <strong>원하는 AI 직원에게 계속 추가 질문이나 작업 요청</strong>
                을 이어갈 수 있습니다.
              </div>

              {/* Conversation History */}
              <div className="space-y-3">
                {messages.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/12 bg-black/25 p-8 text-center text-xs text-zinc-400">
                    <MessageCircle className="mx-auto h-7 w-7 text-zinc-600" />
                    <p className="mt-2 font-medium text-zinc-300">
                      아직 추가 대화가 없습니다
                    </p>
                    <p className="mt-1 text-zinc-500">
                      아래 입력창에서 담당 AI를 선택해 후속 질문이나 추가
                      요청사항을 입력해 보세요.
                    </p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isCeo = msg.senderRole === "대표자";
                    return (
                      <div
                        key={msg.id}
                        className={`rounded-2xl border p-4 ${
                          isCeo
                            ? "ml-auto max-w-3xl border-emerald-400/25 bg-emerald-500/[0.08]"
                            : "mr-auto max-w-4xl border-white/10 bg-black/35"
                        }`}
                      >
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-medium ${
                                roleBadgeStyles[msg.senderRole] ??
                                "border-white/15 bg-white/5 text-zinc-200"
                              }`}
                            >
                              <Bot className="h-3 w-3" />
                              {msg.senderRole}
                            </span>
                            {isCeo && msg.targetAgent && (
                              <span className="text-zinc-400">
                                → {msg.targetAgent}
                              </span>
                            )}
                            {msg.modelUsed && (
                              <span className="font-mono text-[10px] text-zinc-500">
                                {msg.modelUsed}
                              </span>
                            )}
                          </div>
                          <span className="text-zinc-500">
                            {formatTime(msg.createdAt)}
                          </span>
                        </div>

                        {/* Expandable AI Team Meeting Minutes (when Team Discussion mode was used) */}
                        {msg.teamNotes && msg.teamNotes.length > 0 && (
                          <details className="mb-3 rounded-xl border border-indigo-400/25 bg-indigo-500/[0.07] px-3.5 py-2.5 text-xs">
                            <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 font-medium text-indigo-200">
                              <span className="inline-flex items-center gap-1.5">
                                <Users className="h-3.5 w-3.5 text-indigo-300" />
                                <span>
                                  AI 팀 실무 회의 거쳐 종합됨 ({msg.teamNotes.length}명 의견 수렴:{" "}
                                  {msg.teamNotes.map((n) => n.role.replace(" AI", "")).join(" · ")})
                                </span>
                              </span>
                              <span className="text-[11px] text-indigo-300/80">
                                회의록 펼치기 ▾
                              </span>
                            </summary>
                            <div className="mt-3 space-y-2.5 border-t border-indigo-400/20 pt-3">
                              {msg.teamNotes.map((note, nIdx) => (
                                <div
                                  key={`${note.role}-${nIdx}`}
                                  className="rounded-lg border border-white/8 bg-black/35 p-3"
                                >
                                  <div className="mb-1.5 flex items-center justify-between gap-2">
                                    <span
                                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                                        roleBadgeStyles[note.role] ??
                                        "border-white/15 bg-white/5 text-zinc-300"
                                      }`}
                                    >
                                      <Bot className="h-2.5 w-2.5" />
                                      {note.role}
                                    </span>
                                    <span className="font-mono text-[10px] text-zinc-500">
                                      {note.modelUsed}
                                    </span>
                                  </div>
                                  <MarkdownRenderer content={note.opinion} compact />
                                </div>
                              ))}
                            </div>
                          </details>
                        )}

                        <MarkdownRenderer content={msg.content} />

                        {/* Inline App Update Approval Proposal Card */}
                        {msg.proposal && (
                          <div className="no-print mt-4 rounded-xl border border-emerald-400/35 bg-gradient-to-br from-emerald-500/12 via-teal-500/[0.06] to-[#0c1014] p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-200">
                                <Rocket className="h-4 w-4 text-emerald-300" />
                                <span>
                                  앱 업데이트 승인 요청 ·{" "}
                                  <span className="font-mono text-white">
                                    {msg.proposal.proposedVersion}
                                  </span>
                                </span>
                              </div>
                              {msg.proposalStatus === "approved" && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-medium text-emerald-200">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  승인 · 적용 완료
                                </span>
                              )}
                              {msg.proposalStatus === "dismissed" && (
                                <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] text-zinc-400">
                                  보류됨
                                </span>
                              )}
                            </div>

                            <p className="mt-2 text-sm font-semibold text-white">
                              {msg.proposal.title}
                            </p>
                            {msg.proposal.changeSummary && (
                              <div className="mt-2 rounded-lg border border-white/8 bg-black/35 p-3">
                                <MarkdownRenderer
                                  content={msg.proposal.changeSummary}
                                  compact
                                />
                              </div>
                            )}

                            {msg.proposalStatus === "pending" &&
                              isAuthenticated && (
                                <div className="mt-3 flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={busyProposalId === msg.id}
                                    onClick={() =>
                                      void handleApproveProposal(msg.id, true)
                                    }
                                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-60"
                                  >
                                    {busyProposalId === msg.id ? (
                                      <>
                                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                        <span>
                                          {msg.proposal.proposedVersion} 빌드 및
                                          배포 중...
                                        </span>
                                      </>
                                    ) : (
                                      <>
                                        <Rocket className="h-3.5 w-3.5" />
                                        <span>
                                          승인 · {msg.proposal.proposedVersion}{" "}
                                          즉시 라이브 반영
                                        </span>
                                      </>
                                    )}
                                  </button>

                                  <button
                                    type="button"
                                    disabled={busyProposalId === msg.id}
                                    onClick={() =>
                                      void handleApproveProposal(msg.id, false)
                                    }
                                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-3.5 py-2 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/20 disabled:opacity-60"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    <span>
                                      승인 · 미리보기만 생성
                                    </span>
                                  </button>

                                  <button
                                    type="button"
                                    disabled={busyProposalId === msg.id}
                                    onClick={() =>
                                      void handleDismissProposal(msg.id)
                                    }
                                    className="rounded-xl border border-white/12 px-3 py-2 text-xs text-zinc-400 transition hover:bg-white/5 hover:text-zinc-200 disabled:opacity-60"
                                  >
                                    보류
                                  </button>
                                </div>
                              )}

                            {msg.proposalStatus === "approved" && (
                              <div className="mt-3 flex flex-wrap items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (msg.appliedAppId) {
                                      setSelectedAppId(msg.appliedAppId);
                                    }
                                    setActiveTab("app");
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-500/25"
                                >
                                  <Rocket className="h-3.5 w-3.5" />
                                  <span>적용된 앱 프리뷰 보기 →</span>
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Follow-up Input Bar */}
              <form
                onSubmit={handleSendFollowUp}
                className="no-print space-y-3 rounded-2xl border border-white/12 bg-black/40 p-4"
              >
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <label className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#101217] px-2.5 py-1.5 text-zinc-400">
                    <span>질문 대상</span>
                    <select
                      value={chatAgent}
                      disabled={isSendingChat}
                      onChange={(e) =>
                        setChatAgent(e.target.value as AgentRoleName)
                      }
                      className="bg-transparent font-medium text-white focus:outline-none"
                    >
                      {FOLLOWUP_ROLES.map((role) => (
                        <option key={role} value={role} className="bg-[#101217]">
                          {role}
                        </option>
                      ))}
                    </select>
                  </label>

                  {isCeo && (
                    <div className="inline-flex rounded-lg border border-white/12 bg-[#0b0d11] p-0.5">
                      <button
                        type="button"
                        disabled={isSendingChat}
                        onClick={() => setChatModel("gemini-4-hydrogen")}
                        className={`rounded-md px-2.5 py-1 font-medium transition ${
                          !isPaidModelId(chatModel)
                            ? "bg-emerald-500/25 text-emerald-100"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        🆓 무료
                      </button>
                      <button
                        type="button"
                        disabled={isSendingChat || !isOpenAiConnected}
                        onClick={() => setChatModel("provider:openai-sol")}
                        title={
                          isOpenAiConnected
                            ? "유료 GPT-6.2 Sol로 답변"
                            : "서버 .env.local에 OPENAI_API_KEY 설정 필요"
                        }
                        className={`rounded-md px-2.5 py-1 font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${
                          isPaidModelId(chatModel)
                            ? "bg-amber-400/25 text-amber-100"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        💎 유료 GPT-6
                      </button>
                    </div>
                  )}

                  <label className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#101217] px-2.5 py-1.5 text-zinc-400">
                    <span>모델</span>
                    <select
                      value={chatModel}
                      disabled={isSendingChat || isGuest}
                      onChange={(e) => setChatModel(e.target.value)}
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
                            💎 GPT-6.3 Astra (최상위{" "}
                            {isOpenAiConnected ? "연결됨" : "키 미연결"})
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
                            💎 GPT-6.1 Terra (시각·작문{" "}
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
                        </>
                      )}
                    </select>
                  </label>

                  {isCeo && (
                    <button
                      type="button"
                      disabled={isSendingChat}
                      onClick={() => setChatTeamDiscussion((v) => !v)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-medium transition disabled:opacity-50 ${
                        chatTeamDiscussion
                          ? "border-indigo-400/50 bg-indigo-500/20 text-indigo-100"
                          : "border-white/10 bg-[#101217] text-zinc-400 hover:border-white/20 hover:text-zinc-200"
                      }`}
                      title="켜면 기획·개발·재무·마케팅 AI 팀원들이 먼저 각자 의견을 낸 뒤 총괄 담당 AI가 종합해서 답변합니다."
                    >
                      <Users className="h-3.5 w-3.5" />
                      <span>
                        {chatTeamDiscussion
                          ? "AI 팀 회의 후 답변 ON"
                          : "AI 팀 회의 후 답변 OFF (단독 빠른 답변)"}
                      </span>
                    </button>
                  )}
                </div>

                {chatTeamDiscussion && (
                  <p className="text-[11px] text-indigo-200/85">
                    팀 회의 모드: 대표님 요청에 대해{" "}
                    {task.projectType === "general"
                      ? "기획·리서치 / 품질 리뷰어 / 재무 분석가"
                      : "기획·리서치 / 개발 / 재무 / 마케팅"}{" "}
                    AI가 먼저 실무 의견을 낸 뒤 <strong>{chatAgent}</strong>가
                    종합해 답변합니다. (회의록은 채팅창과 활동 로그에 함께 저장됩니다)
                  </p>
                )}

                <div className="flex flex-col gap-2 sm:flex-row">
                  <textarea
                    rows={2}
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    disabled={isSendingChat}
                    placeholder={
                      chatTeamDiscussion
                        ? `AI 팀 회의를 거쳐 ${chatAgent}에게 종합 답변을 받을 요청을 입력하세요...`
                        : `${chatAgent}에게 추가 질문이나 요청사항을 입력하세요...`
                    }
                    className="flex-1 resize-none rounded-xl border border-white/12 bg-[#0b0d11] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-sky-400/60 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isSendingChat || !chatInput.trim()}
                    className={`inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-zinc-950 transition disabled:opacity-50 ${
                      chatTeamDiscussion
                        ? "bg-indigo-400 hover:bg-indigo-300"
                        : "bg-sky-500 hover:bg-sky-400"
                    }`}
                  >
                    {isSendingChat ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>
                          {chatTeamDiscussion
                            ? "AI 팀 회의 · 종합 중..."
                            : "답변 중..."}
                        </span>
                      </>
                    ) : (
                      <>
                        {chatTeamDiscussion ? (
                          <Users className="h-4 w-4" />
                        ) : (
                          <Send className="h-4 w-4" />
                        )}
                        <span>
                          {chatTeamDiscussion ? "팀 회의 후 답변 받기" : "질문 보내기"}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* TAB 3: Built-in Hideaway App Builder & Live Preview */}
          {activeTab === "app" && (
            <div className="mt-5 space-y-5">
              {/* Generator / Refinement Control Bar */}
              <form
                onSubmit={handleGenerateApp}
                className="no-print space-y-3 rounded-2xl border border-emerald-400/25 bg-gradient-to-br from-emerald-500/[0.08] to-[#0d1015] p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                      <Rocket className="h-4 w-4" />
                      <span>
                        HIDEAWAY APP BUILDER · 0원 파일럿 웹앱 즉시 생성 &amp; 공개
                      </span>
                    </div>
                    <span
                      className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-200"
                      title="모든 프로젝트 업데이트 시 이전 버전 전체 코드와 누적 기능 이력을 100% 유지하며 누락 감지 시 자동 복구합니다."
                    >
                      <ShieldCheck className="h-3 w-3" />
                      <span>기존 기능·이력 자동 보존 강제 ON</span>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {isCeo && (
                      <div className="inline-flex rounded-lg border border-white/12 bg-black/55 p-0.5 text-xs">
                        <button
                          type="button"
                          disabled={isGeneratingApp}
                          onClick={() => setAppModel("gemini-4-hydrogen")}
                          className={`rounded-md px-2.5 py-1 font-semibold transition ${
                            !isPaidModelId(appModel)
                              ? "bg-emerald-500/25 text-emerald-100"
                              : "text-zinc-400 hover:text-zinc-200"
                          }`}
                        >
                          🆓 무료 (Gemini)
                        </button>
                        <button
                          type="button"
                          disabled={isGeneratingApp || !isOpenAiConnected}
                          onClick={() => setAppModel("provider:openai-astra")}
                          title={
                            isOpenAiConnected
                              ? "유료 GPT-6.3 Astra로 레이어드 앱 코드 생성"
                              : "서버 .env.local에 OPENAI_API_KEY 설정 필요"
                          }
                          className={`rounded-md px-2.5 py-1 font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                            isPaidModelId(appModel)
                              ? "bg-amber-400/25 text-amber-100"
                              : "text-zinc-400 hover:text-zinc-200"
                          }`}
                        >
                          💎 유료 (GPT-6.3 Astra)
                        </button>
                      </div>
                    )}
                    <label className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/40 px-2.5 py-1 text-xs text-zinc-400">
                      <span>개발 AI 모델</span>
                      <select
                        value={appModel}
                        disabled={isGeneratingApp || isGuest}
                        onChange={(e) => setAppModel(e.target.value)}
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
                              value="gemini-4-hydrogen"
                              className="bg-[#101217]"
                            >
                              🆓 Gemini 4 Hydrogen High (무료 최상위 · 429 폴백)
                            </option>
                            <option
                              value="provider:openai-astra"
                              disabled={!isOpenAiConnected}
                              className="bg-[#101217]"
                            >
                              💎 GPT-6.3 Astra (코딩 최상위{" "}
                              {isOpenAiConnected ? "연결됨" : "API 키 미연결"})
                            </option>
                            <option
                              value="provider:openai-sol"
                              disabled={!isOpenAiConnected}
                              className="bg-[#101217]"
                            >
                              💎 GPT-6.2 Sol (밸런스{" "}
                              {isOpenAiConnected ? "연결됨" : "API 키 미연결"})
                            </option>
                            <option
                              value="provider:openai-terra"
                              disabled={!isOpenAiConnected}
                              className="bg-[#101217]"
                            >
                              💎 GPT-6.1 Terra (경량{" "}
                              {isOpenAiConnected ? "연결됨" : "API 키 미연결"})
                            </option>
                            <option
                              value="provider:openai-luna"
                              disabled={!isOpenAiConnected}
                              className="bg-[#101217]"
                            >
                              💎 GPT-6 Luna (초고속{" "}
                              {isOpenAiConnected ? "연결됨" : "API 키 미연결"})
                            </option>
                            <option
                              value="provider:anthropic"
                              disabled={!isClaudeConnected}
                              className="bg-[#101217]"
                            >
                              💎 Claude 코딩 전담 (
                              {isClaudeConnected
                                ? "연결됨 · 추천"
                                : "API 키 미연결"}
                              )
                            </option>
                            <option
                              value="provider:openrouter"
                              disabled={!isOpenRouterConnected}
                              className="bg-[#101217]"
                            >
                              OpenRouter (
                              {isOpenRouterConnected
                                ? "연결됨"
                                : "API 키 미연결"}
                              )
                            </option>
                            <option
                              value="gemini-4-neon"
                              className="bg-[#101217]"
                            >
                              💎 Gemini 4 Neon High (유료 Paid 전용)
                            </option>
                            <option
                              value="gemini-3.5-flash-lite"
                              className="bg-[#101217]"
                            >
                              🆓 Flash-Lite (초고속 무료)
                            </option>
                          </>
                        )}
                      </select>
                    </label>
                  </div>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={appPrompt}
                    onChange={(e) => setAppPrompt(e.target.value)}
                    disabled={isGeneratingApp}
                    placeholder={
                      apps.length === 0
                        ? "비워두고 버튼을 누르면 기획서 그대로 v1 앱을 생성합니다. (추가 요구사항을 적어도 됩니다)"
                        : "현재 앱을 어떻게 개선할까요? (예: 다크 모드로 바꾸고 CSV 엑셀 다운로드 버튼 추가해 줘)"
                    }
                    className="flex-1 rounded-xl border border-white/12 bg-black/50 px-4 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-emerald-400/60 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isGeneratingApp || !hasAnyAiKey}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
                  >
                    {isGeneratingApp ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>앱 코드 생성 중...</span>
                      </>
                    ) : (
                      <>
                        <Rocket className="h-4 w-4" />
                        <span>
                          {apps.length === 0
                            ? "이 기획으로 앱 생성 (v1)"
                            : `수정 반영해 v${(() => {
                                const m = /^v(\d+)/i.exec(apps[0].versionLabel);
                                return m ? Number(m[1]) + 1 : apps[0].version + 1;
                              })()} 생성`}
                        </span>
                      </>
                    )}
                  </button>
                  {apps.length > 0 && (
                    <button
                      type="button"
                      disabled={isGeneratingApp || !hasAnyAiKey}
                      onClick={() => void handleGenerateApp(undefined, { fresh: true })}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3.5 py-2.5 text-xs font-medium text-zinc-200 transition hover:bg-white/15 disabled:opacity-50"
                      title="기획서 기반으로 최신 레이어드 모듈 아키텍처로 처음부터 새로 생성"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>레이어드 새로 생성</span>
                    </button>
                  )}
                </div>

                {apps.length > 0 && (
                  <details className="rounded-xl border border-white/10 bg-black/35 px-3.5 py-2.5 text-xs text-zinc-300">
                    <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-emerald-200/90">
                      <span className="inline-flex items-center gap-1.5">
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                        <span>
                          누적 업데이트 이력 {apps.length}개 버전 자동 보존 중 (
                          {[...apps]
                            .reverse()
                            .map((a) => a.versionLabel)
                            .join(" → ")}
                          )
                        </span>
                      </span>
                      <span className="text-zinc-500">
                        펼쳐서 보존 이력 보기 ▾
                      </span>
                    </summary>
                    <div className="mt-2.5 space-y-2 border-t border-white/10 pt-2.5">
                      {apps[0].featureManifest.length > 0 && (
                        <div>
                          <p className="mb-1.5 text-[11px] font-semibold text-zinc-400">
                            필수 보존 기능 체크리스트 (
                            {apps[0].featureManifest.length}개)
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {apps[0].featureManifest.map((feat, idx) => (
                              <span
                                key={`${feat}-${idx}`}
                                className="rounded-md border border-emerald-400/20 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-200"
                              >
                                {feat}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                      <div className="space-y-1">
                        <p className="text-[11px] font-semibold text-zinc-400">
                          버전별 누적 기록
                        </p>
                        {[...apps].reverse().map((ver) => (
                          <div
                            key={ver.id}
                            className="flex items-start gap-2 text-[11px] text-zinc-300"
                          >
                            <span className="shrink-0 rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                              {ver.versionLabel}
                            </span>
                            <span className="leading-relaxed text-zinc-400">
                              {ver.summary}
                            </span>
                          </div>
                        ))}
                      </div>
                      <p className="text-[10px] text-zinc-500">
                        * 일반 업데이트 및 대화 승인 시 위 모든 버전의 기존 코드와
                        기능이 자동 유지됩니다. 기존 기록을 완전히 비우고 백지부터
                        다시 만들 때만 우측 [새로 생성] 버튼을 사용하세요.
                      </p>
                    </div>
                  </details>
                )}
              </form>

              {/* Live App Sandbox & Controls */}
              {!activeApp ? (
                <div className="rounded-2xl border border-dashed border-white/12 bg-black/25 p-10 text-center text-xs text-zinc-400">
                  <Rocket className="mx-auto h-8 w-8 text-zinc-600" />
                  <p className="mt-3 text-sm font-medium text-zinc-200">
                    아직 생성된 파일럿 앱이 없습니다
                  </p>
                  <p className="mt-1 text-zinc-500">
                    위의 <strong>[이 기획으로 앱 생성 (v1)]</strong> 버튼을
                    누르면 이 화면 안에서 바로 실행·테스트·공개 배포까지 할 수
                    있는 실제 웹앱이 생성됩니다.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Version Selector & Publish Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/35 p-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-white">
                          {activeApp.appName}
                        </span>
                        <div className="flex flex-wrap items-center gap-1">
                          {apps.map((a) => (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() => setSelectedAppId(a.id)}
                              className={`rounded-md px-2 py-0.5 font-mono text-[11px] transition ${
                                a.id === activeApp.id
                                  ? "bg-emerald-500 font-semibold text-zinc-950"
                                  : "bg-white/8 text-zinc-400 hover:text-white"
                              }`}
                            >
                              {a.versionLabel}
                              {a.isPublished ? " · LIVE" : ""}
                            </button>
                          ))}
                        </div>
                        <span className="font-mono text-[10px] text-zinc-500">
                          {activeApp.modelUsed}
                        </span>
                        {activeApp.qaReport?.passed && (
                          <span
                            className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-200"
                            title={`문법 에러 0 · 실행 에러 0 · 인터랙션 요소 ${activeApp.qaReport.interactiveElementCount}개 · 시도 ${activeApp.qaReport.attemptsUsed}회`}
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            QA 통과 (문법·실행 0에러)
                          </span>
                        )}
                        {activeApp.layers && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-indigo-400/35 bg-indigo-500/15 px-2 py-0.5 text-[10px] font-medium text-indigo-200">
                            레이어드 · {activeApp.layers.layers.length}개 독립 레이어
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-400">{activeApp.summary}</p>
                      {activeApp.layers && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 pt-1">
                          <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[10px] text-zinc-400">
                            L0 코어 쉘·저장소
                          </span>
                          {activeApp.layers.layers.map((layer) => {
                            const isUpdated =
                              activeApp.qaReport?.layerSummary?.updatedLayerIds.includes(
                                layer.id
                              );
                            const isAdded =
                              activeApp.qaReport?.layerSummary?.addedLayerIds.includes(
                                layer.id
                              );
                            const isLocked =
                              activeApp.qaReport?.layerSummary?.untouchedLayerIds.includes(
                                layer.id
                              );
                            return (
                              <span
                                key={layer.id}
                                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] ${
                                  isAdded
                                    ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
                                    : isUpdated
                                      ? "border-amber-400/40 bg-amber-500/15 text-amber-200"
                                      : "border-indigo-400/25 bg-indigo-500/10 text-indigo-200"
                                }`}
                                title={`레이어 ID: ${layer.id} · 최종 수정: ${layer.versionTag}`}
                              >
                                <span>
                                  {layer.icon} {layer.name}
                                </span>
                                <span className="font-mono text-[9px] opacity-80">
                                  {isAdded
                                    ? "신규"
                                    : isUpdated
                                      ? "수정됨"
                                      : isLocked
                                        ? "원본 잠금"
                                        : layer.versionTag}
                                </span>
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {/* Viewport toggle */}
                      <div className="inline-flex rounded-lg border border-white/10 bg-black/50 p-0.5">
                        <button
                          type="button"
                          onClick={() => setAppViewport("desktop")}
                          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs ${
                            appViewport === "desktop"
                              ? "bg-white/15 text-white"
                              : "text-zinc-400"
                          }`}
                        >
                          <Monitor className="h-3.5 w-3.5" />
                          <span>PC</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setAppViewport("mobile")}
                          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs ${
                            appViewport === "mobile"
                              ? "bg-white/15 text-white"
                              : "text-zinc-400"
                          }`}
                        >
                          <Smartphone className="h-3.5 w-3.5" />
                          <span>모바일</span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => setShowHtmlSource((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-white/10"
                      >
                        <Code2 className="h-3.5 w-3.5" />
                        <span>{showHtmlSource ? "프리뷰 보기" : "HTML 코드"}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDownloadAppHtml(activeApp)}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-white/10"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>HTML 저장</span>
                      </button>

                      {isCeo && (
                        <button
                          type="button"
                          disabled={isTogglingPublish}
                          onClick={() => handleTogglePublish(activeApp)}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                            activeApp.isPublished
                              ? "border border-emerald-400/40 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30"
                              : "bg-white text-zinc-950 hover:bg-zinc-200"
                          }`}
                        >
                          <Globe className="h-3.5 w-3.5" />
                          <span>
                            {activeApp.isPublished
                              ? "공개 배포 중 (끄기)"
                              : "웹 주소 공개 배포"}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Live Published Link Bar (Stable Project URL + Version Link) */}
                  {activeApp.isPublished && (
                    <div className="space-y-2 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-4 py-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2 text-emerald-200">
                          <Globe className="h-4 w-4 text-emerald-400" />
                          <span>고정 대표 공개 주소 (항상 최신 승인본 반영):</span>
                          <a
                            href={`/apps/${stableSlug}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-mono font-semibold text-white underline underline-offset-2"
                          >
                            {stablePublicAppUrl}
                          </a>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              handleCopy(stablePublicAppUrl, "appUrl")
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/30 bg-black/30 px-2.5 py-1 text-emerald-200 hover:bg-black/50"
                          >
                            {copiedFlag === "appUrl" ? (
                              <>
                                <Check className="h-3 w-3" />
                                <span>복사됨</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3 w-3" />
                                <span>고정 링크 복사</span>
                              </>
                            )}
                          </button>
                          <a
                            href={`/apps/${stableSlug}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 font-semibold text-zinc-950 hover:bg-emerald-400"
                          >
                            <span>새 탭 열기</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      </div>
                      <p className="text-[11px] text-emerald-200/75">
                        현재 활성 버전: <code>{activeApp.versionLabel}</code> ·
                        버전 고정 링크:{" "}
                        <a
                          href={`/apps/${activeApp.slug}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono underline"
                        >
                          {versionPublicAppUrl}
                        </a>
                      </p>
                    </div>
                  )}

                  {/* Isolated Live Sandbox Iframe (with persistent storage bridge) or HTML Code */}
                  {showHtmlSource ? (
                    <pre className="max-h-[640px] overflow-auto rounded-2xl border border-white/10 bg-black/70 p-4 font-mono text-xs text-emerald-200">
                      <code>{stripSandboxedShim(activeApp.htmlCode)}</code>
                    </pre>
                  ) : (
                    <div className="flex justify-center rounded-2xl border border-white/10 bg-[#07080a] p-3">
                      <SandboxedAppFrame
                        key={`${activeApp.id}-${appViewport}`}
                        taskId={task.id}
                        title={activeApp.appName}
                        rawHtml={activeApp.htmlCode}
                        className={`h-[640px] rounded-xl border border-white/10 bg-white transition-all ${
                          appViewport === "mobile" ? "w-[390px]" : "w-full"
                        }`}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 4: YouTube Video Production Studio Pro */}
          {activeTab === "youtube" && (
            <YoutubeStudioPanel
              taskId={task.id}
              taskTitle={task.title}
              isAuthenticated={isAuthenticated}
              isGuest={isGuest}
              hasGeminiApiKey={hasGeminiApiKey}
              isOpenAiConnected={isOpenAiConnected}
              initialVideos={initialVideos}
              initialRenderEnv={youtubeRenderEnv}
            />
          )}

          {/* TAB 5: Zero-Cost Pilot Finance Analysis */}
          {activeTab === "finance" && (
            <div className="mt-5 rounded-xl border border-cyan-400/20 bg-cyan-950/15 p-6">
              <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-cyan-300">
                <Calculator className="h-4 w-4" />
                <span>재무 분석가 AI · 0원 파일럿 기준 최소 비용 분석</span>
              </div>
              {task.financeSummary ? (
                <MarkdownRenderer content={task.financeSummary} />
              ) : (
                <p className="text-xs text-zinc-400">
                  이 프로젝트에는 저장된 재무 분석 내용이 없습니다.
                </p>
              )}
            </div>
          )}

          {/* TAB 5: Debate & Review Logs */}
          {activeTab === "logs" && (
            <div className="mt-5 space-y-3">
              {task.logs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-xl border border-white/8 bg-black/30 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                          roleBadgeStyles[log.agentRole] ??
                          "border-white/15 bg-white/5 text-zinc-300"
                        }`}
                      >
                        <Bot className="h-3 w-3" />
                        {log.agentRole}
                      </span>
                      <span className="text-xs font-medium text-zinc-200">
                        {log.stepTitle}
                      </span>
                    </div>
                    <span className="text-[11px] text-zinc-500">
                      {formatTime(log.createdAt)}
                    </span>
                  </div>
                  <div className="mt-3">
                    <MarkdownRenderer content={log.content} compact />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
