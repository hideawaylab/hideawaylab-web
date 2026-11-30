import { NextResponse } from "next/server";
import { getPublishedAppBySlug } from "@/lib/db";

export const dynamic = "force-dynamic";

interface ManifestContext {
  params: Promise<{ slug: string }>;
}

export async function GET(_request: Request, context: ManifestContext) {
  const { slug } = await context.params;
  const app = getPublishedAppBySlug(slug);

  if (!app) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const shortName =
    app.appName.length > 12 ? app.appName.slice(0, 12) : app.appName;

  const canonicalSlug = slug.toLowerCase();
  const manifest = {
    id: `/apps/${canonicalSlug}`,
    name: app.appName,
    short_name: shortName,
    description: app.summary,
    start_url: `/apps/${canonicalSlug}`,
    scope: `/apps/${canonicalSlug}`,
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#090a0c",
    theme_color: "#090a0c",
    lang: "ko",
    icons: [
      {
        src: "/pwa-icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any maskable",
      },
      {
        src: "/pwa-icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any maskable",
      },
    ],
  };

  return new NextResponse(JSON.stringify(manifest, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
