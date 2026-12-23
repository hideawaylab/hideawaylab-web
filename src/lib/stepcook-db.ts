import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { cookies } from "next/headers";
import {
  STARTER_SAMPLE_RECIPE,
  STEPCOOK_CATEGORIES,
  type StepCookAccountState,
  type StepCookCategory,
  type StepCookIngredient,
  type StepCookRecipe,
  type StepCookRecipeInput,
  type StepCookStep,
} from "./stepcook-types";

export const STEPCOOK_ANON_COOKIE = "stepcook_anon_id";
export const STEPCOOK_AUTH_COOKIE = "stepcook_user_session";

const ANON_MAX_AGE_SECONDS = 60 * 60 * 24 * 365; // 1 year persistent device identity
const AUTH_MAX_AGE_SECONDS = 60 * 60 * 24 * 90; // 90 days logged-in session

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "stepcook.db");

let dbInstance: DatabaseSync | null = null;

function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const db = new DatabaseSync(DB_PATH);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");

  db.exec(`
    CREATE TABLE IF NOT EXISTS stepcook_users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS stepcook_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES stepcook_users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS stepcook_recipes (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT '한식',
      servings INTEGER NOT NULL DEFAULT 2,
      cook_time_minutes INTEGER NOT NULL DEFAULT 20,
      difficulty TEXT NOT NULL DEFAULT '쉬움',
      source_type TEXT NOT NULL DEFAULT 'manual',
      source_url TEXT,
      source_name TEXT,
      thumbnail_url TEXT,
      ingredients_json TEXT NOT NULL,
      steps_json TEXT NOT NULL,
      tips_json TEXT NOT NULL DEFAULT '[]',
      is_favorite INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_stepcook_recipes_owner
      ON stepcook_recipes (owner_id, is_favorite DESC, updated_at DESC);
  `);

  dbInstance = db;
  return db;
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPasswordHash(password: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const expected = Buffer.from(keyHex, "hex");
    const derived = crypto.scryptSync(password, salt, expected.length);
    return (
      derived.length === expected.length &&
      crypto.timingSafeEqual(derived, expected)
    );
  } catch {
    return false;
  }
}

export interface StepCookResolvedActor {
  ownerId: string;
  mode: "anonymous" | "account";
  userId?: string;
  email?: string;
  displayName?: string;
  anonOwnerId?: string;
  needsAnonCookieSet?: string;
}

function isValidAnonId(val: string | undefined): val is string {
  return Boolean(val && /^anon_[a-f0-9]{24}$/.test(val));
}

export function createAnonOwnerId(): string {
  return `anon_${crypto.randomBytes(12).toString("hex")}`;
}

/**
 * Resolves the current StepCook visitor:
 * 1) If logged into a StepCook account (`stepcook_user_session`), uses `user:<userId>`.
 * 2) Otherwise uses persistent anonymous device cookie (`anon_<hex>`), generating one if absent.
 */
export async function resolveStepCookActor(): Promise<StepCookResolvedActor> {
  const store = await cookies();
  const rawAnon = store.get(STEPCOOK_ANON_COOKIE)?.value?.trim();
  const anonOwnerId = isValidAnonId(rawAnon) ? rawAnon : undefined;

  const rawSession = store.get(STEPCOOK_AUTH_COOKIE)?.value?.trim();
  if (rawSession) {
    const db = getDb();
    const row = db
      .prepare(
        `SELECT u.id, u.email, u.display_name, s.expires_at
         FROM stepcook_sessions s
         JOIN stepcook_users u ON u.id = s.user_id
         WHERE s.token_hash = ?`
      )
      .get(hashToken(rawSession)) as
      | { id: string; email: string; display_name: string; expires_at: string }
      | undefined;

    if (row && Date.parse(row.expires_at) > Date.now()) {
      return {
        ownerId: `user:${row.id}`,
        mode: "account",
        userId: row.id,
        email: row.email,
        displayName: row.display_name,
        anonOwnerId,
      };
    }
  }

  if (anonOwnerId) {
    return {
      ownerId: anonOwnerId,
      mode: "anonymous",
      anonOwnerId,
    };
  }

  const freshAnon = createAnonOwnerId();
  return {
    ownerId: freshAnon,
    mode: "anonymous",
    anonOwnerId: freshAnon,
    needsAnonCookieSet: freshAnon,
  };
}

export function buildAnonCookieOptions() {
  return {
    name: STEPCOOK_ANON_COOKIE,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ANON_MAX_AGE_SECONDS,
  };
}

export function buildAuthCookieOptions() {
  return {
    name: STEPCOOK_AUTH_COOKIE,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: AUTH_MAX_AGE_SECONDS,
  };
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function normalizeCategory(val: unknown): StepCookCategory {
  if (
    typeof val === "string" &&
    (STEPCOOK_CATEGORIES as readonly string[]).includes(val)
  ) {
    return val as StepCookCategory;
  }
  return "한식";
}

function rowToRecipe(row: Record<string, unknown>): StepCookRecipe {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    title: String(row.title),
    subtitle: String(row.subtitle ?? ""),
    category: normalizeCategory(row.category),
    servings: Math.max(1, Number(row.servings) || 2),
    cookTimeMinutes: Math.max(1, Number(row.cook_time_minutes) || 20),
    difficulty:
      row.difficulty === "어려움" || row.difficulty === "보통"
        ? row.difficulty
        : "쉬움",
    sourceType:
      row.source_type === "search" ||
      row.source_type === "url" ||
      row.source_type === "youtube" ||
      row.source_type === "image" ||
      row.source_type === "shared"
        ? row.source_type
        : "manual",
    sourceUrl: typeof row.source_url === "string" ? row.source_url : undefined,
    sourceName:
      typeof row.source_name === "string" ? row.source_name : undefined,
    thumbnailUrl:
      typeof row.thumbnail_url === "string" ? row.thumbnail_url : undefined,
    ingredients: safeParseJson<StepCookIngredient[]>(
      row.ingredients_json as string,
      []
    ),
    steps: safeParseJson<StepCookStep[]>(row.steps_json as string, []),
    tips: safeParseJson<string[]>(row.tips_json as string, []),
    isFavorite: Boolean(row.is_favorite),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function listRecipesForOwner(
  ownerId: string,
  options?: { seedStarterIfEmpty?: boolean }
): StepCookRecipe[] {
  const db = getDb();
  let rows = db
    .prepare(
      `SELECT * FROM stepcook_recipes
       WHERE owner_id = ?
       ORDER BY is_favorite DESC, updated_at DESC`
    )
    .all(ownerId) as Array<Record<string, unknown>>;

  if (rows.length === 0 && options?.seedStarterIfEmpty) {
    createRecipeForOwner(ownerId, STARTER_SAMPLE_RECIPE);
    rows = db
      .prepare(
        `SELECT * FROM stepcook_recipes
         WHERE owner_id = ?
         ORDER BY is_favorite DESC, updated_at DESC`
      )
      .all(ownerId) as Array<Record<string, unknown>>;
  }

  return rows.map(rowToRecipe);
}

export function getRecipeById(recipeId: string): StepCookRecipe | null {
  const db = getDb();
  const row = db
    .prepare(`SELECT * FROM stepcook_recipes WHERE id = ?`)
    .get(recipeId) as Record<string, unknown> | undefined;
  return row ? rowToRecipe(row) : null;
}

export function createRecipeForOwner(
  ownerId: string,
  input: StepCookRecipeInput
): StepCookRecipe {
  const db = getDb();
  const id = `rcp_${crypto.randomBytes(8).toString("hex")}`;
  const now = new Date().toISOString();

  const title = (input.title || "").trim().slice(0, 120) || "제목 없는 레시피";
  const subtitle = (input.subtitle || "").trim().slice(0, 220);
  const category = normalizeCategory(input.category);
  const servings = Math.max(1, Math.min(20, Math.round(input.servings || 2)));
  const cookTimeMinutes = Math.max(
    1,
    Math.min(600, Math.round(input.cookTimeMinutes || 20))
  );
  const difficulty =
    input.difficulty === "어려움" || input.difficulty === "보통"
      ? input.difficulty
      : "쉬움";

  const ingredients = (input.ingredients || [])
    .filter((i) => i && typeof i.name === "string" && i.name.trim())
    .slice(0, 60)
    .map((i) => ({
      name: i.name.trim().slice(0, 80),
      amount: (i.amount || "").trim().slice(0, 50),
      ...(i.note?.trim() ? { note: i.note.trim().slice(0, 80) } : {}),
    }));

  const steps = (input.steps || [])
    .filter((s) => s && typeof s.instruction === "string" && s.instruction.trim())
    .slice(0, 40)
    .map((s, idx) => ({
      order: idx + 1,
      title: (s.title || `단계 ${idx + 1}`).trim().slice(0, 80),
      instruction: s.instruction.trim().slice(0, 800),
      ...(typeof s.timerSeconds === "number" && s.timerSeconds > 0
        ? { timerSeconds: Math.min(14400, Math.round(s.timerSeconds)) }
        : {}),
      ...(s.tip?.trim() ? { tip: s.tip.trim().slice(0, 200) } : {}),
      ...(s.userMemo?.trim()
        ? { userMemo: s.userMemo.trim().slice(0, 500) }
        : {}),
    }));

  const tips = (input.tips || [])
    .filter((t) => typeof t === "string" && t.trim())
    .slice(0, 10)
    .map((t) => t.trim().slice(0, 220));

  db.prepare(
    `INSERT INTO stepcook_recipes (
      id, owner_id, title, subtitle, category, servings, cook_time_minutes,
      difficulty, source_type, source_url, source_name, thumbnail_url,
      ingredients_json, steps_json, tips_json, is_favorite, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    ownerId,
    title,
    subtitle,
    category,
    servings,
    cookTimeMinutes,
    difficulty,
    input.sourceType || "manual",
    input.sourceUrl?.trim() || null,
    input.sourceName?.trim() || null,
    input.thumbnailUrl?.trim() || null,
    JSON.stringify(ingredients),
    JSON.stringify(steps),
    JSON.stringify(tips),
    input.isFavorite ? 1 : 0,
    now,
    now
  );

  return getRecipeById(id)!;
}

export function updateRecipeForOwner(
  ownerId: string,
  recipeId: string,
  patch: Partial<StepCookRecipeInput>
): StepCookRecipe | null {
  const existing = getRecipeById(recipeId);
  if (!existing || existing.ownerId !== ownerId) return null;

  const db = getDb();
  const now = new Date().toISOString();

  const nextTitle =
    typeof patch.title === "string" && patch.title.trim()
      ? patch.title.trim().slice(0, 120)
      : existing.title;
  const nextSubtitle =
    typeof patch.subtitle === "string"
      ? patch.subtitle.trim().slice(0, 220)
      : existing.subtitle;
  const nextCategory = patch.category
    ? normalizeCategory(patch.category)
    : existing.category;
  const nextServings =
    typeof patch.servings === "number"
      ? Math.max(1, Math.min(20, Math.round(patch.servings)))
      : existing.servings;
  const nextCookTime =
    typeof patch.cookTimeMinutes === "number"
      ? Math.max(1, Math.min(600, Math.round(patch.cookTimeMinutes)))
      : existing.cookTimeMinutes;
  const nextDifficulty =
    patch.difficulty === "어려움" ||
    patch.difficulty === "보통" ||
    patch.difficulty === "쉬움"
      ? patch.difficulty
      : existing.difficulty;
  const nextFavorite =
    typeof patch.isFavorite === "boolean"
      ? patch.isFavorite
      : existing.isFavorite;
  const nextIngredients = Array.isArray(patch.ingredients)
    ? patch.ingredients
        .filter((i) => i && i.name?.trim())
        .slice(0, 60)
        .map((i) => ({
          name: i.name.trim().slice(0, 80),
          amount: (i.amount || "").trim().slice(0, 50),
          ...(i.note?.trim() ? { note: i.note.trim().slice(0, 80) } : {}),
        }))
    : existing.ingredients;
  const nextSteps = Array.isArray(patch.steps)
    ? patch.steps
        .filter((s) => s && s.instruction?.trim())
        .slice(0, 40)
        .map((s, idx) => ({
          order: idx + 1,
          title: (s.title || `단계 ${idx + 1}`).trim().slice(0, 80),
          instruction: s.instruction.trim().slice(0, 800),
          ...(typeof s.timerSeconds === "number" && s.timerSeconds > 0
            ? { timerSeconds: Math.min(14400, Math.round(s.timerSeconds)) }
            : {}),
          ...(s.tip?.trim() ? { tip: s.tip.trim().slice(0, 200) } : {}),
          ...(s.userMemo?.trim()
            ? { userMemo: s.userMemo.trim().slice(0, 500) }
            : {}),
        }))
    : existing.steps;
  const nextTips = Array.isArray(patch.tips)
    ? patch.tips
        .filter((t) => typeof t === "string" && t.trim())
        .slice(0, 10)
        .map((t) => t.trim().slice(0, 220))
    : existing.tips;

  db.prepare(
    `UPDATE stepcook_recipes
     SET title = ?, subtitle = ?, category = ?, servings = ?, cook_time_minutes = ?,
         difficulty = ?, ingredients_json = ?, steps_json = ?, tips_json = ?,
         is_favorite = ?, updated_at = ?
     WHERE id = ? AND owner_id = ?`
  ).run(
    nextTitle,
    nextSubtitle,
    nextCategory,
    nextServings,
    nextCookTime,
    nextDifficulty,
    JSON.stringify(nextIngredients),
    JSON.stringify(nextSteps),
    JSON.stringify(nextTips),
    nextFavorite ? 1 : 0,
    now,
    recipeId,
    ownerId
  );

  return getRecipeById(recipeId);
}

export function deleteRecipeForOwner(
  ownerId: string,
  recipeId: string
): boolean {
  const db = getDb();
  const res = db
    .prepare(`DELETE FROM stepcook_recipes WHERE id = ? AND owner_id = ?`)
    .run(recipeId, ownerId);
  return Number(res.changes) > 0;
}

/**
 * Merges any recipes created under an anonymous device cookie into a logged-in user account
 * so users never lose recipes saved before signing up or logging in.
 */
export function mergeAnonymousRecipesIntoUser(
  anonOwnerId: string | undefined,
  userId: string
): number {
  if (!anonOwnerId || !anonOwnerId.startsWith("anon_")) return 0;
  const db = getDb();
  const targetOwnerId = `user:${userId}`;
  const res = db
    .prepare(
      `UPDATE stepcook_recipes
       SET owner_id = ?, updated_at = ?
       WHERE owner_id = ?`
    )
    .run(targetOwnerId, new Date().toISOString(), anonOwnerId);
  return Number(res.changes) || 0;
}

export function registerStepCookUser(params: {
  email: string;
  password: string;
  displayName?: string;
  anonOwnerId?: string;
}): {
  userId: string;
  email: string;
  displayName: string;
  sessionToken: string;
  mergedCount: number;
} {
  const email = params.email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("올바른 이메일 주소를 입력해 주세요.");
  }
  if (!params.password || params.password.length < 6) {
    throw new Error("비밀번호는 6자 이상으로 입력해 주세요.");
  }

  const db = getDb();
  const existing = db
    .prepare(`SELECT id FROM stepcook_users WHERE email = ?`)
    .get(email);
  if (existing) {
    throw new Error("이미 가입된 이메일입니다. 로그인 탭을 이용해 주세요.");
  }

  const userId = `usr_${crypto.randomBytes(8).toString("hex")}`;
  const displayName =
    (params.displayName || "").trim().slice(0, 30) || email.split("@")[0];
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO stepcook_users (id, email, display_name, password_hash, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(userId, email, displayName, hashPassword(params.password), now);

  const mergedCount = mergeAnonymousRecipesIntoUser(params.anonOwnerId, userId);
  const sessionToken = createStepCookSession(userId);

  return { userId, email, displayName, sessionToken, mergedCount };
}

export function loginStepCookUser(params: {
  email: string;
  password: string;
  anonOwnerId?: string;
}): {
  userId: string;
  email: string;
  displayName: string;
  sessionToken: string;
  mergedCount: number;
} {
  const email = params.email.trim().toLowerCase();
  const db = getDb();
  const user = db
    .prepare(
      `SELECT id, email, display_name, password_hash FROM stepcook_users WHERE email = ?`
    )
    .get(email) as
    | {
        id: string;
        email: string;
        display_name: string;
        password_hash: string;
      }
    | undefined;

  if (!user || !verifyPasswordHash(params.password, user.password_hash)) {
    throw new Error("이메일 또는 비밀번호가 올바르지 않습니다.");
  }

  const mergedCount = mergeAnonymousRecipesIntoUser(params.anonOwnerId, user.id);
  const sessionToken = createStepCookSession(user.id);

  return {
    userId: user.id,
    email: user.email,
    displayName: user.display_name,
    sessionToken,
    mergedCount,
  };
}

function createStepCookSession(userId: string): string {
  const db = getDb();
  const token = crypto.randomBytes(24).toString("base64url");
  const now = new Date();
  const expires = new Date(now.getTime() + AUTH_MAX_AGE_SECONDS * 1000);
  db.prepare(
    `INSERT INTO stepcook_sessions (token_hash, user_id, expires_at, created_at)
     VALUES (?, ?, ?, ?)`
  ).run(hashToken(token), userId, expires.toISOString(), now.toISOString());
  return token;
}

export function revokeStepCookSession(rawToken: string | undefined): void {
  if (!rawToken) return;
  const db = getDb();
  db.prepare(`DELETE FROM stepcook_sessions WHERE token_hash = ?`).run(
    hashToken(rawToken)
  );
}

export function getAccountStateForActor(
  actor: StepCookResolvedActor
): StepCookAccountState {
  const db = getDb();
  const countRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM stepcook_recipes WHERE owner_id = ?`)
    .get(actor.ownerId) as { cnt: number };

  return {
    mode: actor.mode,
    ...(actor.email ? { email: actor.email } : {}),
    ...(actor.displayName ? { displayName: actor.displayName } : {}),
    recipeCount: Number(countRow?.cnt ?? 0),
  };
}
