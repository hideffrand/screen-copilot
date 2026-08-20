import { ChatMessage, Settings } from "./types";

/**
 * Streams assistant text chunks from a local LLM server.
 * Yields plain text deltas as they arrive.
 */
export async function* streamChatCompletion(
  settings: Settings,
  messages: ChatMessage[],
  signal?: AbortSignal
): AsyncGenerator<string, void, unknown> {
  const base = settings.baseUrl.replace(/\/+$/, "");

  if (settings.provider === "ollama") {
    yield* streamOllama(base, settings.model, messages, signal);
  } else {
    yield* streamOpenAICompatible(base, settings.model, messages, settings.apiKey, signal);
  }
}

async function* streamOllama(
  base: string,
  model: string,
  messages: ChatMessage[],
  signal?: AbortSignal
): AsyncGenerator<string, void, unknown> {
  const res = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, messages, stream: true }),
    signal,
  });

  if (!res.ok || !res.body) {
    throw new Error(`Ollama request failed: ${res.status} ${await safeText(res)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    // Ollama streams newline-delimited JSON objects.
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const obj = JSON.parse(trimmed);
      if (obj.message?.content) yield obj.message.content as string;
      if (obj.done) return;
    }
  }
}

async function* streamOpenAICompatible(
  base: string,
  model: string,
  messages: ChatMessage[],
  apiKey?: string,
  signal?: AbortSignal
): AsyncGenerator<string, void, unknown> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;

  const res = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({ model, messages, stream: true }),
    signal,
  });

  if (!res.ok || !res.body) {
    throw new Error(`LLM request failed: ${res.status} ${await safeText(res)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    // SSE frames: lines starting with "data: ", terminated by "data: [DONE]"
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (payload === "[DONE]") return;
      const obj = JSON.parse(payload);
      const delta = obj.choices?.[0]?.delta?.content;
      if (delta) yield delta as string;
    }
  }
}

async function safeText(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return "";
  }
}
