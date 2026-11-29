import { notFound, redirect } from "next/navigation";
import { getCeoSession } from "@/lib/auth";
import { getProjectDetail } from "@/lib/db";
import { isGeminiConfigured } from "@/lib/ai-orchestrator";
import { ProjectDetailWorkspace } from "@/components/workspace/ProjectDetailWorkspace";

export const dynamic = "force-dynamic";

interface ProjectDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function WorkspaceProjectDetailPage({
  params,
}: ProjectDetailPageProps) {
  const session = await getCeoSession();
  if (!session) {
    redirect("/workspace");
  }

  const { id } = await params;
  const bundle = getProjectDetail(id);
  if (!bundle) {
    notFound();
  }

  return (
    <ProjectDetailWorkspace
      mode="authenticated"
      ceoEmail={session.email}
      initialTask={bundle.task}
      initialMessages={bundle.messages}
      initialApps={bundle.apps}
      hasGeminiApiKey={isGeminiConfigured()}
    />
  );
}
