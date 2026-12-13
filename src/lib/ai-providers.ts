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

export interface ExternalProviderRequest {
  provider: Exclude<AiProviderId, "gemini">;
  systemInstruction: string;
  prompt: string;
  model?: string;
  maxOutputTokens?: number;
  jsonMode?: boolean;
  timeoutMs?: number;
}

export interface ExternalProviderResponse {
  provider: Exclude<AiProviderId, "gemini">;
  modelUsed: string;
  outputText: string;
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
      return process.env.OPENAI_MODEL?.trim() || "gpt-4o";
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
      label: "OpenAI ChatGPT",
      shortLabel: "ChatGPT",
      configured: isProviderConfigured("openai"),
      defaultModel: getDefaultModelForProvider("openai"),
      envKeyName: "OPENAI_API_KEY",
      tierNote: "유료 선불 API (최소 $5 충전) · 전략/논리 교차 검증",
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
      const model = req.model || getDefaultModelForProvider("openai");
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: req.systemInstruction },
            { role: "user", content: req.prompt },
          ],
          max_tokens: req.maxOutputTokens ?? 2048,
          ...(req.jsonMode ? { response_format: { type: "json_object" } } : {}),
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw new Error(`OpenAI API HTTP ${res.status}: ${errText.slice(0, 180)}`);
      }

      const data = (await res.json()) as {
        model?: string;
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data.choices?.[0]?.message?.content?.trim() ?? "";
      return {
        provider: "openai",
        modelUsed: `ChatGPT · ${data.model || model}`,
        outputText: text,
      };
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
