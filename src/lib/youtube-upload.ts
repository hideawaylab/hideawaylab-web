import fs from "node:fs";
import {
  getYoutubeOAuthToken,
  saveYoutubeOAuthToken,
  type YoutubeOAuthRecord,
} from "./db";

const GOOGLE_OAUTH_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
const YOUTUBE_CHANNELS_URL =
  "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true";
const YOUTUBE_RESUMABLE_UPLOAD_URL =
  "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status";

export function isYoutubeOAuthEnvConfigured(): boolean {
  return Boolean(
    process.env.YOUTUBE_CLIENT_ID?.trim() &&
      process.env.YOUTUBE_CLIENT_SECRET?.trim()
  );
}

export function getPublicOriginFromRequest(request: Request): string {
  const configuredRedirect = process.env.YOUTUBE_REDIRECT_URI?.trim();
  if (configuredRedirect) {
    try {
      return new URL(configuredRedirect).origin;
    } catch {
      // Ignore invalid env URL
    }
  }

  const forwardedHost =
    request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
    request.headers.get("host")?.split(",")[0]?.trim() ||
    "";
  const forwardedProto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";

  if (
    forwardedHost &&
    !forwardedHost.startsWith("localhost") &&
    !forwardedHost.startsWith("127.0.0.1")
  ) {
    return `${forwardedProto}://${forwardedHost}`;
  }

  const url = new URL(request.url);
  if (
    url.hostname !== "localhost" &&
    url.hostname !== "127.0.0.1" &&
    url.hostname !== "0.0.0.0"
  ) {
    return url.origin;
  }

  return "https://hideawaylab.kr";
}

export function getYoutubeRedirectUri(requestOrigin?: string): string {
  const configured = process.env.YOUTUBE_REDIRECT_URI?.trim();
  if (configured) return configured;
  const fallbackOrigin =
    requestOrigin &&
    !requestOrigin.includes("localhost") &&
    !requestOrigin.includes("127.0.0.1")
      ? requestOrigin
      : "https://hideawaylab.kr";
  const base = fallbackOrigin.replace(/\/$/, "");
  return `${base}/api/workspace/youtube/oauth/callback`;
}

export function buildYoutubeOAuthAuthorizeUrl(params: {
  state: string;
  redirectUri: string;
}): string {
  const clientId = process.env.YOUTUBE_CLIENT_ID?.trim();
  if (!clientId) {
    throw new Error(
      "YOUTUBE_CLIENT_ID가 서버 .env.local에 설정되지 않았습니다."
    );
  }
  const url = new URL(GOOGLE_OAUTH_AUTH_URL);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set(
    "scope",
    "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly"
  );
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("state", params.state);
  return url.toString();
}

export async function exchangeYoutubeOAuthCode(params: {
  code: string;
  redirectUri: string;
}): Promise<YoutubeOAuthRecord> {
  const clientId = process.env.YOUTUBE_CLIENT_ID?.trim();
  const clientSecret = process.env.YOUTUBE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new Error(
      "YOUTUBE_CLIENT_ID 또는 YOUTUBE_CLIENT_SECRET이 서버에 설정되지 않았습니다."
    );
  }

  const tokenRes = await fetch(GOOGLE_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: params.code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: params.redirectUri,
      grant_type: "authorization_code",
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => "");
    throw new Error(
      `Google OAuth 토큰 발급 실패 (HTTP ${tokenRes.status}): ${errText.slice(0, 180)}`
    );
  }

  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
  };
  if (!tokenData.access_token) {
    throw new Error("Google OAuth access_token을 받지 못했습니다.");
  }

  // Fetch connected YouTube channel identity
  const chRes = await fetch(YOUTUBE_CHANNELS_URL, {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
  });
  let channelId = "unknown";
  let channelTitle = "연결된 유튜브 채널";
  let channelHandle: string | null = null;

  if (chRes.ok) {
    const chData = (await chRes.json()) as {
      items?: Array<{
        id?: string;
        snippet?: { title?: string; customUrl?: string };
      }>;
    };
    const first = chData.items?.[0];
    if (first?.id) {
      channelId = first.id;
      channelTitle = first.snippet?.title || channelTitle;
      channelHandle = first.snippet?.customUrl || null;
    }
  }

  const expiryMs = Date.now() + Math.max(60, (tokenData.expires_in ?? 3600) - 60) * 1000;

  return saveYoutubeOAuthToken({
    channelId,
    channelTitle,
    channelHandle,
    refreshToken: tokenData.refresh_token || "",
    accessToken: tokenData.access_token,
    expiryMs,
  });
}

async function getValidYoutubeAccessToken(): Promise<{
  accessToken: string;
  channelTitle: string;
  channelHandle: string | null;
}> {
  const stored = getYoutubeOAuthToken();
  if (!stored) {
    throw new Error(
      "유튜브 채널이 아직 연결되지 않았습니다. 먼저 [유튜브 채널 연결] 버튼을 눌러 @hideawaylog 계정을 승인해 주세요."
    );
  }

  if (stored.accessToken && stored.expiryMs > Date.now() + 30_000) {
    return {
      accessToken: stored.accessToken,
      channelTitle: stored.channelTitle,
      channelHandle: stored.channelHandle,
    };
  }

  const clientId = process.env.YOUTUBE_CLIENT_ID?.trim();
  const clientSecret = process.env.YOUTUBE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret || !stored.refreshToken) {
    throw new Error(
      "유튜브 인증 토큰을 갱신할 수 없습니다. [유튜브 채널 다시 연결]을 진행해 주세요."
    );
  }

  const refreshRes = await fetch(GOOGLE_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: stored.refreshToken,
      grant_type: "refresh_token",
    }),
  });

  if (!refreshRes.ok) {
    const errText = await refreshRes.text().catch(() => "");
    if (/invalid_grant|expired|revoked/i.test(errText)) {
      throw new Error(
        "OAUTH_TOKEN_EXPIRED: 구글 OAuth 인증 토큰이 만료되었습니다(테스트 앱은 7일마다 만료). 아래 [채널 다시 연결하기] 버튼을 눌러 1회 재승인해 주세요."
      );
    }
    throw new Error(
      `유튜브 액세스 토큰 갱신 실패 (HTTP ${refreshRes.status}): ${errText.slice(0, 160)}`
    );
  }

  const data = (await refreshRes.json()) as {
    access_token?: string;
    expires_in?: number;
  };
  if (!data.access_token) {
    throw new Error("유튜브 액세스 토큰을 갱신하지 못했습니다.");
  }

  const expiryMs = Date.now() + Math.max(60, (data.expires_in ?? 3600) - 60) * 1000;
  saveYoutubeOAuthToken({
    channelId: stored.channelId,
    channelTitle: stored.channelTitle,
    channelHandle: stored.channelHandle,
    refreshToken: stored.refreshToken,
    accessToken: data.access_token,
    expiryMs,
  });

  return {
    accessToken: data.access_token,
    channelTitle: stored.channelTitle,
    channelHandle: stored.channelHandle,
  };
}

/**
 * Uploads a rendered MP4 directly to the connected CEO YouTube channel via
 * YouTube Data API v3 Resumable Upload (0-cost quota: 1,600 units/video, up to 6 videos/day).
 */
export async function uploadMp4ToYoutubeChannel(params: {
  mp4FilePath: string;
  title: string;
  description: string;
  tags: string[];
  privacyStatus?: "private" | "unlisted" | "public";
  isShorts?: boolean;
}): Promise<{
  youtubeVideoId: string;
  youtubeUrl: string;
  studioEditUrl: string;
  privacyStatus: string;
  channelTitle: string;
}> {
  if (!fs.existsSync(params.mp4FilePath)) {
    throw new Error("업로드할 완성 MP4 파일을 서버에서 찾을 수 없습니다.");
  }

  const { accessToken, channelTitle } = await getValidYoutubeAccessToken();
  const stat = fs.statSync(params.mp4FilePath);
  const privacyStatus = params.privacyStatus ?? "private";

  const cleanTags = params.tags
    .map((t) => t.trim().replace(/^#/, ""))
    .filter(Boolean)
    .slice(0, 15);
  if (params.isShorts && !cleanTags.some((t) => t.toLowerCase() === "shorts")) {
    cleanTags.unshift("Shorts");
  }

  const finalDescription =
    params.isShorts && !/#shorts/i.test(params.description)
      ? `${params.description}\n\n#Shorts`
      : params.description;

  // Step 1: Initiate Resumable Upload Session
  const initRes = await fetch(YOUTUBE_RESUMABLE_UPLOAD_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Length": String(stat.size),
      "X-Upload-Content-Type": "video/mp4",
    },
    body: JSON.stringify({
      snippet: {
        title: params.title.slice(0, 95),
        description: finalDescription.slice(0, 4800),
        tags: cleanTags,
        categoryId: "19", // Travel & Events (fits 여행·핫플·일상 브이로그)
        defaultLanguage: "ko",
      },
      status: {
        privacyStatus,
        selfDeclaredMadeForKids: false,
      },
    }),
  });

  if (!initRes.ok) {
    const errText = await initRes.text().catch(() => "");
    throw new Error(
      `유튜브 업로드 세션 시작 실패 (HTTP ${initRes.status}): ${errText.slice(0, 220)}`
    );
  }

  const uploadLocation = initRes.headers.get("location");
  if (!uploadLocation) {
    throw new Error("유튜브 업로드 URL(Location 헤더)을 받지 못했습니다.");
  }

  // Step 2: Upload MP4 bytes
  const mp4Buffer = fs.readFileSync(params.mp4FilePath);
  const putRes = await fetch(uploadLocation, {
    method: "PUT",
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(mp4Buffer.length),
    },
    body: mp4Buffer,
  });

  if (!putRes.ok) {
    const errText = await putRes.text().catch(() => "");
    throw new Error(
      `유튜브 MP4 파일 전송 실패 (HTTP ${putRes.status}): ${errText.slice(0, 220)}`
    );
  }

  const uploaded = (await putRes.json()) as {
    id?: string;
    status?: { privacyStatus?: string };
  };
  if (!uploaded.id) {
    throw new Error("유튜브 업로드 응답에서 영상 ID를 확인할 수 없습니다.");
  }

  const youtubeVideoId = uploaded.id;
  const resolvedPrivacy = uploaded.status?.privacyStatus || privacyStatus;
  const youtubeUrl = params.isShorts
    ? `https://www.youtube.com/shorts/${youtubeVideoId}`
    : `https://www.youtube.com/watch?v=${youtubeVideoId}`;
  const studioEditUrl = `https://studio.youtube.com/video/${youtubeVideoId}/edit`;

  return {
    youtubeVideoId,
    youtubeUrl,
    studioEditUrl,
    privacyStatus: resolvedPrivacy,
    channelTitle,
  };
}
