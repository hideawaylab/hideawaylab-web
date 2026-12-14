/**
 * Unified Multi-Provider AI Gateway for Hideaway Lab.
 * Supports Google Gemini (free & paid), OpenAI (ChatGPT), Anthropic (Claude),
 * and OpenRouter (free & multi-vendor models) using zero extra npm dependencies.
 * Never reads or leaks raw API keys into UI or logs.
 */

export type AiProviderId = "gemini" | "openai" | "anthropic" | "openrouter";

export type GeminiThinkingLevel = "low" | "medium" | "high" | "xhigh";

export interface ProviderStatusInfo {
  id: AiProviderId;
  label: string;
  shortLabel: string;
  configured: boolean;
  defaultModel: string;
  envKeyName: string;
  tierNote: string;
}

export interface ExternalProviderImage {
  mimeType: string;
  base64Data: string;
}

export interface ExternalProviderRequest {
  provider: Exclude<AiProviderId, "gemini">;
  systemInstruction: string;
  prompt: string;
  model?: string;
  images?: ExternalProviderImage[];
  maxOutputTokens?: number;
  jsonMode?: boolean;
  timeoutMs?: number;
}

export interface ExternalProviderResponse {
  provider: Exclude<AiProviderId, "gemini">;
  modelUsed: string;
  outputText: string;
}

const PAID_MODEL_IDS = new Set([
  "provider:openai",
  "provider:openai-mini",
  "provider:openai-astra",
  "provider:openai-sol",
  "provider:openai-terra",
  "provider:openai-luna",
  "provider:anthropic",
  "gemini-4-neon",
  "gemini-4-argon",
]);

/**
 * Returns true if the given model ID incurs paid API billing (CEO-only).
 * Guest sessions are strictly forbidden from ever invoking paid models.
 */
export function isPaidModelId(model: string | null | undefined): boolean {
  if (!model) return false;
  return PAID_MODEL_IDS.has(model.trim());
}

/**
 * Resolves a virtual model selector into its concrete external provider and model string.
 * Updated to the current OpenAI GPT-6 lineup:
 * - `provider:openai-astra` -> `gpt-6.3-astra` (flagship reasoning & coding)
 * - `provider:openai-sol` / `provider:openai` -> `gpt-6.2-sol` (balanced pro default)
 * - `provider:openai-terra` -> `gpt-6.1-terra` (visual reasoning & natural writing)
 * - `provider:openai-luna` / `provider:openai-mini` -> `gpt-6-luna` (fast economical)
 */
export function resolveExternalModelSpec(modelId: string): {
  provider: Exclude<AiProviderId, "gemini">;
  model?: string;
} | null {
  switch (modelId) {
    case "provider:openai-astra":
      return {
        provider: "openai",
        model: process.env.OPENAI_ASTRA_MODEL?.trim() || "gpt-6.3-astra",
      };
    case "provider:openai-sol":
    case "provider:openai":
      return {
        provider: "openai",
        model: process.env.OPENAI_MODEL?.trim() || "gpt-6.2-sol",
      };
    case "provider:openai-terra":
      return {
        provider: "openai",
        model: process.env.OPENAI_TERRA_MODEL?.trim() || "gpt-6.1-terra",
      };
    case "provider:openai-luna":
    case "provider:openai-mini":
      return {
        provider: "openai",
        model: process.env.OPENAI_MINI_MODEL?.trim() || "gpt-6-luna",
      };
    case "provider:anthropic":
      return {
        provider: "anthropic",
        model: getDefaultModelForProvider("anthropic"),
      };
    case "provider:openrouter":
      return {
        provider: "openrouter",
        model: getDefaultModelForProvider("openrouter"),
      };
    default:
      return null;
  }
}

export function isProviderConfigured(provider: AiProviderId): boolean {
  switch (provider) {
    case "gemini":
      return Boolean(process.env.GEMINI_API_KEY?.trim());
    case "openai":
      return Boolean(process.env.OPENAI_API_KEY?.trim());
    case "anthropic":
      return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
    case "openrouter":
      return Boolean(process.env.OPENROUTER_API_KEY?.trim());
  }
}

export function getDefaultModelForProvider(provider: AiProviderId): string {
  switch (provider) {
    case "gemini":
      return process.env.GEMINI_DEFAULT_MODEL?.trim() || "gemini-4-hydrogen";
    case "openai":
      return process.env.OPENAI_MODEL?.trim() || "gpt-6.2-sol";
    case "anthropic":
      return (
        process.env.ANTHROPIC_MODEL?.trim() || "claude-sonnet-4-20250514"
      );
    case "openrouter":
      return process.env.OPENROUTER_MODEL?.trim() || "openrouter/free";
  }
}

export function getProviderStatuses(): ProviderStatusInfo[] {
  return [
    {
      id: "gemini",
      label: "Google Gemini",
      shortLabel: "Gemini",
      configured: isProviderConfigured("gemini"),
      defaultModel: getDefaultModelForProvider("gemini"),
      envKeyName: "GEMINI_API_KEY",
      tierNote: "무료 Hydrogen(High) · Flash-Lite / 유료 Neon(High)",
    },
    {
      id: "openai",
      label: "OpenAI GPT-6",
      shortLabel: "GPT-6",
      configured: isProviderConfigured("openai"),
      defaultModel: getDefaultModelForProvider("openai"),
      envKeyName: "OPENAI_API_KEY",
      tierNote: "유료 API · GPT-6.3 Astra / 6.2 Sol / 6.1 Terra / 6 Luna",
    },
    {
      id: "anthropic",
      label: "Anthropic Claude",
      shortLabel: "Claude",
      configured: isProviderConfigured("anthropic"),
      defaultModel: getDefaultModelForProvider("anthropic"),
      envKeyName: "ANTHROPIC_API_KEY",
      tierNote: "유료 선불 API (최소 $5 충전) · 코딩/아키텍처 최상위",
    },
    {
      id: "openrouter",
      label: "OpenRouter (무료/통합)",
      shortLabel: "OpenRouter",
      configured: isProviderConfigured("openrouter"),
      defaultModel: getDefaultModelForProvider("openrouter"),
      envKeyName: "OPENROUTER_API_KEY",
      tierNote: "0원 무료(:free) 이종 모델 크로스체크 · 유료 전환 시 3사 통합",
    },
  ];
}

export function supportsGeminiThinkingLevel(model: string): boolean {
  return model.startsWith("gemini-4-");
}

/**
 * Calls OpenAI, Anthropic, or OpenRouter REST APIs directly with strict timeout handling.
 */
export async function callExternalProvider(
  req: ExternalProviderRequest
): Promise<ExternalProviderResponse> {
  const timeoutMs = req.timeoutMs ?? 60_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (req.provider === "openai") {
      const apiKey = process.env.OPENAI_API_KEY?.trim();
      if (!apiKey) {
        throw new Error("OPENAI_API_KEY가 서버에 설정되지 않았습니다.");
      }
      const primaryModel = req.model || getDefaultModelForProvider("openai");
      const fallbackOrder = [
        primaryModel,
        "gpt-6.2-sol",
        "gpt-6.1-terra",
        "gpt-6-luna",
      ].filter((m, idx, arr) => Boolean(m) && arr.indexOf(m) === idx);

      const hasJsonWord =
        /json/i.test(req.systemInstruction) || /json/i.test(req.prompt);
      const systemContent =
        req.jsonMode && !hasJsonWord
          ? `${req.systemInstruction}\n\n반드시 유효한 JSON 객체만 출력하세요.`
          : req.systemInstruction;

      const userContent =
        req.images && req.images.length > 0
          ? [
              { type: "text", text: req.prompt },
              ...req.images.map((img) => ({
                type: "image_url",
                image_url: {
                  url: `data:${img.mimeType};base64,${img.base64Data}`,
                },
              })),
            ]
          : req.prompt;

      const maxCompletionTokens = Math.min(32768, req.maxOutputTokens ?? 2048);

      let lastErrMsg = "";
      for (let i = 0; i < fallbackOrder.length; i += 1) {
        const candidate = fallbackOrder[i];
        const res = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model: candidate,
            messages: [
              { role: "system", content: systemContent },
              { role: "user", content: userContent },
            ],
            max_completion_tokens: maxCompletionTokens,
            ...(req.jsonMode
              ? { response_format: { type: "json_object" } }
              : {}),
          }),
          signal: controller.signal,
        });

        if (!res.ok) {
          const errText = await res.text().catch(() => "");
          lastErrMsg = `OpenAI API HTTP ${res.status} (${candidate}): ${errText.slice(0, 180)}`;
          const isModelUnavailable =
            res.status === 404 ||
            res.status === 403 ||
            /model_not_found|does not exist|not have access/i.test(errText);
          if (isModelUnavailable && i < fallbackOrder.length - 1) {
            continue;
          }
          throw new Error(lastErrMsg);
        }

        const data = (await res.json()) as {
          model?: string;
          choices?: Array<{ message?: { content?: string } }>;
        };
        const text = data.choices?.[0]?.message?.content?.trim() ?? "";
        return {
          provider: "openai",
          modelUsed: `OpenAI · ${data.model || candidate}`,
          outputText: text,
        };
      }

      throw new Error(lastErrMsg || "OpenAI API 호출에 실패했습니다.");
    }

    if (req.provider === "anthropic") {
      const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
      if (!apiKey) {
        throw new Error("ANTHROPIC_API_KEY가 서버에 설정되지 않았습니다.");
      }
      const model = req.model || getDefaultModelForProvider("anthropic");
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: req.maxOutputTokens ?? 4096,
          system: req.systemInstruction,
          messages: [{ role: "user", content: req.prompt }],
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw new Error(
          `Anthropic API HTTP ${res.status}: ${errText.slice(0, 180)}`
        );
      }

      const data = (await res.json()) as {
        model?: string;
        content?: Array<{ type?: string; text?: string }>;
      };
      const text =
        data.content
          ?.filter((b) => b.type === "text" && typeof b.text === "string")
          .map((b) => b.text)
          .join("\n")
          .trim() ?? "";
      return {
        provider: "anthropic",
        modelUsed: `Claude · ${data.model || model}`,
        outputText: text,
      };
    }

    // OpenRouter (OpenAI-compatible endpoint; supports `:free` models for 0-cost cross-vendor debate)
    const apiKey = process.env.OPENROUTER_API_KEY?.trim();
    if (!apiKey) {
      throw new Error("OPENROUTER_API_KEY가 서버에 설정되지 않았습니다.");
    }
    const model = req.model || getDefaultModelForProvider("openrouter");
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": "https://hideawaylab.kr",
        "X-Title": "Hideaway Lab AI Studio",
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: req.systemInstruction },
          { role: "user", content: req.prompt },
        ],
        max_tokens: req.maxOutputTokens ?? 2048,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(
        `OpenRouter API HTTP ${res.status}: ${errText.slice(0, 180)}`
      );
    }

    const data = (await res.json()) as {
      model?: string;
      choices?: Array<{ message?: { content?: string } }>;
    };
    const text = data.choices?.[0]?.message?.content?.trim() ?? "";
    return {
      provider: "openrouter",
      modelUsed: `OpenRouter · ${data.model || model}`,
      outputText: text,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Picks the best available provider for a specialist seat so that when multiple
 * vendors are configured, teams genuinely cross-check across Gemini / ChatGPT / Claude / OpenRouter,
 * while degrading gracefully to Gemini 4 Hydrogen (high) when running in 0-cost Gemini-only mode.
 */
export function resolveSeatProvider(
  preferenceOrder: AiProviderId[]
): AiProviderId {
  for (const id of preferenceOrder) {
    if (isProviderConfigured(id)) {
      return id;
    }
  }
  return "gemini";
}

/**
 * Generates natural-sounding Korean voiceover MP3 via OpenAI Speech API (`gpt-4o-mini-tts`).
 * CEO-only paid feature (~$0.015 per minute of audio).
 */
export async function synthesizeOpenAiSpeech(params: {
  text: string;
  voice: string;
  instructions?: string;
  timeoutMs?: number;
}): Promise<Buffer> {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY가 서버에 설정되지 않았습니다.");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 30_000);

  const cleanVoice = [
    "coral",
    "nova",
    "alloy",
    "echo",
    "shimmer",
    "onyx",
    "sage",
    "ash",
  ].includes(params.voice)
    ? params.voice
    : "coral";

  const ttsModel = process.env.OPENAI_TTS_MODEL?.trim() || "gpt-4o-mini-tts";
  const defaultInstructions =
    "자연스럽고 따뜻한 한국어 여행 브이로거 말투로, 기계음 느낌 없이 또박또박 리듬감 있게 말해 주세요.";

  try {
    const res = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: ttsModel,
        voice: cleanVoice,
        input: params.text,
        instructions: params.instructions || defaultInstructions,
        response_format: "mp3",
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      // Fallback to tts-1 if gpt-4o-mini-tts is unavailable on the account
      const fallbackRes = await fetch("https://api.openai.com/v1/audio/speech", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: "tts-1",
          voice: cleanVoice === "coral" || cleanVoice === "sage" || cleanVoice === "ash" ? "nova" : cleanVoice,
          input: params.text,
          response_format: "mp3",
        }),
        signal: controller.signal,
      });
      if (!fallbackRes.ok) {
        const errText = await fallbackRes.text().catch(() => "");
        throw new Error(
          `OpenAI TTS HTTP ${fallbackRes.status}: ${errText.slice(0, 160)}`
        );
      }
      return Buffer.from(await fallbackRes.arrayBuffer());
    }

    return Buffer.from(await res.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
}
