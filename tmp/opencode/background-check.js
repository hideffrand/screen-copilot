// src/lib/types.ts
var DEFAULT_SETTINGS = {
  provider: "ollama",
  baseUrl: "http://localhost:11434",
  model: "llama3.1:8b",
  apiKey: "",
  systemPrompt: "You are a concise assistant embedded in the user's browser. You are given the visible text of the page the user is currently looking at. Answer using that context when relevant. If the context doesn't contain the answer, say so instead of guessing.",
  maxContextChars: 12e3
};
var PORT_NAME = "copilot-chat";

// src/lib/settings.ts
var KEY = "copilot_settings";
async function getSettings() {
  const stored = await chrome.storage.local.get(KEY);
  return { ...DEFAULT_SETTINGS, ...stored[KEY] };
}

// src/lib/llm.ts
async function* streamChatCompletion(settings, messages, signal) {
  const base = settings.baseUrl.replace(/\/+$/, "");
  if (settings.provider === "ollama") {
    yield* streamOllama(base, settings.model, messages, signal);
  } else {
    yield* streamOpenAICompatible(base, settings.model, messages, settings.apiKey, signal);
  }
}
async function* streamOllama(base, model, messages, signal) {
  const res = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, messages, stream: true }),
    signal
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
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const obj = JSON.parse(trimmed);
      if (obj.message?.content) yield obj.message.content;
      if (obj.done) return;
    }
  }
}
async function* streamOpenAICompatible(base, model, messages, apiKey, signal) {
  const headers = { "Content-Type": "application/json" };
  if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({ model, messages, stream: true }),
    signal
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
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (payload === "[DONE]") return;
      const obj = JSON.parse(payload);
      const delta = obj.choices?.[0]?.delta?.content;
      if (delta) yield delta;
    }
  }
}
async function safeText(res) {
  try {
    return await res.text();
  } catch {
    return "";
  }
}

// src/lib/extract.ts
function extractPageContent(maxChars) {
  function pickContentEl() {
    const candidates = ["main", "[role='main']", "#root main", "#app main"];
    for (const sel of candidates) {
      const el2 = document.querySelector(sel);
      if (el2 && (el2.textContent ?? "").trim().length > 50) return el2;
    }
    return null;
  }
  const el = pickContentEl();
  const raw = (el ? el.innerText : document.body.innerText) || "";
  const cleaned = raw.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  return {
    url: location.href,
    title: document.title,
    text: cleaned.slice(0, maxChars)
  };
}

// src/background/index.ts
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {
  });
});
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PORT_NAME) return;
  const controller = new AbortController();
  port.onDisconnect.addListener(() => controller.abort());
  port.onMessage.addListener(async (msg) => {
    if (msg.type !== "ask") return;
    try {
      const settings = await getSettings();
      let context = null;
      try {
        context = await getActiveTabContext(settings.maxContextChars);
      } catch (err) {
        post(port, { type: "context", context: null });
        post(port, { type: "error", message: err instanceof Error ? err.message : String(err) });
        return;
      }
      post(port, { type: "context", context });
      const messages = [
        {
          role: "system",
          content: context ? `${settings.systemPrompt}

Current page: ${context.title} (${context.url})
---
${context.text}
---` : settings.systemPrompt
        },
        ...msg.history,
        { role: "user", content: msg.question }
      ];
      for await (const chunk of streamChatCompletion(settings, messages, controller.signal)) {
        post(port, { type: "chunk", content: chunk });
      }
      post(port, { type: "done" });
    } catch (err) {
      post(port, { type: "error", message: err instanceof Error ? err.message : String(err) });
    }
  });
});
async function getActiveTabContext(maxChars) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error("No active tab found.");
  if (!tab.url || !/^https?:\/\//.test(tab.url)) return null;
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractPageContent,
      args: [maxChars]
    });
    return result ?? null;
  } catch {
    throw new Error(
      "Couldn't read this page \u2014 it may be a restricted page (chrome://, PDF viewer, Web Store) or it blocks script injection. Try reloading the page and asking again."
    );
  }
}
function post(port, msg) {
  try {
    port.postMessage(msg);
  } catch {
  }
}
