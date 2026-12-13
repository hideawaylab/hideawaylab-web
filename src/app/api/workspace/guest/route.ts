import { NextResponse } from "next/server";
import {
  clearGuestSessionCookie,
  ensureGuestSessionCookie,
  getCeoSession,
  getClientIpHash,
  getGuestSessionId,
} from "@/lib/auth";
import { getGuestDailyUsage } from "@/lib/db";

export async function GET() {
  const ceo = await getCeoSession();
  if (ceo) {
    return NextResponse.json({
      actor: "ceo",
      email: ceo.email,
      quota: null,
    });
  }

  const guestId = await getGuestSessionId();
  if (!guestId) {
    return NextResponse.json({
      actor: null,
      quota: null,
    });
  }

  const ipHash = await getClientIpHash();
  const quota = getGuestDailyUsage(guestId, ipHash);
  return NextResponse.json({
    actor: "guest",
    guestId,
    quota,
  });
}

export async function POST() {
  const ceo = await getCeoSession();
  if (ceo) {
    return NextResponse.json({
      ok: true,
      actor: "ceo",
      email: ceo.email,
      quota: null,
    });
  }

  const guestId = await ensureGuestSessionCookie();
  const ipHash = await getClientIpHash();
  const quota = getGuestDailyUsage(guestId, ipHash);

  return NextResponse.json({
    ok: true,
    actor: "guest",
    guestId,
    quota,
  });
}

export async function DELETE() {
  await clearGuestSessionCookie();
  return NextResponse.json({ ok: true });
}
