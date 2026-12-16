import { NextResponse } from "next/server";

export async function GET() {
  const manifest = {
    name: "스텝쿡 — 순차적 스마트 레시피",
    short_name: "스텝쿡",
    description:
      "유튜브·웹·사진에서 AI가 레시피를 자동 추출하고, 단계별 타이머·인분 자동 환산·음성 안내로 요리하는 스마트 레시피 저장소",
    start_url: "/stepcook",
    scope: "/stepcook",
    display: "standalone",
    orientation: "portrait",
    background_color: "#090a0c",
    theme_color: "#10b981",
    lang: "ko",
    icons: [
      {
        src: "/stepcook-icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any maskable",
      },
    ],
  };

  return NextResponse.json(manifest, {
    headers: {
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
