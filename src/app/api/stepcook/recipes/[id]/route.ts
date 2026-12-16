import { NextResponse } from "next/server";
import {
  buildAnonCookieOptions,
  deleteRecipeForOwner,
  getAccountStateForActor,
  getRecipeById,
  resolveStepCookActor,
  updateRecipeForOwner,
} from "@/lib/stepcook-db";
import type { StepCookRecipeInput } from "@/lib/stepcook-types";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const recipe = getRecipeById(id);
  if (!recipe) {
    return NextResponse.json(
      { error: "레시피를 찾을 수 없습니다." },
      { status: 404 }
    );
  }
  return NextResponse.json({ recipe });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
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

  const updated = updateRecipeForOwner(
    actor.ownerId,
    id,
    body as Partial<StepCookRecipeInput>
  );
  if (!updated) {
    return NextResponse.json(
      { error: "수정 권한이 없거나 레시피를 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  const res = NextResponse.json({ recipe: updated });
  if (actor.needsAnonCookieSet) {
    res.cookies.set({
      ...buildAnonCookieOptions(),
      value: actor.needsAnonCookieSet,
    });
  }
  return res;
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const actor = await resolveStepCookActor();
  const ok = deleteRecipeForOwner(actor.ownerId, id);
  if (!ok) {
    return NextResponse.json(
      { error: "삭제 권한이 없거나 레시피를 찾을 수 없습니다." },
      { status: 404 }
    );
  }

  const account = getAccountStateForActor(actor);
  const res = NextResponse.json({ ok: true, account });
  if (actor.needsAnonCookieSet) {
    res.cookies.set({
      ...buildAnonCookieOptions(),
      value: actor.needsAnonCookieSet,
    });
  }
  return res;
}
