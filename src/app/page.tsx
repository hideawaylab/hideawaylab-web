import Link from "next/link";
import {
  ArrowRight,
  Bot,
  Camera,
  CheckCircle2,
  Clapperboard,
  History,
  Layers,
  Lock,
  Mail,
  Rocket,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { CopyEmailButton } from "@/components/CopyEmailButton";
import { GuestStartButton } from "@/components/GuestStartButton";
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
          {/* Hero & Dual Monetization Pipeline Selector */}
          <section className="mx-auto max-w-6xl px-6 pb-16 pt-16 md:pb-24 md:pt-24">
            <div className="mx-auto max-w-3xl text-center">
              <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-medium text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                <span>MULTI-AI MONETIZATION STUDIO · HIDEAWAYLAB.KR</span>
              </div>

              <h1 className="mt-6 break-keep text-4xl font-bold leading-[1.16] tracking-tight text-white sm:text-5xl lg:text-[54px]">
                앱 개발부터 유튜브 제작까지,
                <br />
                <span className="bg-gradient-to-r from-emerald-300 via-sky-200 to-rose-300 bg-clip-text text-transparent">
                  멀티 AI 팀이 수익화 자산을 완성합니다
                </span>
              </h1>

              <p className="mx-auto mt-5 max-w-2xl break-keep text-base leading-relaxed text-zinc-400 sm:text-lg">
                하이드어웨이 랩(Hideaway Lab)은 6인의 전문 AI 조직이 서로 교차
                검증하며 <strong className="text-zinc-200">실제 동작하는 웹앱·PWA</strong>와{" "}
                <strong className="text-zinc-200">유튜브 업로드용 영상 콘텐츠</strong>를
                생산하는 듀얼 파이프라인 AI 스튜디오입니다.
              </p>

              <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                <GuestStartButton
                  targetPath="/workspace?pipeline=app"
                  label="게스트로 지금 무료 체험하기 (1일 3회)"
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-400 px-5 py-3 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-300 disabled:opacity-60"
                />
                <Link
                  href="/history"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.05] px-5 py-3 text-sm font-medium text-zinc-100 transition hover:border-sky-400/50 hover:bg-sky-500/10"
                >
                  <History className="h-4 w-4 text-sky-300" />
                  <span>작업 히스토리 관리</span>
                </Link>
                <Link
                  href="/workspace"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/[0.03] px-5 py-3 text-sm font-medium text-zinc-300 transition hover:border-white/30 hover:text-white"
                >
                  <Lock className="h-4 w-4 text-zinc-400" />
                  <span>CEO 로그인</span>
                </Link>
              </div>
            </div>

            {/* 2 Major Monetization Pipelines Hub */}
            <div
              id="pipelines"
              className="mt-14 grid gap-6 lg:grid-cols-2"
            >
              {/* Pipeline 1: App Development Studio */}
              <div className="group relative flex flex-col justify-between overflow-hidden rounded-3xl border border-emerald-400/30 bg-gradient-to-br from-emerald-500/[0.09] via-[#101319] to-[#0c0e13] p-7 shadow-2xl shadow-black/50 transition hover:border-emerald-400/55">
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-3 py-1 font-mono text-[11px] font-semibold text-emerald-200">
                      <Rocket className="h-3.5 w-3.5" />
                      PIPELINE 01 · APP STUDIO
                    </span>
                    <span className="rounded-full border border-emerald-400/25 bg-black/40 px-2.5 py-0.5 text-[11px] text-emerald-300">
                      라이브 가동 중
                    </span>
                  </div>

                  <h2 className="mt-5 text-2xl font-bold tracking-tight text-white">
                    앱 개발 파이프라인
                  </h2>
                  <p className="mt-2 break-keep text-sm leading-relaxed text-zinc-300">
                    아이디어 한 줄에서 시작해 기획·재무·개발·품질 리뷰어가 협업하고,
                    브라우저에서 즉시 실행·영구 저장·PWA 설치까지 가능한 수익화 웹앱을
                    구축합니다.
                  </p>

                  <ul className="mt-5 space-y-2.5 text-xs text-zinc-300">
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                      <span>
                        <strong>대화 중 원클릭 승인 배포</strong> — v3 → v3.1 패치 승인 시 고정 주소 자동 갱신
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                      <span>
                        <strong>기존 기능 보존 + 영구 데이터 저장</strong> — 앱 재접속·버전 업 시 사용자 데이터 유지
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                      <span>
                        <strong>고도화 로드맵</strong> — 멀티 AI 크로스체크(Phase B) · 레이어드 모듈 &amp; 자동 QA 검수(Phase C)
                      </span>
                    </li>
                  </ul>
                </div>

                <div className="mt-7 flex flex-wrap items-center gap-2.5 border-t border-white/10 pt-5">
                  <Link
                    href="/workspace?pipeline=app"
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-zinc-200"
                  >
                    <span>앱 개발 파이프라인 들어가기</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <GuestStartButton
                    targetPath="/workspace?pipeline=app"
                    label="게스트로 시작"
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 px-4 py-2.5 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25 disabled:opacity-60"
                  />
                </div>
              </div>

              {/* Pipeline 2: YouTube Video Production Studio */}
              <div className="group relative flex flex-col justify-between overflow-hidden rounded-3xl border border-rose-400/30 bg-gradient-to-br from-rose-500/[0.09] via-[#121017] to-[#0c0e13] p-7 shadow-2xl shadow-black/50 transition hover:border-rose-400/55">
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/35 bg-rose-500/15 px-3 py-1 font-mono text-[11px] font-semibold text-rose-200">
                      <Clapperboard className="h-3.5 w-3.5" />
                      PIPELINE 02 · YOUTUBE STUDIO
                    </span>
                    <span className="rounded-full border border-rose-400/30 bg-rose-500/15 px-2.5 py-0.5 text-[11px] text-rose-200">
                      라이브 가동 중
                    </span>
                  </div>

                  <h2 className="mt-5 text-2xl font-bold tracking-tight text-white">
                    유튜브 동영상 제작 파이프라인
                  </h2>
                  <p className="mt-2 break-keep text-sm leading-relaxed text-zinc-300">
                    사진과 영상 클립을 바탕으로 3초 후킹 오프닝, 나레이션 대본,
                    컷별 자막 스토리보드, 썸네일·SEO 패키지부터 업로드용 MP4 영상까지
                    원스톱으로 제작하는 콘텐츠 수익화 파이프라인입니다.
                  </p>

                  <ul className="mt-5 space-y-2.5 text-xs text-zinc-300">
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                      <span>
                        <strong>즉시 사용 가능</strong> — 16:9 롱폼 · 9:16 쇼츠 대본, 타임코드 자막, 썸네일 카피, SEO 태그 자동 설계
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                      <span>
                        <strong>이미지·자료 멀티모달 분석</strong> — 참고 사진·PDF를 올려 영상 스토리와 장면 구성 자동 반영
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                      <span>
                        <strong>Phase D 탑재 예정</strong> — 사진·영상 클립 업로드 → AI 나레이션(TTS) + 자막 + 서버 ffmpeg MP4 자동 렌더링
                      </span>
                    </li>
                  </ul>
                </div>

                <div className="mt-7 flex flex-wrap items-center gap-2.5 border-t border-white/10 pt-5">
                  <Link
                    href="/workspace?pipeline=youtube"
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-rose-500 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-rose-400"
                  >
                    <span>유튜브 파이프라인 들어가기</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <GuestStartButton
                    targetPath="/workspace?pipeline=youtube"
                    label="게스트로 시작"
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/15 px-4 py-2.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-60"
                  />
                </div>
              </div>
            </div>

            {/* Flagship Live Service Banner: Hideaway Passport Photo AI Studio */}
            <div className="mt-6 overflow-hidden rounded-3xl border border-cyan-400/35 bg-gradient-to-r from-cyan-500/[0.11] via-[#0f141c] to-emerald-500/[0.08] p-6 shadow-xl shadow-black/40 sm:p-7">
              <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
                <div className="max-w-2xl">
                  <div className="inline-flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-400/40 bg-cyan-500/15 px-3 py-1 font-mono text-[11px] font-semibold text-cyan-200">
                      <Camera className="h-3.5 w-3.5" />
                      FLAGSHIP WEB APP · LIVE
                    </span>
                    <span className="rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-200">
                      회원가입 없이 무료 · 서버 저장 0초
                    </span>
                  </div>
                  <h2 className="mt-3 text-xl font-bold tracking-tight text-white sm:text-2xl">
                    스마트폰 여권 · 증명사진 AI 스튜디오
                  </h2>
                  <p className="mt-1.5 break-keep text-xs leading-relaxed text-zinc-300 sm:text-sm">
                    스마트폰 촬영 가이드, AI 순백색 배경 제거, 외교부 7대 반려 위험 AI 검수,
                    정부24 온라인용 <strong className="text-cyan-200">300 DPI JPG</strong> 및{" "}
                    <strong className="text-emerald-200">4×6 인화지 8장 배치</strong>까지
                    사진관 없이 한 번에 완성하세요.
                  </p>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2.5">
                  <Link
                    href="/passport"
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-cyan-400 px-5 py-3 text-xs font-bold text-zinc-950 transition hover:bg-cyan-300 sm:text-sm"
                  >
                    <Camera className="h-4 w-4" />
                    <span>여권사진 바로 만들기</span>
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              </div>
            </div>

            {/* Guest Mode & History Highlights Strip */}
            <div className="mt-6 grid gap-4 md:grid-cols-3">
              <div className="rounded-2xl border border-white/10 bg-[#101217]/80 p-5">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-300">
                  <Users className="h-4 w-4" />
                  <span>게스트 모드 개방 (무료 · 1일 3회)</span>
                </div>
                <p className="mt-2 break-keep text-xs leading-relaxed text-zinc-400">
                  별도 회원가입 없이 누구나 게스트 세션으로 앱·유튜브 파이프라인을 직접
                  체험할 수 있습니다. 게스트 작업물은 대표자 데이터와 완전히 격리됩니다.
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#101217]/80 p-5">
                <div className="flex items-center gap-2 text-xs font-semibold text-sky-300">
                  <History className="h-4 w-4" />
                  <span>전용 히스토리 탭 &amp; 자유 삭제</span>
                </div>
                <p className="mt-2 break-keep text-xs leading-relaxed text-zinc-400">
                  지금까지 작업한 앱 개발·유튜브 프로젝트를 파이프라인별로 한눈에 모아보고,
                  필요 없는 프로젝트는 개별 또는 일괄 삭제할 수 있습니다.
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-[#101217]/80 p-5">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                  <Layers className="h-4 w-4" />
                  <span>레이어드 아키텍처 &amp; 검증 게이트</span>
                </div>
                <p className="mt-2 break-keep text-xs leading-relaxed text-zinc-400">
                  멀티 AI 팀 회의, 기존 기능 자동 보존, 영구 저장 브릿지에 이어 레이어 분리
                  코딩과 자동 QA 검수 파이프라인으로 순차 업그레이드됩니다.
                </p>
              </div>
            </div>
          </section>

          {/* 6-Agent AI Organization */}
          <section
            id="agents"
            className="border-t border-white/8 bg-white/[0.015] py-20"
          >
            <div className="mx-auto max-w-6xl px-6">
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

              <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
                {siteConfig.agents.map((agent) => {
                  const style = accentStyles[agent.accent];
                  return (
                    <div
                      key={agent.id}
                      className="rounded-2xl border border-white/8 bg-[#0e1015] p-6 transition hover:border-white/15"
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
                      <ul className="mt-4 space-y-1.5 border-t border-white/8 pt-3.5 text-[11px] text-zinc-400">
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
          <section id="roadmap" className="border-t border-white/8 py-20">
            <div className="mx-auto max-w-6xl px-6">
              <div className="max-w-2xl">
                <p className="font-mono text-xs uppercase tracking-widest text-sky-400">
                  Studio Upgrade Roadmap
                </p>
                <h2 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
                  4단계 스튜디오 고도화 로드맵
                </h2>
              </div>

              <div className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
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
            className="border-t border-white/8 bg-white/[0.015] py-16"
          >
            <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-6 md:flex-row md:items-center">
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
