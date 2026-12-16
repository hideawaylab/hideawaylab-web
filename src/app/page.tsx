import Link from "next/link";
import {
  Bot,
  History,
  Layers,
  Lock,
  Mail,
  ShieldCheck,
  Users,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { CopyEmailButton } from "@/components/CopyEmailButton";
import { GuestStartButton } from "@/components/GuestStartButton";
import { HomeHubTabs } from "@/components/HomeHubTabs";
import { siteConfig } from "@/config/site";

const accentStyles = {
  emerald: {
    badge: "border-emerald-400/30 bg-emerald-500/10 text-emerald-300",
    dot: "bg-emerald-400",
  },
  rose: {
    badge: "border-rose-400/30 bg-rose-500/10 text-rose-300",
    dot: "bg-rose-400",
  },
  cyan: {
    badge: "border-cyan-400/30 bg-cyan-500/10 text-cyan-300",
    dot: "bg-cyan-400",
  },
  sky: {
    badge: "border-sky-400/30 bg-sky-500/10 text-sky-300",
    dot: "bg-sky-400",
  },
  amber: {
    badge: "border-amber-400/30 bg-amber-500/10 text-amber-300",
    dot: "bg-amber-400",
  },
  violet: {
    badge: "border-violet-400/30 bg-violet-500/10 text-violet-300",
    dot: "bg-violet-400",
  },
};

export default function HomePage() {
  return (
    <div className="relative min-h-screen bg-[#090a0c] text-zinc-100">
      <div className="pointer-events-none fixed inset-0 bg-studio-grid opacity-55" />
      <div className="pointer-events-none fixed inset-0 radial-glow" />

      <div className="relative z-10 flex min-h-screen flex-col">
        <Navbar />

        <main className="flex-1">
          {/* Compact Hero + Organized Category Hub Tabs */}
          <section className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6 md:pb-20 md:pt-14">
            <div className="mx-auto max-w-3xl text-center">
              <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-medium text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                <span>HIDEAWAY LAB · AI APPS &amp; STUDIO HUB</span>
              </div>

              <h1 className="mt-5 break-keep text-3xl font-bold leading-[1.18] tracking-tight text-white sm:text-5xl">
                실용 AI 웹앱부터 콘텐츠 제작까지,
                <br />
                <span className="bg-gradient-to-r from-cyan-300 via-emerald-300 to-rose-300 bg-clip-text text-transparent">
                  필요한 도구를 탭 한 번으로 바로 실행하세요
                </span>
              </h1>

              <p className="mx-auto mt-4 max-w-2xl break-keep text-sm leading-relaxed text-zinc-400 sm:text-base">
                하이드어웨이 랩(Hideaway Lab)의{" "}
                <strong className="text-zinc-200">무료 설치형 웹앱(여권사진 AI · 스텝쿡)</strong>과{" "}
                <strong className="text-zinc-200">멀티 AI 제작 파이프라인(앱 개발 · 유튜브)</strong>을
                한눈에 구분해 바로 이동할 수 있습니다.
              </p>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                <GuestStartButton
                  targetPath="/workspace?pipeline=app"
                  label="AI 스튜디오 무료 체험 (1일 3회)"
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-400 px-4 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-emerald-300 disabled:opacity-60 sm:text-sm"
                />
                <Link
                  href="/history"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.05] px-4 py-2.5 text-xs font-medium text-zinc-100 transition hover:border-sky-400/50 hover:bg-sky-500/10 sm:text-sm"
                >
                  <History className="h-4 w-4 text-sky-300" />
                  <span>작업 히스토리</span>
                </Link>
                <Link
                  href="/workspace"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.03] px-4 py-2.5 text-xs font-medium text-zinc-300 transition hover:border-white/30 hover:text-white sm:text-sm"
                >
                  <Lock className="h-4 w-4 text-zinc-400" />
                  <span>CEO 로그인</span>
                </Link>
              </div>
            </div>

            {/* Interactive Tabbed Hub (전체 / 바로 쓰는 웹앱 / AI 제작 파이프라인) */}
            <HomeHubTabs />

            {/* Compact Platform Highlights Strip */}
            <div className="mt-8 grid gap-4 md:grid-cols-3">
              <div className="rounded-2xl border border-white/10 bg-[#101217]/80 p-5">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                  <Users className="h-4 w-4" />
                  <span>게스트 모드 개방 (무료 · 1일 3회)</span>
                </div>
                <p className="mt-2 break-keep text-xs leading-relaxed text-zinc-400">
                  별도 회원가입 없이 누구나 여권사진·스텝쿡 웹앱과 게스트 AI 파이프라인을
                  바로 체험할 수 있습니다.
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#101217]/80 p-5">
                <div className="flex items-center gap-2 text-xs font-semibold text-sky-300">
                  <History className="h-4 w-4" />
                  <span>전용 히스토리 &amp; 자유 삭제</span>
                </div>
                <p className="mt-2 break-keep text-xs leading-relaxed text-zinc-400">
                  작업한 앱 개발·유튜브 프로젝트를 파이프라인별로 한눈에 모아보고 필요 없는
                  항목은 언제든 삭제할 수 있습니다.
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#101217]/80 p-5">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                  <Layers className="h-4 w-4" />
                  <span>레이어드 아키텍처 &amp; 검증 게이트</span>
                </div>
                <p className="mt-2 break-keep text-xs leading-relaxed text-zinc-400">
                  멀티 AI 팀 크로스체크, 기존 기능 원본 보존, V8 자동 QA 검증을 거쳐 안정적인
                  결과물만 공개합니다.
                </p>
              </div>
            </div>
          </section>

          {/* 6-Agent AI Organization */}
          <section
            id="agents"
            className="border-t border-white/8 bg-white/[0.015] py-16"
          >
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
              <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
                <div className="max-w-2xl">
                  <p className="font-mono text-xs uppercase tracking-widest text-emerald-400">
                    Multi-AI Organization
                  </p>
                  <h2 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
                    서로 크로스체크하는 6인의 전문 AI 팀
                  </h2>
                  <p className="mt-2 text-sm text-zinc-400">
                    단일 AI의 즉흥 답변이 아니라, 기획·개발·마케팅·재무·품질 리뷰어·총괄
                    PM이 역할을 나누어 상호 검증하고 토론한 뒤 최종 결론을 도출합니다.
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 self-start rounded-full border border-emerald-400/25 bg-emerald-500/10 px-3 py-1 text-xs text-emerald-300 md:self-auto">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  0원 파일럿 우선 + 멀티 프로바이더 확장 대응
                </span>
              </div>

              <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {siteConfig.agents.map((agent) => {
                  const style = accentStyles[agent.accent];
                  return (
                    <div
                      key={agent.id}
                      className="rounded-2xl border border-white/8 bg-[#0e1015] p-5 transition hover:border-white/15"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${style.badge}`}
                        >
                          <Bot className="h-3 w-3" />
                          {agent.koreanName}
                        </span>
                        <span className="font-mono text-[10px] text-zinc-500">
                          {agent.role}
                        </span>
                      </div>
                      <p className="mt-3 break-keep text-xs leading-relaxed text-zinc-300">
                        {agent.summary}
                      </p>
                      <ul className="mt-3.5 space-y-1.5 border-t border-white/8 pt-3 text-[11px] text-zinc-400">
                        {agent.responsibilities.map((item) => (
                          <li key={item} className="flex items-center gap-2">
                            <span
                              className={`h-1 w-1 shrink-0 rounded-full ${style.dot}`}
                            />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* 4-Phase Evolution Roadmap */}
          <section id="roadmap" className="border-t border-white/8 py-16">
            <div className="mx-auto max-w-6xl px-4 sm:px-6">
              <div className="max-w-2xl">
                <p className="font-mono text-xs uppercase tracking-widest text-sky-400">
                  Studio Upgrade Roadmap
                </p>
                <h2 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
                  4단계 스튜디오 고도화 로드맵
                </h2>
              </div>

              <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
                {siteConfig.roadmap.map((step) => {
                  const isDone = step.status === "완료";
                  const isActive = step.status === "진행 중";
                  return (
                    <div
                      key={step.phase}
                      className={`rounded-2xl border p-5 ${
                        isDone
                          ? "border-emerald-400/30 bg-emerald-500/[0.06]"
                          : isActive
                            ? "border-sky-400/35 bg-sky-500/[0.06]"
                            : "border-white/8 bg-[#0e1015]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-white">
                          {step.phase}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            isDone
                              ? "bg-emerald-500/20 text-emerald-200"
                              : isActive
                                ? "bg-sky-500/20 text-sky-200"
                                : "bg-white/8 text-zinc-400"
                          }`}
                        >
                          {step.status}
                        </span>
                      </div>
                      <h3 className="mt-3 text-sm font-semibold text-white">
                        {step.title}
                      </h3>
                      <p className="mt-2 break-keep text-xs leading-relaxed text-zinc-400">
                        {step.detail}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Contact Section */}
          <section
            id="contact"
            className="border-t border-white/8 bg-white/[0.015] py-14"
          >
            <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-4 sm:px-6 md:flex-row md:items-center">
              <div>
                <p className="font-mono text-xs uppercase tracking-widest text-emerald-400">
                  Contact · Hideaway Lab
                </p>
                <h2 className="mt-2 text-2xl font-bold text-white">
                  협업 및 프로젝트 문의
                </h2>
                <p className="mt-1.5 text-sm text-zinc-400">
                  앱·웹 서비스 개발, AI 자동화, 디지털 수익화 협업 제안을 환영합니다.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <a
                  href={`mailto:${siteConfig.business.email}`}
                  className="inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-semibold text-zinc-950 transition hover:bg-zinc-200"
                >
                  <Mail className="h-4 w-4" />
                  <span>{siteConfig.business.email}</span>
                </a>
                <CopyEmailButton email={siteConfig.business.email} />
              </div>
            </div>
          </section>
        </main>

        <Footer />
      </div>
    </div>
  );
}
