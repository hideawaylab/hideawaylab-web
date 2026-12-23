/**
 * StepCook ("스텝쿡 — 순차적 스마트 레시피") client-safe domain types,
 * serving auto-scaler, curated recipe site hub, and category metadata.
 * Zero Node imports — safe to import in Client Components.
 */

export type StepCookCategory =
  | "한식"
  | "양식"
  | "중식"
  | "일식"
  | "자취·간편"
  | "분식·야식"
  | "디저트·음료"
  | "기타";

export const STEPCOOK_CATEGORIES: readonly StepCookCategory[] = [
  "한식",
  "양식",
  "중식",
  "일식",
  "자취·간편",
  "분식·야식",
  "디저트·음료",
  "기타",
] as const;

export interface StepCookIngredient {
  name: string;
  amount: string;
  note?: string;
}

export interface StepCookStep {
  order: number;
  title: string;
  instruction: string;
  /** Optional timer duration in seconds (e.g., 180 = 3 min) */
  timerSeconds?: number;
  tip?: string;
  /** User's personal note for this step (persisted in SQLite DB) */
  userMemo?: string;
}

export interface StepCookRecipe {
  id: string;
  ownerId: string;
  title: string;
  subtitle: string;
  category: StepCookCategory;
  servings: number;
  cookTimeMinutes: number;
  difficulty: "쉬움" | "보통" | "어려움";
  sourceType: "manual" | "search" | "url" | "youtube" | "image" | "shared";
  sourceUrl?: string;
  sourceName?: string;
  thumbnailUrl?: string;
  ingredients: StepCookIngredient[];
  steps: StepCookStep[];
  tips: string[];
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface StepCookRecipeInput {
  title: string;
  subtitle?: string;
  category?: StepCookCategory;
  servings?: number;
  cookTimeMinutes?: number;
  difficulty?: "쉬움" | "보통" | "어려움";
  sourceType?: StepCookRecipe["sourceType"];
  sourceUrl?: string;
  sourceName?: string;
  thumbnailUrl?: string;
  ingredients: StepCookIngredient[];
  steps: StepCookStep[];
  tips?: string[];
  isFavorite?: boolean;
}

export interface StepCookAccountState {
  mode: "anonymous" | "account";
  email?: string;
  displayName?: string;
  recipeCount: number;
}

export interface RecipeSiteHubEntry {
  id: string;
  name: string;
  badge: string;
  description: string;
  url: string;
  searchUrlTemplate: string;
  accent: "emerald" | "rose" | "amber" | "sky" | "violet";
}

export const RECIPE_SITE_HUB: readonly RecipeSiteHubEntry[] = [
  {
    id: "10000recipe",
    name: "만개의레시피",
    badge: "국내 최대 DB",
    description:
      "한식·자취·집밥 레시피가 가장 풍부한 사이트. 원하는 요리 페이지 URL을 복사해 스텝쿡에 붙여넣으세요.",
    url: "https://www.10000recipe.com",
    searchUrlTemplate: "https://www.10000recipe.com/recipe/list.html?q={q}",
    accent: "emerald",
  },
  {
    id: "youtube-cook",
    name: "유튜브 요리 레시피",
    badge: "영상 자동 추출",
    description:
      "백종원·류수영·승우아빠 등 유튜브 영상 링크를 붙여넣으면 설명/자막에서 재료와 순서를 자동 정리합니다.",
    url: "https://www.youtube.com/results?search_query=%EA%B0%84%EB%8B%A8+%EB%A0%88%EC%8B%9C%ED%94%BC",
    searchUrlTemplate:
      "https://www.youtube.com/results?search_query={q}+%EB%A0%88%EC%8B%9C%ED%94%BC",
    accent: "rose",
  },
  {
    id: "naver-blog",
    name: "네이버 블로그 레시피",
    badge: "황금레시피 검색",
    description:
      "검증된 집밥 황금레시피 포스팅을 찾고 URL을 복사하거나 캡처 이미지를 올려 바로 단계별 카드로 바꾸세요.",
    url: "https://search.naver.com/search.naver?where=blog&query=%ED%99%A9%EA%B8%88%EB%A0%88%EC%8B%9C%ED%94%BC",
    searchUrlTemplate:
      "https://search.naver.com/search.naver?where=blog&query={q}+%EB%A0%88%EC%8B%9C%ED%94%BC",
    accent: "amber",
  },
  {
    id: "bbc-goodfood",
    name: "BBC Good Food",
    badge: "글로벌 양식·베이킹",
    description:
      "정통 파스타·스테이크·디저트 영문 레시피 링크를 넣으면 AI가 한국어 계량과 단계로 자동 번역해 저장합니다.",
    url: "https://www.bbcgoodfood.com/recipes",
    searchUrlTemplate: "https://www.bbcgoodfood.com/search?q={q}",
    accent: "sky",
  },
] as const;

/**
 * Formats seconds into MM:SS (or HH:MM:SS when >= 1 hour).
 */
export function formatTimerSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

/**
 * Scales numeric amounts inside Korean/English ingredient strings proportionally
 * when switching servings (e.g., "200g" at 2 servings -> "400g" at 4 servings,
 * "1/2개" at 2 servings -> "1개" at 4 servings, "1.5큰술" -> "3큰술").
 */
export function scaleIngredientAmount(
  amountText: string,
  baseServings: number,
  targetServings: number
): string {
  const trimmed = amountText.trim();
  if (!trimmed || baseServings <= 0 || targetServings <= 0) return trimmed;
  if (baseServings === targetServings) return trimmed;

  const ratio = targetServings / baseServings;

  const formatScaledNumber = (val: number): string => {
    if (!Number.isFinite(val) || val <= 0) return "";
    const rounded = Math.round(val * 10) / 10;
    if (Math.abs(rounded - Math.round(rounded)) < 0.05) {
      return String(Math.round(rounded));
    }
    return rounded.toFixed(1).replace(/\.0$/, "");
  };

  // Match fractions like "1/2" or decimals/integers like "1.5", "200"
  return trimmed.replace(/(\d+)\s*\/\s*(\d+)|\d+(?:\.\d+)?/g, (match, num, den) => {
    if (num && den) {
      const d = Number(den);
      if (d === 0) return match;
      const val = (Number(num) / d) * ratio;
      return formatScaledNumber(val) || match;
    }
    const parsed = Number(match);
    if (!Number.isFinite(parsed)) return match;
    return formatScaledNumber(parsed * ratio) || match;
  });
}

/**
 * Starter sample recipe seeded for first-time visitors so the Cook Mode & Timer
 * can be tried immediately with zero friction.
 */
export const STARTER_SAMPLE_RECIPE: StepCookRecipeInput = {
  title: "백종원 스타일 초간단 돼지고기 김치찌개",
  subtitle: "깊고 진한 국물, 15분 만에 완성하는 실패 없는 집밥 기본기",
  category: "한식",
  servings: 2,
  cookTimeMinutes: 18,
  difficulty: "쉬움",
  sourceType: "manual",
  sourceName: "스텝쿡 기본 샘플",
  ingredients: [
    { name: "신김치", amount: "300g", note: "먹기 좋게 자르기" },
    { name: "돼지고기 목살 또는 삼겹살", amount: "200g" },
    { name: "두부", amount: "1/2모" },
    { name: "대파", amount: "1/2대" },
    { name: "물 또는 쌀뜨물", amount: "500ml" },
    { name: "다진 마늘", amount: "1큰술" },
    { name: "고춧가루", amount: "1큰술" },
    { name: "국간장", amount: "1큰술" },
    { name: "새우젓 (또는 소금)", amount: "0.5큰술" },
  ],
  steps: [
    {
      order: 1,
      title: "돼지고기 기름 내며 볶기",
      instruction:
        "냄비를 중불로 달군 뒤 돼지고기를 넣고 겉면이 노릇해지고 기름이 충분히 나올 때까지 볶아주세요.",
      timerSeconds: 180,
      tip: "식용유를 따로 두르지 않고 돼지고기 자체 기름을 빼면 국물이 훨씬 구수합니다.",
    },
    {
      order: 2,
      title: "신김치 넣고 함께 볶기",
      instruction:
        "먹기 좋게 자른 신김치를 넣고 고기 기름이 김치에 코팅되도록 중불에서 3분간 달달 볶아주세요.",
      timerSeconds: 180,
      tip: "김치가 살짝 투명해질 때까지 볶아야 깊은 맛이 납니다.",
    },
    {
      order: 3,
      title: "물 붓고 양념 넣어 끓이기",
      instruction:
        "물 500ml, 다진 마늘 1큰술, 고춧가루 1큰술, 국간장 1큰술을 넣고 강불에서 팔팔 끓이다가 중약불로 줄여 8분간 푹 끓여주세요.",
      timerSeconds: 480,
    },
    {
      order: 4,
      title: "두부·대파 올리고 마무리 간 맞추기",
      instruction:
        "두부와 어슷 썬 대파를 올리고 새우젓으로 최종 간을 맞춘 뒤 2분만 더 끓여 완성합니다.",
      timerSeconds: 120,
      tip: "김치가 너무 시다면 설탕 0.5작은술을 넣으면 신맛이 부드럽게 잡힙니다.",
    },
  ],
  tips: [
    "상단 타이머와 각 단계 [타이머 시작] 버튼을 눌러 순차 조리 모드를 체험해 보세요.",
    "인분 버튼을 4인분으로 바꾸면 모든 재료 계량이 자동으로 2배 환산됩니다.",
  ],
  isFavorite: false,
};
