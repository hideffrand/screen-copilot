import { getSettings } from "../lib/settings";
import { streamChatCompletion } from "../lib/llm";
import { extractPageContent } from "../lib/extract";
import { ChatMessage, PageContext, PORT_NAME, PortRequest, PortResponse } from "../lib/types";

// Clicking the toolbar icon opens the side panel instead of a popup.
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== PORT_NAME) return;

  const controller = new AbortController();
  port.onDisconnect.addListener(() => controller.abort());

  port.onMessage.addListener(async (msg: PortRequest) => {
    if (msg.type !== "ask") return;

    try {
      const settings = await getSettings();

      let context: PageContext | null = null;
      try {
        context = await getActiveTabContext(settings.maxContextChars);
      } catch (err) {
        post(port, { type: "context", context: null });
        post(port, { type: "error", message: err instanceof Error ? err.message : String(err) });
        return;
      }
      post(port, { type: "context", context });

      const messages: ChatMessage[] = [
        {
          role: "system",
          content: context
            ? `${settings.systemPrompt}\n\nCurrent page: ${context.title} (${context.url})\n---\n${context.text}\n---`
            : settings.systemPrompt,
        },
        ...msg.history,
        { role: "user", content: msg.question },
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

async function getActiveTabContext(maxChars: number) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) throw new Error("No active tab found.");

  // Skip chrome://, edge://, Web Store, extension pages etc. - scripting is
  // disallowed there. The chat still works, just without page context.
  if (!tab.url || !/^https?:\/\//.test(tab.url)) return null;

  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractPageContent,
      args: [maxChars],
    });
    return result ?? null;
  } catch {
    throw new Error(
      "Couldn't read this page — it may be a restricted page (chrome://, PDF viewer, " +
        "Web Store) or it blocks script injection. Try reloading the page and asking again."
    );
  }
}

function post(port: chrome.runtime.Port, msg: PortResponse) {
  try {
    port.postMessage(msg);
  } catch {
    // panel closed mid-stream, ignore
  }
}
