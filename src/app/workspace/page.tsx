import { getWorkspaceActor, isAuthConfigured } from "@/lib/auth";
import {
  getGuestDailyUsage,
  listTasksWithLogs,
  type PipelineType,
} from "@/lib/db";
import { isGeminiConfigured } from "@/lib/ai-orchestrator";
import { getProviderStatuses } from "@/lib/ai-providers";
import { siteConfig } from "@/config/site";
import { WorkspaceDashboard } from "@/components/workspace/WorkspaceDashboard";
import { WorkspaceLoginForm } from "@/components/workspace/WorkspaceLoginForm";

export const dynamic = "force-dynamic";

interface WorkspacePageProps {
  searchParams: Promise<{ pipeline?: string }>;
}

export default async function WorkspacePage({
  searchParams,
}: WorkspacePageProps) {
  const { pipeline } = await searchParams;
  const initialPipeline: PipelineType =
    pipeline === "youtube" ? "youtube" : "app";

  const actor = await getWorkspaceActor();
  const providerStatuses = getProviderStatuses();

  if (actor?.kind === "ceo") {
    const initialTasks = listTasksWithLogs({ ownerType: "ceo" });
    return (
      <WorkspaceDashboard
        mode="authenticated"
        ceoEmail={actor.email}
        initialPipeline={initialPipeline}
        initialTasks={initialTasks}
        providerStatuses={providerStatuses}
        hasGeminiApiKey={isGeminiConfigured()}
      />
    );
  }

  if (actor?.kind === "guest") {
    const initialTasks = listTasksWithLogs({ guestSessionId: actor.guestId });
    const guestQuota = getGuestDailyUsage(actor.guestId, actor.ipHash);
    return (
      <WorkspaceDashboard
        mode="guest"
        guestQuota={guestQuota}
        initialPipeline={initialPipeline}
        initialTasks={initialTasks}
        providerStatuses={providerStatuses.filter((p) => p.id === "gemini")}
        hasGeminiApiKey={isGeminiConfigured()}
      />
    );
  }

  return (
    <WorkspaceLoginForm
      isAuthConfigured={isAuthConfigured()}
      defaultEmail={siteConfig.business.email}
      initialPipeline={initialPipeline}
    />
  );
}
