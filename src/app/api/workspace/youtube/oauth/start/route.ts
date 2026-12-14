import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { getWorkspaceActor } from "@/lib/auth";
import {
  buildYoutubeOAuthAuthorizeUrl,
  getPublicOriginFromRequest,
  getYoutubeRedirectUri,
  isYoutubeOAuthEnvConfigured,
} from "@/lib/youtube-upload";

export async function GET(request: Request) {
  const actor = await getWorkspaceActor();
  if (!actor || actor.kind !== "ceo") {
    return NextResponse.json(
      { error: "유튜브 채널 연동은 대표자(CEO) 로그인 후 사용할 수 있습니다." },
      { status: 403 }
    );
  }

  if (!isYoutubeOAuthEnvConfigured()) {
    return NextResponse.json(
      {
        error:
          "오라클 서버 .env.local에 YOUTUBE_CLIENT_ID와 YOUTUBE_CLIENT_SECRET이 아직 설정되지 않았습니다.",
      },
      { status: 503 }
    );
  }

  const url = new URL(request.url);
  const publicOrigin = getPublicOriginFromRequest(request);
  const returnTo = url.searchParams.get("returnTo") || "/workspace";
  const safeReturnTo = returnTo.startsWith("/") ? returnTo : "/workspace";
  const state = crypto.randomBytes(16).toString("hex");
  const redirectUri = getYoutubeRedirectUri(publicOrigin);

  const authUrl = buildYoutubeOAuthAuthorizeUrl({ state, redirectUri });

  const response = NextResponse.redirect(authUrl);
  response.cookies.set(
    "hideaway_yt_oauth_state",
    JSON.stringify({ state, returnTo: safeReturnTo }),
    {
      httpOnly: true,
      sameSite: "lax",
      secure: publicOrigin.startsWith("https://"),
      maxAge: 600,
      path: "/",
    }
  );
  return response;
}
