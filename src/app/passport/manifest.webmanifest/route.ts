import { NextResponse } from "next/server";

export async function GET() {
  const manifest = {
    name: "하이드어웨이 여권사진 AI 스튜디오",
    short_name: "여권사진 AI",
    description:
      "핸드폰으로 찍으면 외교부 규격 여권사진·반명함·미국비자 사진으로 자동 완성 (AI 흰 배경 제거 · 반려 검수 · 4×6 인화 판형)",
    start_url: "/passport",
    scope: "/passport",
    display: "standalone",
    background_color: "#090a0c",
    theme_color: "#10b981",
    lang: "ko",
  };

  return new NextResponse(JSON.stringify(manifest), {
    status: 200,
    headers: {
      "Content-Type": "application/manifest+json; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
}
