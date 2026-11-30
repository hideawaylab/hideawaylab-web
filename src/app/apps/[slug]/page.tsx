import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { getPublishedAppBySlug } from "@/lib/db";
import { prepareSandboxedAppHtml } from "@/lib/app-html";
import { siteConfig } from "@/config/site";
import { PilotAppShell } from "@/components/apps/PilotAppShell";

export const dynamic = "force-dynamic";

interface PublicAppPageProps {
  params: Promise<{ slug: string }>;
}

export const viewport: Viewport = {
  themeColor: "#090a0c",
  width: "device-width",
  initialScale: 1,
};

export async function generateMetadata({
  params,
}: PublicAppPageProps): Promise<Metadata> {
  const { slug } = await params;
  const app = getPublishedAppBySlug(slug);

  if (!app) {
    return {
      title: "앱을 찾을 수 없습니다",
    };
  }

  return {
    title: app.appName,
    description: app.summary,
    manifest: `/apps/${slug.toLowerCase()}/manifest.webmanifest`,
    appleWebApp: {
      capable: true,
      statusBarStyle: "black-translucent",
      title: app.appName,
    },
    icons: {
      icon: "/pwa-icon-192.png",
      apple: "/pwa-icon-192.png",
    },
  };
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
    <PilotAppShell
      brandName={siteConfig.brand.nameEn}
      appName={app.appName}
      versionLabel={app.versionLabel}
      htmlCode={prepareSandboxedAppHtml(app.htmlCode)}
    />
  );
}
