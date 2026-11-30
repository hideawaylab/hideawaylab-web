import Link from "next/link";
import { notFound } from "next/navigation";
import { getPublishedAppBySlug } from "@/lib/db";
import { prepareSandboxedAppHtml } from "@/lib/app-html";
import { siteConfig } from "@/config/site";

export const dynamic = "force-dynamic";

interface PublicAppPageProps {
  params: Promise<{ slug: string }>;
}

export default async function PublicPilotAppPage({
  params,
}: PublicAppPageProps) {
  const { slug } = await params;
  const app = getPublishedAppBySlug(slug);

  if (!app) {
    notFound();
  }

  return (
    <div className="flex h-screen flex-col bg-[#090a0c] text-zinc-100">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-white/10 bg-[#0d0f14] px-4 text-xs">
        <div className="flex items-center gap-2.5">
          <Link
            href="/"
            className="font-semibold text-emerald-300 hover:text-emerald-200"
          >
            {siteConfig.brand.nameEn}
          </Link>
          <span className="text-zinc-600">/</span>
          <span className="font-medium text-white">{app.appName}</span>
          <span className="rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
            PILOT v{app.version}
          </span>
        </div>
        <Link
          href="/"
          className="text-[11px] text-zinc-400 hover:text-white"
        >
          hideawaylab.kr →
        </Link>
      </header>

      {/* Isolated sandbox without allow-same-origin so generated JS cannot access host cookies or APIs */}
      <iframe
        title={app.appName}
        srcDoc={prepareSandboxedAppHtml(app.htmlCode)}
        sandbox="allow-scripts allow-forms allow-downloads allow-popups"
        className="h-full w-full flex-1 border-0 bg-white"
      />
    </div>
  );
}
