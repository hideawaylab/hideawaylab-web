"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  ChefHat,
  Clapperboard,
  Layers,
  Rocket,
  Sparkles,
} from "lucide-react";
import { GuestStartButton } from "./GuestStartButton";

type HubTabId = "all" | "apps" | "pipelines";

export function HomeHubTabs() {
  const [activeTab, setActiveTab] = useState<HubTabId>("all");

  const showApps = activeTab === "all" || activeTab === "apps";
  const showPipelines = activeTab === "all" || activeTab === "pipelines";

  return (
    <div id="pipelines" className="mt-10">
      {/* Category Switcher Tabs */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        {(
          [
            { id: "all", label: "전체 한눈에 (4)", icon: Layers },
            { id: "apps", label: "바로 쓰는 웹앱 (2)", icon: Sparkles },
            { id: "pipelines", label: "AI 제작 파이프라인 (2)", icon: Rocket },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-4 py-2 text-xs font-bold transition sm:text-sm ${
                selected
                  ? "border-emerald-400 bg-emerald-400 text-zinc-950 shadow-lg shadow-emerald-500/20"
                  : "border-white/12 bg-white/[0.04] text-zinc-300 hover:border-white/25 hover:text-white"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Group 1: Live Commercial Flagship Web Apps (Direct Consumer Use) */}
      {showApps && (
        <div className="mt-8">
          <div className="mb-3 flex items-center justify-between">
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-cyan-300">
              LIVE WEB APPS · 설치형 상용 웹앱
            </span>
            <span className="text-[11px] text-zinc-400">
              회원가입 없이 무료 · PWA 홈 화면 설치 지원
            </span>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            {/* App 01: Passport Photo AI Studio */}
            <div className="flex flex-col justify-between rounded-3xl border border-cyan-400/35 bg-gradient-to-br from-cyan-500/[0.11] via-[#10141c] to-[#0c0e13] p-6 shadow-xl shadow-black/45 transition hover:border-cyan-400/60">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/40 bg-cyan-500/15 px-3 py-1 font-mono text-[11px] font-semibold text-cyan-200">
                    <Camera className="h-3.5 w-3.5" />
                    APP 01 · PASSPORT STUDIO
                  </span>
                  <span className="rounded-full bg-cyan-500/15 px-2.5 py-0.5 text-[11px] font-medium text-cyan-200">
                    라이브 가동 중
                  </span>
                </div>

                <h2 className="mt-4 text-xl font-bold text-white">
                  스마트폰 여권 · 증명사진 AI 스튜디오
                </h2>
                <p className="mt-1.5 break-keep text-xs leading-relaxed text-zinc-300 sm:text-sm">
                  기본 카메라 촬영 한 번으로 AI 자동 구도·수평 맞춤, 순백색 배경 제거,
                  외교부 7대 반려 위험 AI 검수, 다이소 2,000원 인화기(600 DPI) 및
                  정부24(300 DPI)·4×6 8장 배치 파일까지 완성합니다.
                </p>

                <ul className="mt-4 space-y-1.5 text-xs text-zinc-300">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                    <span>서버 사진 저장 0초 · 2200px 초고화질 · 윤곽 샤프닝</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                    <span>한국 여권 · 반명함 · 미국 비자(2×2) 3종 공식 규격</span>
                  </li>
                </ul>
              </div>

              <div className="mt-6 border-t border-white/10 pt-4">
                <Link
                  href="/passport"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-400 px-4 py-2.5 text-xs font-extrabold text-zinc-950 transition hover:bg-cyan-300"
                >
                  <Camera className="h-4 w-4" />
                  <span>여권사진 바로 만들기</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>

            {/* App 02: StepCook Smart Recipe */}
            <div className="flex flex-col justify-between rounded-3xl border border-emerald-400/35 bg-gradient-to-br from-emerald-500/[0.11] via-[#101616] to-[#0c0e13] p-6 shadow-xl shadow-black/45 transition hover:border-emerald-400/60">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-3 py-1 font-mono text-[11px] font-semibold text-emerald-200">
                    <ChefHat className="h-3.5 w-3.5" />
                    APP 02 · STEPCOOK
                  </span>
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-200">
                    NEW · 앱 설치 지원
                  </span>
                </div>

                <h2 className="mt-4 text-xl font-bold text-white">
                  스텝쿡 — 순차적 스마트 레시피 저장소
                </h2>
                <p className="mt-1.5 break-keep text-xs leading-relaxed text-zinc-300 sm:text-sm">
                  유튜브 링크·블로그 URL·레시피 캡처 사진을 올리면 AI가 재료와 단계별
                  타이머를 자동 추출해 나만의 클라우드 보관함에 영구 저장하고, 음성 안내와
                  인분 환산으로 편하게 요리할 수 있습니다.
                </p>

                <ul className="mt-4 space-y-1.5 text-xs text-zinc-300">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>무가입 즉시 개인 저장 + 이메일 동기화 + 홈 화면 앱 설치</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>인분 자동 환산 · 상시 멀티 타이머 · 한국어 TTS · 화면 꺼짐 방지</span>
                  </li>
                </ul>
              </div>

              <div className="mt-6 border-t border-white/10 pt-4">
                <Link
                  href="/stepcook"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-400 px-4 py-2.5 text-xs font-extrabold text-zinc-950 transition hover:bg-emerald-300"
                >
                  <ChefHat className="h-4 w-4" />
                  <span>스텝쿡 레시피 열기</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Group 2: Multi-AI Production Pipelines */}
      {showPipelines && (
        <div className="mt-8">
          <div className="mb-3 flex items-center justify-between">
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-amber-300">
              AI PRODUCTION PIPELINES · 멀티 AI 제작 스튜디오
            </span>
            <span className="text-[11px] text-zinc-400">
              6인 AI 크로스체크 조직 · 게스트 1일 3회 무료 체험
            </span>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            {/* Pipeline 1: App Development Studio */}
            <div className="flex flex-col justify-between rounded-3xl border border-emerald-400/25 bg-gradient-to-br from-emerald-500/[0.07] via-[#101319] to-[#0c0e13] p-6 shadow-xl shadow-black/45 transition hover:border-emerald-400/50">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/12 px-3 py-1 font-mono text-[11px] font-semibold text-emerald-200">
                    <Rocket className="h-3.5 w-3.5" />
                    PIPELINE 01 · APP BUILDER
                  </span>
                  <span className="rounded-full border border-emerald-400/25 bg-black/40 px-2.5 py-0.5 text-[11px] text-emerald-300">
                    라이브 가동 중
                  </span>
                </div>

                <h2 className="mt-4 text-xl font-bold text-white">
                  앱 개발 파이프라인
                </h2>
                <p className="mt-1.5 break-keep text-xs leading-relaxed text-zinc-300 sm:text-sm">
                  아이디어 한 줄로 6인 AI 팀이 기획·재무·레이어드 개발·자동 QA 검수를
                  거쳐 즉시 배포 가능한 프로토타입 웹앱을 제작합니다.
                </p>

                <ul className="mt-4 space-y-1.5 text-xs text-zinc-300">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>대화 중 원클릭 버전 패치 승인 &amp; 기존 기능 자동 보존</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>V8 자동 검수 게이트 &amp; 멀티 AI(Gemini·GPT-6) 크로스체크</span>
                  </li>
                </ul>
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-white/10 pt-4">
                <Link
                  href="/workspace?pipeline=app"
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-zinc-200"
                >
                  <span>앱 개발 들어가기</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <GuestStartButton
                  targetPath="/workspace?pipeline=app"
                  label="게스트 체험"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-4 py-2.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-60"
                />
              </div>
            </div>

            {/* Pipeline 2: YouTube Video Production Studio */}
            <div className="flex flex-col justify-between rounded-3xl border border-rose-400/25 bg-gradient-to-br from-rose-500/[0.08] via-[#121017] to-[#0c0e13] p-6 shadow-xl shadow-black/45 transition hover:border-rose-400/50">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/35 bg-rose-500/15 px-3 py-1 font-mono text-[11px] font-semibold text-rose-200">
                    <Clapperboard className="h-3.5 w-3.5" />
                    PIPELINE 02 · YOUTUBE STUDIO
                  </span>
                  <span className="rounded-full border border-rose-400/30 bg-rose-500/15 px-2.5 py-0.5 text-[11px] text-rose-200">
                    PRO v2 가동 중
                  </span>
                </div>

                <h2 className="mt-4 text-xl font-bold text-white">
                  유튜브 동영상 제작 파이프라인
                </h2>
                <p className="mt-1.5 break-keep text-xs leading-relaxed text-zinc-300 sm:text-sm">
                  사진·영상 클립 업로드부터 스토리보드·자막·성우 TTS·배경음악(BGM)
                  믹싱, 서버 ffmpeg MP4 렌더링 및 유튜브 채널 원클릭 업로드까지 완결합니다.
                </p>

                <ul className="mt-4 space-y-1.5 text-xs text-zinc-300">
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                    <span>300MB 분할 업로드 · 9:16 쇼츠/16:9 롱폼 · BGM 라이브러리</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                    <span>직접 마이크 녹음 · AI 성우 · YouTube OAuth 원클릭 발행</span>
                  </li>
                </ul>
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-white/10 pt-4">
                <Link
                  href="/workspace?pipeline=youtube"
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-rose-500 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-rose-400"
                >
                  <span>유튜브 제작 들어가기</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <GuestStartButton
                  targetPath="/workspace?pipeline=youtube"
                  label="게스트 체험"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/15 px-4 py-2.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-60"
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
