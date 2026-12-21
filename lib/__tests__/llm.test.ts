// Unit tests for the LLM adapter: native Gemini request shape, JSON extraction
// (plain and fenced), retry/backoff on 429, and fail-closed fallbacks.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mock } from "vitest";
import { completeJson } from "../llm";
import type { ChatMessage } from "../llm";

const ENV_KEYS = ["GEMINI_API_KEY", "GEMINI_MODEL", "GROQ_API_KEY", "OPENROUTER_API_KEY"] as const;

const messages: ChatMessage[] = [{ role: "user", content: "Reply with JSON." }];

function geminiResponse(text: string, status = 200): Response {
  return new Response(
    JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }),
    { status, headers: { "Content-Type": "application/json" } },
  );
}

let savedEnv: Record<string, string | undefined>;
let fetchMock: Mock<typeof fetch>;

beforeEach(() => {
  savedEnv = {};
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const key of ENV_KEYS) {
    const value = savedEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("completeJson", () => {
  it("parses a native Gemini generateContent reply and sends the documented request", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    const payload = { category: "benign", risk: 0.1 };
    fetchMock.mockResolvedValueOnce(geminiResponse(JSON.stringify(payload)));

    const result = await completeJson<typeof payload>(messages, { category: "fallback", risk: 1 });

    expect(result).toEqual({ value: payload, provider: "gemini" });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain(":generateContent");
    expect(String(url)).toContain("gemini-3.5-flash-lite");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("x-goog-api-key")).toBe("test-gemini-key");
  });

  it("falls back when the model text is not JSON", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    fetchMock.mockResolvedValueOnce(geminiResponse("I am not JSON, sorry."));
    const fallback = { ok: false };

    await expect(completeJson(messages, fallback)).resolves.toEqual({
      value: fallback,
      provider: "mock",
    });
  });

  it("retries once after a 429 and returns the second reply", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    fetchMock
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }))
      .mockResolvedValueOnce(geminiResponse(JSON.stringify({ verdict: "allow" })));

    const result = await completeJson<{ verdict: string }>(messages, { verdict: "fallback" });

    expect(result).toEqual({ value: { verdict: "allow" }, provider: "gemini" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("falls back after every attempt fails with a 500", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    fetchMock.mockResolvedValue(new Response("boom", { status: 500 }));

    const result = await completeJson<null>(messages, null);

    expect(result).toEqual({ value: null, provider: "mock" });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("returns the fallback immediately when no API key is configured", async () => {
    const fallback = { ok: false };

    await expect(completeJson(messages, fallback)).resolves.toEqual({
      value: fallback,
      provider: "mock",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("extracts JSON from a fenced code block via the brace fallback", async () => {
    process.env.GEMINI_API_KEY = "test-gemini-key";
    fetchMock.mockResolvedValueOnce(geminiResponse('```json\n{"category":"fraud","risk":0.9}\n```'));

    const result = await completeJson(messages, { category: "benign", risk: 0 });

    expect(result).toEqual({ value: { category: "fraud", risk: 0.9 }, provider: "gemini" });
  });
});
