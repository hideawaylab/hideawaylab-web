import { notFound, redirect } from "next/navigation";
import { canActorAccessTask, getWorkspaceActor } from "@/lib/auth";
import { getGuestDailyUsage, getProjectDetail } from "@/lib/db";
import { isGeminiConfigured } from "@/lib/ai-orchestrator";
import { getProviderStatuses } from "@/lib/ai-providers";
import { checkYoutubeRenderEnv } from "@/lib/youtube-studio";
import { ProjectDetailWorkspace } from "@/components/workspace/ProjectDetailWorkspace";

export const dynamic = "force-dynamic";

interface ProjectDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function WorkspaceProjectDetailPage({
  params,
}: ProjectDetailPageProps) {
  const actor = await getWorkspaceActor();
  if (!actor) {
    redirect("/workspace");
  }

  const { id } = await params;
  const bundle = getProjectDetail(id);
  if (!bundle || !canActorAccessTask(actor, bundle.task)) {
    notFound();
  }

  const guestQuota =
    actor.kind === "guest"
      ? getGuestDailyUsage(actor.guestId, actor.ipHash)
      : null;

  const youtubeRenderEnv = await checkYoutubeRenderEnv();

  const allProviders = getProviderStatuses();
  const visibleProviders =
    actor.kind === "ceo"
      ? allProviders
      : allProviders.filter((p) => p.id === "gemini");

  return (
    <ProjectDetailWorkspace
      mode={actor.kind === "ceo" ? "authenticated" : "guest"}
      ceoEmail={actor.kind === "ceo" ? actor.email : undefined}
      guestQuota={guestQuota}
      providerStatuses={visibleProviders}
      initialTask={bundle.task}
      initialMessages={bundle.messages}
      initialApps={bundle.apps}
      initialVideos={bundle.videos}
      youtubeRenderEnv={youtubeRenderEnv}
      hasGeminiApiKey={isGeminiConfigured()}
    />
  );
}
