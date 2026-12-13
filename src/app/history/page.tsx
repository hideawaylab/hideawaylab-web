import Link from "next/link";
import { History, Lock } from "lucide-react";
import { getWorkspaceActor } from "@/lib/auth";
import { getGuestDailyUsage, listTasksWithLogs } from "@/lib/db";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { GuestStartButton } from "@/components/GuestStartButton";
import { HistoryManager } from "@/components/workspace/HistoryManager";

export const dynamic = "force-dynamic";

export default async function HistoryPage() {
  const actor = await getWorkspaceActor();

  if (!actor) {
    return (
      <div className="relative flex min-h-screen flex-col bg-[#090a0c] text-zinc-100">
        <Navbar />
        <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center px-6 py-20 text-center">
          <div className="w-full rounded-3xl border border-white/10 bg-[#101217]/95 p-8 shadow-2xl">
            <History className="mx-auto h-10 w-10 text-sky-400" />
            <h1 className="mt-4 text-2xl font-bold text-white">
              내 작업 히스토리
            </h1>
            <p className="mt-2 break-keep text-sm leading-relaxed text-zinc-400">
              대표자 계정으로 로그인하거나 게스트 체험 모드를 시작하면, 내가 만든
              앱 개발·유튜브 프로젝트 목록을 한눈에 보고 자유롭게 삭제·관리할 수
              있습니다.
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <GuestStartButton
                targetPath="/history"
                label="게스트 모드로 시작 (1일 3회 무료)"
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-400 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-300 disabled:opacity-60"
              />
              <Link
                href="/workspace"
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-white/10"
              >
                <Lock className="h-4 w-4 text-emerald-400" />
                <span>CEO 로그인</span>
              </Link>
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  const tasks =
    actor.kind === "ceo"
      ? listTasksWithLogs({ ownerType: "ceo" })
      : listTasksWithLogs({ guestSessionId: actor.guestId });

  const guestQuota =
    actor.kind === "guest"
      ? getGuestDailyUsage(actor.guestId, actor.ipHash)
      : null;

  return (
    <div className="relative flex min-h-screen flex-col bg-[#090a0c] text-zinc-100">
      <Navbar />
      <main className="flex-1">
        <HistoryManager
          actorKind={actor.kind}
          actorLabel={actor.kind === "ceo" ? actor.email : actor.guestId}
          guestQuota={guestQuota}
          initialTasks={tasks}
        />
      </main>
      <Footer />
    </div>
  );
}
