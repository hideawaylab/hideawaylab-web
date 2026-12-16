import crypto from "node:crypto";
import { GoogleGenAI } from "@google/genai";
import {
  STEPCOOK_CATEGORIES,
  type StepCookCategory,
  type StepCookRecipeInput,
} from "./stepcook-types";

const importBuckets = new Map<string, number[]>();

export function checkStepCookImportRateLimit(
  ipRaw: string,
  limitPerHour = 30
): { allowed: boolean; remaining: number } {
  const hash = crypto
    .createHash("sha256")
    .update(ipRaw || "unknown")
    .digest("hex")
    .slice(0, 16);
  const now = Date.now();
  const windowMs = 60 * 60 * 1000;
  const recent = (importBuckets.get(hash) ?? []).filter(
    (ts) => now - ts < windowMs
  );
  if (recent.length >= limitPerHour) {
    importBuckets.set(hash, recent);
    return { allowed: false, remaining: 0 };
  }
  recent.push(now);
  importBuckets.set(hash, recent);
  return { allowed: true, remaining: Math.max(0, limitPerHour - recent.length) };
}

function isSafeExternalUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function extractYouTubeVideoId(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  if (host === "youtu.be") {
    const id = url.pathname.replace(/^\/+/, "").split("/")[0];
    return id && /^[\w-]{11}$/.test(id) ? id : null;
  }
  if (host.includes("youtube.com")) {
    const v = url.searchParams.get("v");
    if (v && /^[\w-]{11}$/.test(v)) return v;
    const m = url.pathname.match(/\/(?:shorts|embed|live)\/([\w-]{11})/);
    if (m) return m[1];
  }
  return null;
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, "\n")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function extractJsonLdRecipes(html: string): string {
  const matches = html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  );
  const chunks: string[] = [];
  for (const m of matches) {
    const raw = m[1]?.trim();
    if (!raw) continue;
    if (/recipe/i.test(raw)) {
      chunks.push(raw.slice(0, 8000));
    }
  }
  return chunks.join("\n").slice(0, 10000);
}

function extractMetaImage(html: string): string | undefined {
  const m =
    html.match(
      /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i
    ) ||
    html.match(
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i
    );
  const url = m?.[1]?.trim();
  if (url && /^https?:\/\//i.test(url)) return url;
  return undefined;
}

function extractYouTubeDescriptionFromHtml(html: string): string {
  const m = html.match(/"shortDescription":"((?:\\.|[^"\\])*)"/);
  if (!m) return "";
  try {
    return JSON.parse(`"${m[1]}"`) as string;
  } catch {
    return m[1].replace(/\\n/g, "\n");
  }
}

interface RawRecipeJson {
  title?: string;
  subtitle?: string;
  category?: string;
  servings?: number;
  cookTimeMinutes?: number;
  difficulty?: string;
  ingredients?: Array<{ name?: string; amount?: string; note?: string }>;
  steps?: Array<{
    order?: number;
    title?: string;
    instruction?: string;
    timerSeconds?: number;
    tip?: string;
  }>;
  tips?: string[];
}

function parseJsonSafe<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(raw.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

const RECIPE_JSON_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    subtitle: { type: "string" },
    category: {
      type: "string",
      enum: [...STEPCOOK_CATEGORIES],
    },
    servings: { type: "number" },
    cookTimeMinutes: { type: "number" },
    difficulty: { type: "string", enum: ["쉬움", "보통", "어려움"] },
    ingredients: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string" },
          amount: { type: "string" },
          note: { type: "string" },
        },
        required: ["name", "amount"],
      },
    },
    steps: {
      type: "array",
      items: {
        type: "object",
        properties: {
          order: { type: "number" },
          title: { type: "string" },
          instruction: { type: "string" },
          timerSeconds: { type: "number" },
          tip: { type: "string" },
        },
        required: ["order", "title", "instruction"],
      },
    },
    tips: { type: "array", items: { type: "string" } },
  },
  required: [
    "title",
    "subtitle",
    "category",
    "servings",
    "cookTimeMinutes",
    "difficulty",
    "ingredients",
    "steps",
    "tips",
  ],
};

function sanitizeRecipeJson(
  parsed: RawRecipeJson | null,
  fallbackMeta: Partial<StepCookRecipeInput>
): StepCookRecipeInput {
  if (!parsed || !parsed.title) {
    throw new Error("AI가 레시피 구조를 정상적으로 추출하지 못했습니다. 다른 키워드나 링크로 시도해 주세요.");
  }

  const category: StepCookCategory = (
    STEPCOOK_CATEGORIES as readonly string[]
  ).includes(parsed.category ?? "")
    ? (parsed.category as StepCookCategory)
    : "한식";

  const ingredients = Array.isArray(parsed.ingredients)
    ? parsed.ingredients
        .filter((i) => i && typeof i.name === "string" && i.name.trim())
        .map((i) => ({
          name: i.name!.trim(),
          amount: (i.amount || "적당량").trim(),
          ...(i.note?.trim() ? { note: i.note.trim() } : {}),
        }))
    : [];

  const steps = Array.isArray(parsed.steps)
    ? parsed.steps
        .filter(
          (s) => s && typeof s.instruction === "string" && s.instruction.trim()
        )
        .map((s, idx) => ({
          order: idx + 1,
          title: (s.title || `단계 ${idx + 1}`).trim(),
          instruction: s.instruction!.trim(),
          ...(typeof s.timerSeconds === "number" && s.timerSeconds >= 10
            ? { timerSeconds: Math.min(14400, Math.round(s.timerSeconds)) }
            : {}),
          ...(s.tip?.trim() ? { tip: s.tip.trim() } : {}),
        }))
    : [];

  if (steps.length === 0) {
    throw new Error("조리 단계를 찾을 수 없습니다. 레시피 내용이 포함된 링크나 키워드를 입력해 주세요.");
  }

  return {
    title: parsed.title.trim(),
    subtitle: (parsed.subtitle || "").trim(),
    category,
    servings:
      typeof parsed.servings === "number" && parsed.servings > 0
        ? Math.min(12, Math.round(parsed.servings))
        : 2,
    cookTimeMinutes:
      typeof parsed.cookTimeMinutes === "number" && parsed.cookTimeMinutes > 0
        ? Math.min(480, Math.round(parsed.cookTimeMinutes))
        : 20,
    difficulty:
      parsed.difficulty === "어려움" || parsed.difficulty === "보통"
        ? parsed.difficulty
        : "쉬움",
    ingredients:
      ingredients.length > 0
        ? ingredients
        : [{ name: "주재료 (본문 확인)", amount: "적당량" }],
    steps,
    tips: Array.isArray(parsed.tips)
      ? parsed.tips
          .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
          .slice(0, 6)
      : [],
    ...fallbackMeta,
  };
}

async function runGeminiRecipeExtraction(params: {
  promptText: string;
  imageBase64?: string;
  imageMimeType?: string;
}): Promise<RawRecipeJson | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY가 서버에 설정되지 않았습니다.");
  }

  const ai = new GoogleGenAI({ apiKey });
  const candidates = [
    "gemini-4-hydrogen",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
  ];

  const systemInstruction = [
    "당신은 대한민국 최고의 요리 연구가이자 '스텝쿡(StepCook)' 레시피 구조화 AI입니다.",
    "사용자가 제공한 키워드, 웹/유튜브 레시피 본문, 또는 레시피 사진에서 따라 하기 쉬운 순차적 한국어 레시피 JSON을 생성하세요.",
    "규칙:",
    "1. 영어·일본어 등 외국어 레시피라도 반드시 자연스러운 한국어와 계량 단위(g, ml, 큰술, 작은술, 개 등)로 번역·정리하세요.",
    "2. 재료 amount는 인분 자동 환산이 가능하도록 가급적 숫자를 앞에 명확히 적으세요 (예: '200g', '1.5큰술', '1/2개').",
    "3. 조리 단계(steps)는 주방에서 한 단계씩 보고 따라 할 수 있게 4~9단계로 명확히 나누세요.",
    "4. 각 단계에 끓이기·볶기·굽기·재우기 등 시간이 언급되면 반드시 timerSeconds(초 단위 숫자, 예: 3분 -> 180)를 정확히 채우세요.",
    "5. 초보자도 실패하지 않도록 실용적인 tip을 덧붙이세요.",
  ].join("\n");

  const inputItems: Array<
    | { type: "text"; text: string }
    | { type: "image"; data: string; mime_type: string }
  > = [{ type: "text", text: params.promptText }];

  if (params.imageBase64) {
    inputItems.push({
      type: "image",
      data: params.imageBase64,
      mime_type: params.imageMimeType || "image/jpeg",
    });
  }

  let outputText = "";
  let lastErr: unknown;

  for (const model of candidates) {
    try {
      const interaction = await ai.interactions.create({
        model,
        store: false,
        system_instruction: systemInstruction,
        input: inputItems,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: RECIPE_JSON_SCHEMA,
        },
        generation_config: {
          max_output_tokens: 2600,
        },
      });
      outputText = interaction.output_text?.trim() ?? "";
      if (outputText) break;
    } catch (err) {
      lastErr = err;
    }
  }

  if (!outputText && lastErr) {
    throw lastErr;
  }

  return parseJsonSafe<RawRecipeJson>(outputText);
}

/**
 * Mode 1: Smart keyword recipe search & generation ("김치찌개", "계란 두부 간단 저녁" 등)
 */
export async function generateRecipeFromSearchQuery(
  query: string
): Promise<StepCookRecipeInput> {
  const cleanQuery = query.trim().slice(0, 120);
  if (!cleanQuery) {
    throw new Error("검색할 요리명이나 재료를 입력해 주세요.");
  }

  const parsed = await runGeminiRecipeExtraction({
    promptText: `사용자가 찾고 있는 요리/재료 키워드: "${cleanQuery}"\n집에서 가장 맛있고 실패 없이 만들 수 있는 대표 황금레시피를 순차적 단계와 타이머 포함 JSON으로 작성해 주세요.`,
  });

  return sanitizeRecipeJson(parsed, {
    sourceType: "search",
    sourceName: `스텝쿡 AI 검색 ("${cleanQuery}")`,
  });
}

/**
 * Mode 2: Real server-side URL / YouTube scraper + Gemini AI recipe structuring
 */
export async function extractRecipeFromUrl(
  rawUrl: string
): Promise<StepCookRecipeInput> {
  const parsedUrl = isSafeExternalUrl(rawUrl);
  if (!parsedUrl) {
    throw new Error("올바른 http:// 또는 https:// 웹/유튜브 주소를 입력해 주세요.");
  }

  const ytId = extractYouTubeVideoId(parsedUrl);
  let contextChunks: string[] = [];
  let thumbnailUrl: string | undefined;
  let sourceName = parsedUrl.hostname.replace(/^www\./, "");

  if (ytId) {
    thumbnailUrl = `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`;
    sourceName = "YouTube";

    // Fetch oEmbed title/author + watch page description
    try {
      const oembedRes = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${ytId}`)}&format=json`,
        { signal: AbortSignal.timeout(8000) }
      );
      if (oembedRes.ok) {
        const meta = (await oembedRes.json()) as {
          title?: string;
          author_name?: string;
        };
        if (meta.title) contextChunks.push(`유튜브 영상 제목: ${meta.title}`);
        if (meta.author_name) {
          sourceName = `YouTube · ${meta.author_name}`;
          contextChunks.push(`채널명: ${meta.author_name}`);
        }
      }
    } catch {
      // Continue with watch page HTML
    }

    try {
      const watchRes = await fetch(`https://www.youtube.com/watch?v=${ytId}`, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          "Accept-Language": "ko-KR,ko;q=0.9,en;q=0.8",
        },
        signal: AbortSignal.timeout(10000),
      });
      if (watchRes.ok) {
        const html = await watchRes.text();
        const desc = extractYouTubeDescriptionFromHtml(html);
        if (desc) {
          contextChunks.push(`영상 설명란 전문:\n${desc.slice(0, 9000)}`);
        }
      }
    } catch {
      // Fall back to oEmbed title if watch fetch blocked
    }

    if (contextChunks.length === 0) {
      throw new Error(
        "유튜브 영상 정보를 가져오지 못했습니다. 비공개 영상이 아닌지 확인하거나 레시피 캡처 사진을 올려주세요."
      );
    }
  } else {
    // General recipe website / blog fetch
    let html = "";
    try {
      const res = await fetch(parsedUrl.toString(), {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
          "Accept-Language": "ko-KR,ko;q=0.9,en;q=0.8",
        },
        redirect: "follow",
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) {
        throw new Error(`웹페이지 응답 오류 (HTTP ${res.status})`);
      }
      html = (await res.text()).slice(0, 400_000);
    } catch (err) {
      throw new Error(
        `웹페이지를 불러오지 못했습니다 (${err instanceof Error ? err.message : "접근 제한"}). 해당 페이지를 캡처해 '사진으로 레시피 추출'을 이용해 보세요.`
      );
    }

    thumbnailUrl = extractMetaImage(html);
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    if (titleMatch?.[1]) {
      contextChunks.push(`페이지 제목: ${stripHtmlToText(titleMatch[1])}`);
    }

    const jsonLd = extractJsonLdRecipes(html);
    if (jsonLd) {
      contextChunks.push(`구조화 레시피 데이터(JSON-LD):\n${jsonLd}`);
    }

    const bodyText = stripHtmlToText(html).slice(0, 10000);
    if (bodyText) {
      contextChunks.push(`본문 텍스트:\n${bodyText}`);
    }
  }

  const parsed = await runGeminiRecipeExtraction({
    promptText: [
      `원본 출처 URL: ${parsedUrl.toString()}`,
      "아래 수집된 웹/유튜브 정보에서 실제 재료, 계량, 조리 순서, 단계별 타이머를 정확히 추출해 스텝쿡 JSON으로 정리하세요.",
      "설명란에 재료만 있고 순서가 간략하면, 해당 요리의 표준 조리 순서를 자연스럽게 보완해 따라 하기 쉽게 만들어 주세요.",
      "",
      contextChunks.join("\n\n").slice(0, 14000),
    ].join("\n"),
  });

  return sanitizeRecipeJson(parsed, {
    sourceType: ytId ? "youtube" : "url",
    sourceUrl: parsedUrl.toString(),
    sourceName,
    thumbnailUrl,
  });
}

/**
 * Mode 3: Multimodal Recipe Screenshot / Cookbook Photo OCR & Structuring
 */
export async function extractRecipeFromPhoto(params: {
  imageBase64: string;
  mimeType: string;
}): Promise<StepCookRecipeInput> {
  const parsed = await runGeminiRecipeExtraction({
    promptText:
      "첨부된 이미지(레시피 캡처·요리책·메모 사진) 속 글자를 정확히 읽고 재료, 계량, 순차 조리 단계, 단계별 타이머가 포함된 스텝쿡 JSON으로 정리해 주세요.",
    imageBase64: params.imageBase64,
    imageMimeType: params.mimeType,
  });

  return sanitizeRecipeJson(parsed, {
    sourceType: "image",
    sourceName: "사진 · 캡처 스캔",
  });
}
