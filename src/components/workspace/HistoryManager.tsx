"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckSquare,
  Clapperboard,
  History,
  Loader2,
  MessageCircle,
  Rocket,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import type { GuestQuotaStatus, WorkspaceTaskRecord } from "@/lib/db";

interface HistoryManagerProps {
  actorKind: "ceo" | "guest";
  actorLabel: string;
  guestQuota: GuestQuotaStatus | null;
  initialTasks: WorkspaceTaskRecord[];
}

type PipelineFilter = "all" | "app" | "youtube" | "general";

const statusStyles: Record<string, string> = {
  완료: "border-emerald-400/30 bg-emerald-500/15 text-emerald-200",
  "승인 대기": "border-sky-400/30 bg-sky-500/15 text-sky-200",
  "회의 소집": "border-amber-400/30 bg-amber-500/15 text-amber-200",
  "진행 중": "border-indigo-400/30 bg-indigo-500/15 text-indigo-200",
  오류: "border-rose-400/30 bg-rose-500/15 text-rose-200",
};

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("ko-KR", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function HistoryManager({
  actorKind,
  actorLabel,
  guestQuota,
  initialTasks,
}: HistoryManagerProps) {
  const [tasks, setTasks] = useState<WorkspaceTaskRecord[]>(initialTasks);
  const [filter, setFilter] = useState<PipelineFilter>("all");
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isBatchDeleting, setIsBatchDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const filteredTasks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tasks.filter((task) => {
      if (filter === "app" && task.projectType !== "app") return false;
      if (filter === "youtube" && task.projectType !== "youtube") return false;
      if (filter === "general" && task.projectType !== "general") return false;
      if (!q) return true;
      return (
        task.id.toLowerCase().includes(q) ||
        task.title.toLowerCase().includes(q) ||
        task.directive.toLowerCase().includes(q) ||
        task.category.toLowerCase().includes(q)
      );
    });
  }, [tasks, filter, query]);

  const counts = useMemo(() => {
    return {
      all: tasks.length,
      app: tasks.filter((t) => t.projectType === "app").length,
      youtube: tasks.filter((t) => t.projectType === "youtube").length,
      general: tasks.filter((t) => t.projectType === "general").length,
    };
  }, [tasks]);

  const allVisibleSelected =
    filteredTasks.length > 0 &&
    filteredTasks.every((t) => selectedIds.has(t.id));

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function toggleSelectAllVisible() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const t of filteredTasks) {
          next.delete(t.id);
        }
      } else {
        for (const t of filteredTasks) {
          next.add(t.id);
        }
      }
      return next;
    });
  }

  async function handleDeleteSingle(task: WorkspaceTaskRecord) {
    const confirmed = window.confirm(
      `[${task.id}] "${task.title}" 프로젝트와 모든 대화·생성 앱 기록을 영구 삭제할까요?`
    );
    if (!confirmed) return;

    setErrorMessage(null);
    setBusyId(task.id);
    try {
      const res = await fetch(`/api/workspace/tasks/${task.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setErrorMessage(data.error ?? "프로젝트 삭제에 실패했습니다.");
        return;
      }
      setTasks((prev) => prev.filter((t) => t.id !== task.id));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(task.id);
        return next;
      });
    } catch {
      setErrorMessage("삭제 요청 중 네트워크 오류가 발생했습니다.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleBatchDelete() {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;

    const confirmed = window.confirm(
      `선택한 프로젝트 ${ids.length}개와 연결된 대화·앱 버전을 모두 영구 삭제할까요? 이 작업은 되돌릴 수 없습니다.`
    );
    if (!confirmed) return;

    setErrorMessage(null);
    setIsBatchDeleting(true);
    try {
      const res = await fetch("/api/workspace/tasks", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        deletedCount?: number;
      };
      if (!res.ok) {
        setErrorMessage(data.error ?? "선택 삭제에 실패했습니다.");
        return;
      }
      const deletedSet = new Set(ids);
      setTasks((prev) => prev.filter((t) => !deletedSet.has(t.id)));
      setSelectedIds(new Set());
    } catch {
      setErrorMessage("선택 삭제 요청 중 오류가 발생했습니다.");
    } finally {
      setIsBatchDeleting(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-6 py-10">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-white/10 pb-6 md:flex-row md:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/30 bg-sky-500/10 px-3 py-1 text-xs font-medium text-sky-200">
              <History className="h-3.5 w-3.5" />
              PROJECT HISTORY
            </span>
            {actorKind === "ceo" ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] text-emerald-200">
                <ShieldCheck className="h-3.5 w-3.5" />
                CEO · {actorLabel}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-200">
                <Sparkles className="h-3.5 w-3.5" />
                게스트 세션 · 오늘 남은 체험{" "}
                {guestQuota ? `${guestQuota.remaining}/${guestQuota.limit}회` : ""}
              </span>
            )}
          </div>
          <h1 className="mt-3 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            작업 히스토리
          </h1>
          <p className="mt-1.5 text-sm text-zinc-400">
            지금까지 진행한 앱 개발 · 유튜브 제작 · 일반 프로젝트를 한눈에 조회하고
            정리(개별/일괄 삭제)할 수 있습니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/workspace?pipeline=app"
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
          >
            <Rocket className="h-3.5 w-3.5" />
            <span>새 앱 프로젝트</span>
          </Link>
          <Link
            href="/workspace?pipeline=youtube"
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-rose-400"
          >
            <Clapperboard className="h-3.5 w-3.5" />
            <span>새 유튜브 프로젝트</span>
          </Link>
        </div>
      </div>

      {/* Filter & Search & Batch Actions */}
      <div className="mt-6 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: "all", label: `전체 (${counts.all})` },
              { id: "app", label: `앱 개발 (${counts.app})` },
              { id: "youtube", label: `유튜브 제작 (${counts.youtube})` },
              { id: "general", label: `일반 (${counts.general})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
                filter === tab.id
                  ? "border-white/30 bg-white text-zinc-950"
                  : "border-white/10 bg-white/[0.03] text-zinc-300 hover:border-white/20 hover:text-white"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="프로젝트 제목, ID, 내용 검색..."
              className="w-full rounded-xl border border-white/12 bg-black/50 py-2 pl-9 pr-3 text-xs text-white placeholder:text-zinc-500 focus:border-sky-400/60 focus:outline-none"
            />
          </div>

          {filteredTasks.length > 0 && (
            <button
              type="button"
              onClick={toggleSelectAllVisible}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3 py-2 text-xs text-zinc-300 transition hover:bg-white/10"
            >
              {allVisibleSelected ? (
                <CheckSquare className="h-3.5 w-3.5 text-sky-400" />
              ) : (
                <Square className="h-3.5 w-3.5 text-zinc-500" />
              )}
              <span>전체 선택</span>
            </button>
          )}

          {selectedIds.size > 0 && (
            <button
              type="button"
              disabled={isBatchDeleting}
              onClick={() => void handleBatchDelete()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/40 bg-rose-500/20 px-3.5 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/30 disabled:opacity-50"
            >
              {isBatchDeleting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
              <span>선택 삭제 ({selectedIds.size})</span>
            </button>
          )}
        </div>
      </div>

      {errorMessage && (
        <div className="mt-4 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {errorMessage}
        </div>
      )}

      {/* Task List */}
      <div className="mt-6 space-y-3">
        {filteredTasks.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/12 bg-black/25 p-12 text-center">
            <History className="mx-auto h-8 w-8 text-zinc-600" />
            <p className="mt-3 text-sm font-medium text-zinc-200">
              표시할 작업 히스토리가 없습니다
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              위의 <strong>[새 앱 프로젝트]</strong> 또는{" "}
              <strong>[새 유튜브 프로젝트]</strong> 버튼으로 첫 프로젝트를
              시작해 보세요.
            </p>
          </div>
        ) : (
          filteredTasks.map((task) => {
            const isSelected = selectedIds.has(task.id);
            const isYoutube = task.projectType === "youtube";
            const isGeneral = task.projectType === "general";
            return (
              <div
                key={task.id}
                className={`flex flex-col justify-between gap-4 rounded-2xl border p-5 transition sm:flex-row sm:items-center ${
                  isSelected
                    ? "border-sky-400/45 bg-sky-500/[0.08]"
                    : "border-white/10 bg-[#101217]/90 hover:border-white/20"
                }`}
              >
                <div className="flex min-w-0 items-start gap-3.5">
                  <button
                    type="button"
                    onClick={() => toggleSelect(task.id)}
                    className="mt-0.5 shrink-0 text-zinc-400 transition hover:text-white"
                    aria-label={`${task.id} 선택`}
                  >
                    {isSelected ? (
                      <CheckSquare className="h-4 w-4 text-sky-400" />
                    ) : (
                      <Square className="h-4 w-4" />
                    )}
                  </button>

                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-emerald-300">
                        {task.id}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                          isYoutube
                            ? "border-rose-400/30 bg-rose-500/15 text-rose-200"
                            : isGeneral
                              ? "border-zinc-400/30 bg-white/8 text-zinc-300"
                              : "border-emerald-400/30 bg-emerald-500/15 text-emerald-200"
                        }`}
                      >
                        {isYoutube ? (
                          <Clapperboard className="h-2.5 w-2.5" />
                        ) : isGeneral ? (
                          <MessageCircle className="h-2.5 w-2.5" />
                        ) : (
                          <Rocket className="h-2.5 w-2.5" />
                        )}
                        {isYoutube
                          ? "유튜브 파이프라인"
                          : isGeneral
                            ? "일반 프로젝트"
                            : "앱 개발 파이프라인"}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                          statusStyles[task.status] ??
                          "border-white/15 bg-white/8 text-zinc-300"
                        }`}
                      >
                        {task.status}
                      </span>
                      {task.reviewScore !== null && (
                        <span className="font-mono text-[10px] text-zinc-400">
                          리뷰 {task.reviewScore}점
                        </span>
                      )}
                    </div>

                    <Link
                      href={`/workspace/${task.id}`}
                      className="block truncate text-base font-semibold text-white transition hover:text-emerald-300"
                    >
                      {task.title}
                    </Link>

                    <p className="line-clamp-1 text-xs text-zinc-400">
                      {task.directive}
                    </p>

                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-500">
                      <span>최근 수정: {formatDateTime(task.updatedAt)}</span>
                      <span>대화 {task.messageCount ?? 0}건</span>
                      {!isYoutube && (
                        <span>생성 앱 {task.appVersionCount ?? 0}버전</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2 pl-7 sm:pl-0">
                  <Link
                    href={`/workspace/${task.id}`}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/8 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-white/15"
                  >
                    <span>작업실 열기</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <button
                    type="button"
                    disabled={busyId === task.id || isBatchDeleting}
                    onClick={() => void handleDeleteSingle(task)}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-400/25 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
                    title="이 프로젝트 영구 삭제"
                  >
                    {busyId === task.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                    <span>삭제</span>
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
