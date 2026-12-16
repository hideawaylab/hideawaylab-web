import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  STEPCOOK_AUTH_COOKIE,
  buildAuthCookieOptions,
  getAccountStateForActor,
  listRecipesForOwner,
  loginStepCookUser,
  registerStepCookUser,
  resolveStepCookActor,
  revokeStepCookSession,
} from "@/lib/stepcook-db";

/**
 * POST /api/stepcook/auth
 * Supports:
 * - action: "register" (creates email/password account & auto-merges anonymous recipes)
 * - action: "login" (logs in & auto-merges any newly saved anonymous recipes)
 * - action: "logout" (revokes session cookie and returns to anonymous device view)
 */
export async function POST(request: Request) {
  const actor = await resolveStepCookActor();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "잘못된 요청 형식입니다." },
      { status: 400 }
    );
  }

  const payload = body as {
    action?: string;
    email?: string;
    password?: string;
    displayName?: string;
  };

  if (payload.action === "logout") {
    const store = await cookies();
    const raw = store.get(STEPCOOK_AUTH_COOKIE)?.value;
    revokeStepCookSession(raw);
    const res = NextResponse.json({ ok: true });
    res.cookies.set({
      ...buildAuthCookieOptions(),
      value: "",
      maxAge: 0,
    });
    return res;
  }

  try {
    const result =
      payload.action === "register"
        ? registerStepCookUser({
            email: payload.email || "",
            password: payload.password || "",
            displayName: payload.displayName,
            anonOwnerId: actor.anonOwnerId,
          })
        : loginStepCookUser({
            email: payload.email || "",
            password: payload.password || "",
            anonOwnerId: actor.anonOwnerId,
          });

    const nextOwnerId = `user:${result.userId}`;
    const recipes = listRecipesForOwner(nextOwnerId, {
      seedStarterIfEmpty: true,
    });
    const account = getAccountStateForActor({
      ownerId: nextOwnerId,
      mode: "account",
      userId: result.userId,
      email: result.email,
      displayName: result.displayName,
    });

    const res = NextResponse.json({
      ok: true,
      mergedCount: result.mergedCount,
      account,
      recipes,
    });
    res.cookies.set({
      ...buildAuthCookieOptions(),
      value: result.sessionToken,
    });
    return res;
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : "계정 처리 중 오류가 발생했습니다.";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
