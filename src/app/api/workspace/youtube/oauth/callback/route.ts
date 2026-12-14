import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getWorkspaceActor } from "@/lib/auth";
import {
  exchangeYoutubeOAuthCode,
  getPublicOriginFromRequest,
  getYoutubeRedirectUri,
} from "@/lib/youtube-upload";

export async function GET(request: Request) {
  const actor = await getWorkspaceActor();
  const url = new URL(request.url);
  const publicOrigin = getPublicOriginFromRequest(request);

  if (!actor || actor.kind !== "ceo") {
    return NextResponse.redirect(new URL("/workspace", publicOrigin));
  }

  const code = url.searchParams.get("code");
  const returnedState = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error");

  const cookieStore = await cookies();
  const rawStateCookie = cookieStore.get("hideaway_yt_oauth_state")?.value;

  let expectedState = "";
  let returnTo = "/workspace";
  if (rawStateCookie) {
    try {
      const parsed = JSON.parse(rawStateCookie) as {
        state?: string;
        returnTo?: string;
      };
      expectedState = parsed.state || "";
      if (parsed.returnTo && parsed.returnTo.startsWith("/")) {
        returnTo = parsed.returnTo;
      }
    } catch {
      // Ignore malformed cookie
    }
  }

  const targetUrl = new URL(returnTo, publicOrigin);

  if (oauthError) {
    targetUrl.searchParams.set("yt_error", oauthError);
    const res = NextResponse.redirect(targetUrl);
    res.cookies.delete("hideaway_yt_oauth_state");
    return res;
  }

  if (!code || !returnedState || returnedState !== expectedState) {
    targetUrl.searchParams.set("yt_error", "invalid_state");
    const res = NextResponse.redirect(targetUrl);
    res.cookies.delete("hideaway_yt_oauth_state");
    return res;
  }

  try {
    const redirectUri = getYoutubeRedirectUri(publicOrigin);
    await exchangeYoutubeOAuthCode({ code, redirectUri });
    targetUrl.searchParams.set("yt_connected", "1");
  } catch (err) {
    const reason =
      err instanceof Error ? err.message.slice(0, 120) : "token_exchange_failed";
    targetUrl.searchParams.set("yt_error", reason);
  }

  const res = NextResponse.redirect(targetUrl);
  res.cookies.delete("hideaway_yt_oauth_state");
  return res;
}
