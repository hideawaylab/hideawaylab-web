"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Eye,
  KeyRound,
  Lock,
  ShieldAlert,
} from "lucide-react";
import { BrandMark, Navbar } from "@/components/Navbar";
import { GuestStartButton } from "@/components/GuestStartButton";
import { siteConfig } from "@/config/site";
import { loginAction, type LoginActionState } from "@/app/workspace/actions";
import { WorkspaceDashboard } from "./WorkspaceDashboard";
import type { PipelineType } from "@/lib/db";

const initialLoginState: LoginActionState = { error: null };

interface WorkspaceLoginFormProps {
  isAuthConfigured: boolean;
  defaultEmail: string;
  initialPipeline?: PipelineType;
}

export function WorkspaceLoginForm({
  isAuthConfigured,
  defaultEmail,
  initialPipeline = "app",
}: WorkspaceLoginFormProps) {
  const [previewMode, setPreviewMode] = useState(false);
  const [state, formAction, isPending] = useActionState(
    loginAction,
    initialLoginState
  );

  if (previewMode) {
    return (
      <WorkspaceDashboard
        mode="preview"
        onExitPreview={() => setPreviewMode(false)}
      />
    );
  }

  return (
    <div className="relative flex min-h-screen flex-col bg-[#090a0c] text-zinc-100">
      <div className="pointer-events-none fixed inset-0 bg-studio-grid opacity-50" />
      <div className="pointer-events-none fixed inset-0 radial-glow" />
      <Navbar />

      <div className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 py-12">
      <div className="w-full max-w-md">
        <Link
          href="/"
          className="mb-6 inline-flex items-center gap-2 text-xs text-zinc-400 transition hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>하이드어웨이 랩 홈으로 돌아가기</span>
        </Link>

        <div className="rounded-3xl border border-white/10 bg-[#101217]/95 p-7 shadow-2xl shadow-black/70 backdrop-blur">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <BrandMark />
              <div>
                <p className="text-sm font-semibold text-white">
                  {siteConfig.brand.nameEn}
                </p>
                <p className="text-[11px] text-zinc-400">CEO Private Workspace</p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-1 text-[10px] font-medium text-emerald-300">
              <Lock className="h-3 w-3" />
              CEO ONLY
            </span>
          </div>

          <div className="mt-6">
            <h1 className="text-xl font-bold text-white">대표자 전용 로그인</h1>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
              허가된 관리자 계정으로 로그인하여 AI 1인 기업 협업 워크스페이스에
              접속합니다.
            </p>
          </div>

          <form action={formAction} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="email"
                className="mb-1.5 block text-xs font-medium text-zinc-300"
              >
                관리자 이메일
              </label>
              <input
                id="email"
                name="email"
                type="email"
                required
                autoComplete="username"
                defaultValue={defaultEmail}
                className="w-full rounded-xl border border-white/12 bg-black/40 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-emerald-400/60 focus:outline-none"
                placeholder={defaultEmail}
              />
            </div>

            <div>
              <label
                htmlFor="password"
                className="mb-1.5 block text-xs font-medium text-zinc-300"
              >
                비밀번호
              </label>
              <input
                id="password"
                name="password"
                type="password"
                required
                autoComplete="current-password"
                className="w-full rounded-xl border border-white/12 bg-black/40 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-emerald-400/60 focus:outline-none"
                placeholder="••••••••"
              />
            </div>

            <button
              type="submit"
              disabled={isPending}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-white py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <KeyRound className="h-4 w-4" />
              <span>{isPending ? "로그인 확인 중..." : "워크스페이스 로그인"}</span>
            </button>
          </form>

          {state.error && (
            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-red-400/25 bg-red-500/10 p-3.5 text-xs leading-relaxed text-red-200">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
              <p>{state.error}</p>
            </div>
          )}

          {!isAuthConfigured && !state.error && (
            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-400/25 bg-amber-500/10 p-3.5 text-xs leading-relaxed text-amber-200">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <p>
                서버에 로그인 환경 변수(<code>.env.local</code>)가 아직 설정되지
                않았습니다. 설정 후 바로 로그인할 수 있습니다.
              </p>
            </div>
          )}

          <div className="mt-6 space-y-2.5 border-t border-white/8 pt-5">
            <GuestStartButton
              targetPath={`/workspace?pipeline=${initialPipeline}`}
              label="게스트 모드로 무료 체험 시작 (1일 3회)"
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-400 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-300 disabled:opacity-60"
            />
            <button
              type="button"
              onClick={() => setPreviewMode(true)}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] py-2 text-xs font-medium text-zinc-300 transition hover:bg-white/10"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>로그인 없이 데모 UI만 둘러보기</span>
            </button>
            <p className="pt-1 text-center text-[11px] text-zinc-500">
              게스트 모드는 무료 경량 모델로 하루 3회 실제 AI 워크스페이스를 체험할 수
              있으며, 작업 기록은 본인 세션에만 격리 저장됩니다.
            </p>
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}
