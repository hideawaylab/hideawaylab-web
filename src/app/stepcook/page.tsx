import type { Metadata } from "next";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { StepCookApp } from "@/components/stepcook/StepCookApp";
import { isGeminiConfigured } from "@/lib/ai-orchestrator";
import {
  getAccountStateForActor,
  getRecipeById,
  listRecipesForOwner,
  resolveStepCookActor,
} from "@/lib/stepcook-db";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "스텝쿡 — 순차적 스마트 레시피 | Hideaway Lab",
  description:
    "유튜브·웹·사진에서 AI가 레시피를 자동 추출하고, 인분 자동 환산·단계별 타이머·음성 안내로 요리하는 설치형 스마트 레시피 웹앱입니다.",
  manifest: "/stepcook/manifest.webmanifest",
};

export default async function StepCookPage(props: {
  searchParams: Promise<{ share?: string }>;
}) {
  const sp = await props.searchParams;
  const actor = await resolveStepCookActor();
  const needsClientCookieInit = Boolean(actor.needsAnonCookieSet);
  const recipes = needsClientCookieInit
    ? []
    : listRecipesForOwner(actor.ownerId, {
        seedStarterIfEmpty: true,
      });
  const account = needsClientCookieInit
    ? { mode: "anonymous" as const, recipeCount: 0 }
    : getAccountStateForActor(actor);
  const sharedRecipe = sp.share ? getRecipeById(sp.share.trim()) : null;
  const geminiReady = isGeminiConfigured();

  return (
    <div className="relative min-h-screen bg-[#090a0c] text-zinc-100">
      <div className="pointer-events-none fixed inset-0 bg-studio-grid opacity-55" />
      <div className="pointer-events-none fixed inset-0 radial-glow" />

      <div className="relative z-10 flex min-h-screen flex-col">
        <Navbar />
        <StepCookApp
          initialRecipes={recipes}
          initialAccount={account}
          initialSharedRecipe={sharedRecipe}
          needsClientCookieInit={needsClientCookieInit}
          geminiReady={geminiReady}
        />
        <Footer />
      </div>
    </div>
  );
}
