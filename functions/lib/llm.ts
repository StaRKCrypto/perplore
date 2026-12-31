/**
 * Provider-agnostic LLM adapter.
 * Defaults to Sarvam 105B (sarvam-105b-conversations) when SARVAM_API_KEY is set,
 * and supports any OpenAI-compatible endpoint via LLM_BASE_URL + LLM_API_KEY + LLM_MODEL.
 */

export interface LlmConfig {
  sarvamApiKey?: string;
  llmApiKey?: string;
  baseUrl?: string;
  model?: string;
}

export interface LlmResult<T = any> {
  rawText: string;
  json: T | null;
  model: string;
  latencyMs: number;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}

function extractJson<T>(text: string): T | null {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed) as T;
  } catch {}
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) {
    try {
      return JSON.parse(fence[1].trim()) as T;
    } catch {}
  }
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  if (first >= 0 && last > first) {
    try {
      return JSON.parse(trimmed.slice(first, last + 1)) as T;
    } catch {}
  }
  return null;
}

export async function callLlmJson<T = any>(
  cfg: LlmConfig,
  systemPrompt: string,
  userPrompt: string,
  maxTokens = 900
): Promise<LlmResult<T>> {
  const useSarvam = Boolean(cfg.sarvamApiKey && (!cfg.baseUrl || cfg.baseUrl.includes("sarvam.ai")));
  const baseUrl = (cfg.baseUrl || (useSarvam ? "https://api.sarvam.ai/v1" : "https://api.x.ai/v1")).replace(/\/+$/, "");
  const model = cfg.model || (useSarvam ? "sarvam-105b-conversations" : "grok-3-mini");
  const apiKey = useSarvam ? cfg.sarvamApiKey : cfg.llmApiKey;

  if (!apiKey) {
    throw new Error("No LLM API key configured (set SARVAM_API_KEY or LLM_API_KEY)");
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (useSarvam) {
    headers["api-subscription-key"] = apiKey;
  } else {
    headers["Authorization"] = `Bearer ${apiKey}`;
  }

  const t0 = Date.now();
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      max_tokens: maxTokens,
      temperature: 0.15,
    }),
    signal: AbortSignal.timeout(30_000),
  });

  const raw = await res.text();
  if (!res.ok) {
    throw new Error(`LLM HTTP ${res.status}: ${raw.slice(0, 260)}`);
  }

  const data = JSON.parse(raw);
  const content = String(data?.choices?.[0]?.message?.content || "");
  const usage = {
    promptTokens: Number(data?.usage?.prompt_tokens || 0),
    completionTokens: Number(data?.usage?.completion_tokens || 0),
    totalTokens: Number(data?.usage?.total_tokens || 0),
  };

  return {
    rawText: content,
    json: extractJson<T>(content),
    model: data?.model || model,
    latencyMs: Date.now() - t0,
    usage,
  };
}
