export type LLMProvider = "ollama" | "deepseek" | "openai-compatible";

export const DEEPSEEK_DEFAULTS = {
  baseUrl: "https://api.deepseek.com",
  model: "deepseek-chat",
};

export interface Settings {
  provider: LLMProvider;
  baseUrl: string; // e.g. http://localhost:11434 (ollama) or https://api.deepseek.com (deepseek)
  model: string; // e.g. llama3.1:8b or deepseek-chat
  apiKey: string; // bearer token for cloud APIs (deepseek / openai-compatible)
  systemPrompt: string;
  maxContextChars: number;
}

export const DEFAULT_SETTINGS: Settings = {
  provider: "ollama",
  baseUrl: "http://localhost:11434",
  model: "llama3.1:8b",
  apiKey: "",
  systemPrompt:
    "You are a concise assistant embedded in the user's browser. " +
    "You are given the visible text of the page the user is currently looking at. " +
    "Answer using that context when relevant. If the context doesn't contain the " +
    "answer, say so instead of guessing.",
  maxContextChars: 12000,
};

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface PageContext {
  url: string;
  title: string;
  text: string;
}

// Messages sent over the long-lived port between sidepanel <-> background
export type PortRequest = {
  type: "ask";
  question: string;
  history: ChatMessage[]; // prior turns, no system message
};

export type PortResponse =
  | { type: "chunk"; content: string }
  | { type: "context"; context: PageContext | null }
  | { type: "done" }
  | { type: "error"; message: string };

export const PORT_NAME = "copilot-chat";
