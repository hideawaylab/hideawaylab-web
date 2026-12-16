import type { Metadata } from "next";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { PassportStudioApp } from "@/components/passport/PassportStudioApp";
import { getWorkspaceActor } from "@/lib/auth";
import { isGeminiConfigured } from "@/lib/ai-orchestrator";
import { getCachedPassportBgEnv } from "@/lib/passport-ai";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "여권사진 AI 스튜디오 — Hideaway Lab",
  description:
    "스마트폰 촬영 한 번으로 AI 순백색 배경 제거, 외교부 7대 반려 항목 검수, 정부24 300 DPI 온라인 파일 및 4×6 인화지 8장 배치까지 무료로 완성하는 전용 웹앱입니다.",
  manifest: "/passport/manifest.webmanifest",
};

export default async function PassportStudioPage() {
  // Never block page navigation on spawning a Python subprocess; client refreshes env asynchronously.
  const bgEnv = getCachedPassportBgEnv();
  const actor = await getWorkspaceActor();
  const geminiReady = isGeminiConfigured();
  const isCeo = actor?.kind === "ceo";

  return (
    <div className="relative min-h-screen bg-[#090a0c] text-zinc-100">
      <div className="pointer-events-none fixed inset-0 bg-studio-grid opacity-55" />
      <div className="pointer-events-none fixed inset-0 radial-glow" />

      <div className="relative z-10 flex min-h-screen flex-col">
        <Navbar />
        <PassportStudioApp
          initialBgEnv={bgEnv}
          geminiReady={geminiReady}
          isCeo={isCeo}
        />
        <Footer />
      </div>
    </div>
  );
}
