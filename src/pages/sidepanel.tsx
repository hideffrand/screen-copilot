import { useEffect, useRef, useState } from "react";
import { ChatMessage, PORT_NAME, PortResponse, PageContext } from "@/lib/types";
import { SettingsForm } from "@/components/SettingsForm";

interface DisplayMessage extends ChatMessage {
  id: string;
}

export default function SidePanel() {
  const [view, setView] = useState<"chat" | "settings">("chat");
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [context, setContext] = useState<PageContext | null>(null);
  const [error, setError] = useState<string | null>(null);

  const portRef = useRef<chrome.runtime.Port | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages]);

  function send() {
    const question = input.trim();
    if (!question || busy) return;

    setError(null);
    setInput("");
    setBusy(true);

    const userMsg: DisplayMessage = { id: crypto.randomUUID(), role: "user", content: question };
    const assistantId = crypto.randomUUID();
    const history = messages.map(({ role, content }) => ({ role, content }));

    setMessages((prev) => [...prev, userMsg, { id: assistantId, role: "assistant", content: "" }]);

    const port = chrome.runtime.connect({ name: PORT_NAME });
    portRef.current = port;

    port.onMessage.addListener((msg: PortResponse) => {
      if (msg.type === "context") {
        setContext(msg.context);
      } else if (msg.type === "chunk") {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + msg.content } : m))
        );
      } else if (msg.type === "done") {
        setBusy(false);
        port.disconnect();
      } else if (msg.type === "error") {
        setError(msg.message);
        setBusy(false);
        port.disconnect();
      }
    });

    port.postMessage({ type: "ask", question, history });
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100vh" }}>
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "10px 12px",
          borderBottom: "1px solid var(--border)",
        }}
      >
        <div>
          <div style={{ fontWeight: 600 }}>Screen Copilot</div>
          <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
            {context ? truncate(context.title, 40) : "reads the current page"}
          </div>
        </div>
        <button
          aria-label={view === "chat" ? "Settings" : "Back to chat"}
          onClick={() => setView(view === "chat" ? "settings" : "chat")}
          style={{
            border: "1px solid var(--border)",
            borderRadius: "var(--radius)",
            background: "transparent",
            padding: "4px 8px",
          }}
        >
          {view === "chat" ? "⚙" : "← Chat"}
        </button>
      </header>

      {view === "settings" ? (
        <div style={{ flex: 1, overflowY: "auto", padding: "12px" }}>
          <SettingsForm compact onSaved={() => setView("chat")} />
        </div>
      ) : (
        <>
          <div ref={scrollRef} style={{ flex: 1, overflowY: "auto", padding: "12px" }}>
            {messages.length === 0 && (
              <p style={{ color: "var(--muted)" }}>
                Ask about whatever's on screen — I'll read the page and answer using your
                configured model.
              </p>
            )}
            {messages.map((m) => (
              <Bubble key={m.id} message={m} />
            ))}
            {error && (
              <div
                className="mono"
                style={{
                  color: "var(--danger)",
                  fontSize: 12,
                  border: "1px solid var(--danger)",
                  borderRadius: "var(--radius)",
                  padding: "8px",
                  marginTop: 8,
                }}
              >
                {error}
              </div>
            )}
          </div>

          <div style={{ borderTop: "1px solid var(--border)", padding: 10, display: "flex", gap: 8 }}>
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask about this page…"
              rows={2}
              style={{
                flex: 1,
                resize: "none",
                border: "1px solid var(--border)",
                borderRadius: "var(--radius)",
                padding: "8px",
              }}
            />
            <button
              onClick={send}
              disabled={busy || !input.trim()}
              style={{
                border: "none",
                borderRadius: "var(--radius)",
                background: "var(--accent)",
                color: "white",
                padding: "0 14px",
                opacity: busy || !input.trim() ? 0.5 : 1,
              }}
            >
              {busy ? "…" : "Send"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function Bubble({ message }: { message: DisplayMessage }) {
  const isUser = message.role === "user";
  return (
    <div
      style={{
        display: "flex",
        justifyContent: isUser ? "flex-end" : "flex-start",
        marginBottom: 8,
      }}
    >
      <div
        style={{
          maxWidth: "85%",
          background: isUser ? "var(--accent)" : "#f4f4f5",
          color: isUser ? "white" : "var(--fg)",
          borderRadius: "var(--radius)",
          padding: "8px 10px",
          whiteSpace: "pre-wrap",
        }}
      >
        {message.content || (message.role === "assistant" ? "…" : "")}
      </div>
    </div>
  );
}

function truncate(s: string, n: number) {
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}
