import { NextResponse } from "next/server";
import { getWorkspaceActor } from "@/lib/auth";
import { clearYoutubeOAuthToken, getYoutubeOAuthToken } from "@/lib/db";
import {
  getPublicOriginFromRequest,
  getYoutubeRedirectUri,
  isYoutubeOAuthEnvConfigured,
} from "@/lib/youtube-upload";

export async function GET(request: Request) {
  const actor = await getWorkspaceActor();
  if (!actor || actor.kind !== "ceo") {
    return NextResponse.json({
      envConfigured: false,
      connected: false,
      channelTitle: null,
      channelHandle: null,
    });
  }

  const origin = getPublicOriginFromRequest(request);
  const envConfigured = isYoutubeOAuthEnvConfigured();
  const token = getYoutubeOAuthToken();

  return NextResponse.json({
    envConfigured,
    connected: Boolean(token && token.refreshToken),
    channelTitle: token?.channelTitle ?? null,
    channelHandle: token?.channelHandle ?? null,
    channelId: token?.channelId ?? null,
    redirectUri: getYoutubeRedirectUri(origin),
  });
}

export async function DELETE() {
  const actor = await getWorkspaceActor();
  if (!actor || actor.kind !== "ceo") {
    return NextResponse.json(
      { error: "대표자(CEO) 전용 기능입니다." },
      { status: 403 }
    );
  }
  clearYoutubeOAuthToken();
  return NextResponse.json({ ok: true });
}
