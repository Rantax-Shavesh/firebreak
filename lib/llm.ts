export type LlmProvider = "gemini" | "groq" | "nvidia" | "openrouter" | "mock";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface ProviderConfig {
  provider: LlmProvider;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export function providerConfig(): ProviderConfig | null {
  if (process.env.GEMINI_API_KEY) {
    return {
      provider: "gemini",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      apiKey: process.env.GEMINI_API_KEY,
      model: process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite",
    };
  }
  if (process.env.GROQ_API_KEY) {
    return {
      provider: "groq",
      baseUrl: "https://api.groq.com/openai/v1",
      apiKey: process.env.GROQ_API_KEY,
      model: process.env.GROQ_MODEL ?? "openai/gpt-oss-120b",
    };
  }
  if (process.env.NVIDIA_API_KEY && process.env.NVIDIA_MODEL) {
    return {
      provider: "nvidia",
      baseUrl: "https://integrate.api.nvidia.com/v1",
      apiKey: process.env.NVIDIA_API_KEY,
      model: process.env.NVIDIA_MODEL,
    };
  }
  if (process.env.OPENROUTER_API_KEY) {
    return {
      provider: "openrouter",
      baseUrl: "https://openrouter.ai/api/v1",
      apiKey: process.env.OPENROUTER_API_KEY,
      model: process.env.OPENROUTER_MODEL ?? "z-ai/glm-5.3:free",
    };
  }
  return null;
}

export function llmAvailable(): boolean {
  return providerConfig() !== null;
}

function parseJson<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1)) as T;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Free tiers rate-limit aggressively (429) and occasionally 5xx. Retrying with
 * a short backoff keeps the judge available instead of degrading every action
 * tool to "approval" via the fail-closed path.
 */
async function fetchWithRetry(url: string, init: RequestInit, attempts = 3): Promise<Response | null> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const res = await fetch(url, init);
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt === attempts - 1) return res;
    } catch {
      if (attempt === attempts - 1) return null;
    }
    await sleep(600 * (attempt + 1));
  }
  return null;
}

async function callGemini(
  cfg: ProviderConfig,
  messages: ChatMessage[],
  timeoutMs: number,
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const system = messages
      .filter((message) => message.role === "system")
      .map((message) => message.content)
      .join("\n");
    const contents = messages
      .filter((message) => message.role !== "system")
      .map((message) => ({
        role: message.role === "assistant" ? "model" : "user",
        parts: [{ text: message.content }],
      }));

    const res = await fetchWithRetry(`${cfg.baseUrl}/models/${cfg.model}:generateContent`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": cfg.apiKey,
      },
      body: JSON.stringify({
        contents,
        ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
        generationConfig: { temperature: 0.1, responseMimeType: "application/json" },
      }),
      signal: controller.signal,
    });
    if (!res || !res.ok) return null;
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const parts = json.candidates?.[0]?.content?.parts ?? [];
    return parts.map((part) => part.text ?? "").join("");
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function callOpenAiCompatible(
  cfg: ProviderConfig,
  messages: ChatMessage[],
  timeoutMs: number,
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchWithRetry(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        messages,
        temperature: 0.1,
        response_format: { type: "json_object" },
      }),
      signal: controller.signal,
    });
    if (!res || !res.ok) return null;
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return json.choices?.[0]?.message?.content ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Ask the configured provider for a JSON answer. Never throws: falls back to
 * the supplied default so the demo can always run (fail-closed is handled by
 * the caller, not by silently pretending the model answered).
 */
export async function completeJson<T>(
  messages: ChatMessage[],
  fallback: T,
  timeoutMs = 20000,
): Promise<{ value: T; provider: LlmProvider }> {
  const cfg = providerConfig();
  if (!cfg) return { value: fallback, provider: "mock" };

  const text =
    cfg.provider === "gemini"
      ? await callGemini(cfg, messages, timeoutMs)
      : await callOpenAiCompatible(cfg, messages, timeoutMs);

  if (!text) return { value: fallback, provider: "mock" };
  const parsed = parseJson<T>(text);
  return parsed === null ? { value: fallback, provider: "mock" } : { value: parsed, provider: cfg.provider };
}
