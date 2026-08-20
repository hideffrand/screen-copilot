import { PageContext } from "./types";

/**
 * Runs INSIDE the target page via chrome.scripting.executeScript.
 * Must be fully self-contained: no references to outer-scope variables,
 * only what's passed through `args`.
 */
export function extractPageContent(maxChars: number): PageContext {
  function pickContentEl(): Element | null {
    // Prefer common "main content" containers over full body, which
    // usually drags in nav/sidebar chrome. This is a generic heuristic
    // that works across most web apps (SPAs included), not tied to any
    // specific site. Falls back to <body> if none match.
    const candidates = ["main", "[role='main']", "#root main", "#app main"];
    for (const sel of candidates) {
      const el = document.querySelector(sel);
      if (el && (el.textContent ?? "").trim().length > 50) return el;
    }
    return null;
  }

  const el = pickContentEl();
  const raw = (el ? (el as HTMLElement).innerText : document.body.innerText) || "";
  const cleaned = raw.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();

  return {
    url: location.href,
    title: document.title,
    text: cleaned.slice(0, maxChars),
  };
}
