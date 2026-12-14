import { NextResponse } from "next/server";
import { getWorkspaceActor } from "@/lib/auth";
import { getProviderStatuses } from "@/lib/ai-providers";

export async function GET() {
  const actor = await getWorkspaceActor();
  const allProviders = getProviderStatuses();

  // Only CEO sees paid provider connectivity; guests see only free Gemini status.
  const providers =
    actor?.kind === "ceo"
      ? allProviders
      : allProviders.filter((p) => p.id === "gemini");

  return NextResponse.json({
    providers,
  });
}
