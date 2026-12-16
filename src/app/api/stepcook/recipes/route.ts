import { NextResponse } from "next/server";
import {
  buildAnonCookieOptions,
  createRecipeForOwner,
  getAccountStateForActor,
  getRecipeById,
  listRecipesForOwner,
  resolveStepCookActor,
} from "@/lib/stepcook-db";
import type { StepCookRecipeInput } from "@/lib/stepcook-types";

/**
 * GET /api/stepcook/recipes
 * Lists the current user's recipes (or returns a single shared recipe when ?share=<id>).
 */
export async function GET(request: Request) {
  const actor = await resolveStepCookActor();
  const { searchParams } = new URL(request.url);
  const shareId = searchParams.get("share")?.trim();

  const recipes = listRecipesForOwner(actor.ownerId, {
    seedStarterIfEmpty: true,
  });
  const account = getAccountStateForActor(actor);
  const sharedRecipe = shareId ? getRecipeById(shareId) : null;

  const res = NextResponse.json({ recipes, account, sharedRecipe });
  if (actor.needsAnonCookieSet) {
    res.cookies.set({
      ...buildAnonCookieOptions(),
      value: actor.needsAnonCookieSet,
    });
  }
  return res;
}

/**
 * POST /api/stepcook/recipes
 * Saves a newly created, imported, or cloned shared recipe into the current user's SQLite store.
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

  const input = body as Partial<StepCookRecipeInput>;
  if (!input.title || !input.title.trim()) {
    return NextResponse.json(
      { error: "레시피 제목을 입력해 주세요." },
      { status: 400 }
    );
  }
  if (!Array.isArray(input.steps) || input.steps.length === 0) {
    return NextResponse.json(
      { error: "최소 1개 이상의 조리 단계가 필요합니다." },
      { status: 400 }
    );
  }

  const recipe = createRecipeForOwner(actor.ownerId, {
    title: input.title,
    subtitle: input.subtitle,
    category: input.category,
    servings: input.servings,
    cookTimeMinutes: input.cookTimeMinutes,
    difficulty: input.difficulty,
    sourceType: input.sourceType,
    sourceUrl: input.sourceUrl,
    sourceName: input.sourceName,
    thumbnailUrl: input.thumbnailUrl,
    ingredients: Array.isArray(input.ingredients) ? input.ingredients : [],
    steps: input.steps,
    tips: Array.isArray(input.tips) ? input.tips : [],
    isFavorite: Boolean(input.isFavorite),
  });

  const account = getAccountStateForActor(actor);
  const res = NextResponse.json({ recipe, account }, { status: 201 });
  if (actor.needsAnonCookieSet) {
    res.cookies.set({
      ...buildAnonCookieOptions(),
      value: actor.needsAnonCookieSet,
    });
  }
  return res;
}
