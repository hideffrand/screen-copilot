import { useEffect, useState } from "react";
import { DEFAULT_SETTINGS, DEEPSEEK_DEFAULTS, LLMProvider, Settings } from "@/lib/types";
import { getSettings, saveSettings } from "@/lib/settings";

interface SettingsFormProps {
  /** Render tighter spacing for the side panel's narrow width. */
  compact?: boolean;
  /** Called after a successful save, e.g. to navigate back to chat. */
  onSaved?: () => void;
}

export function SettingsForm({ compact = false, onSaved }: SettingsFormProps) {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [status, setStatus] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    getSettings().then((s) => {
      setSettings(s);
      setLoaded(true);
    });
  }, []);

  async function handleSave() {
    setStatus(null);
    try {
      const origin = new URL(settings.baseUrl).origin + "/*";
      const granted = await chrome.permissions.request({ origins: [origin] });
      if (!granted) {
        setStatus("Permission denied — the extension can't reach that URL without it.");
        return;
      }
    } catch {
      setStatus("That doesn't look like a valid URL.");
      return;
    }

    await saveSettings(settings);
    setStatus("Saved.");
    onSaved?.();
  }

  function update<K extends keyof Settings>(key: K, value: Settings[K]) {
    setSettings((s) => ({ ...s, [key]: value }));
  }

  if (!loaded) return null;

  return (
    <div style={{ padding: compact ? 0 : undefined }}>
      {!compact && (
        <>
          <h1 style={{ fontSize: 18, fontWeight: 600, marginBottom: 4 }}>Copilot settings</h1>
          <p style={{ color: "var(--muted)", marginTop: 0, marginBottom: 24 }}>
            Point this at your model backend: a local server or a cloud API like DeepSeek.
          </p>
        </>
      )}

      <Field label="Provider">
        <select
          value={settings.provider}
          onChange={(e) => {
            const provider = e.target.value as LLMProvider;
            if (provider === "deepseek" && settings.baseUrl === DEFAULT_SETTINGS.baseUrl) {
              setSettings((s) => ({
                ...s,
                provider,
                baseUrl: DEEPSEEK_DEFAULTS.baseUrl,
                model: s.model === DEFAULT_SETTINGS.model ? DEEPSEEK_DEFAULTS.model : s.model,
              }));
            } else {
              update("provider", provider);
            }
          }}
          style={inputStyle}
        >
          <option value="ollama">Ollama (native /api/chat)</option>
          <option value="deepseek">DeepSeek (cloud API)</option>
          <option value="openai-compatible">OpenAI-compatible (llama.cpp server, LM Studio, vLLM)</option>
        </select>
      </Field>

      <Field
        label="Base URL"
        hint={
          settings.provider === "deepseek"
            ? "e.g. https://api.deepseek.com"
            : "e.g. http://localhost:11434 or http://localhost:8080"
        }
      >
        <input
          value={settings.baseUrl}
          onChange={(e) => update("baseUrl", e.target.value)}
          style={inputStyle}
        />
      </Field>

      <Field label="Model" hint="Model name/tag as your backend expects it (e.g. deepseek-chat)">
        <input value={settings.model} onChange={(e) => update("model", e.target.value)} style={inputStyle} />
      </Field>

      {settings.provider !== "ollama" && (
        <Field label="API key" hint="Bearer token. Only used for cloud/API-key backends; stored in chrome.storage.local">
          <input
            type="password"
            value={settings.apiKey}
            onChange={(e) => update("apiKey", e.target.value)}
            placeholder="sk-…"
            style={inputStyle}
            autoComplete="off"
          />
        </Field>
      )}

      <Field label="System prompt">
        <textarea
          value={settings.systemPrompt}
          onChange={(e) => update("systemPrompt", e.target.value)}
          rows={compact ? 4 : 5}
          style={{ ...inputStyle, resize: "vertical" }}
        />
      </Field>

      <Field label="Max context characters" hint="Page text is truncated to this length before sending">
        <input
          type="number"
          value={settings.maxContextChars}
          onChange={(e) => update("maxContextChars", Number(e.target.value))}
          style={inputStyle}
        />
      </Field>

      <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 8 }}>
        <button
          onClick={handleSave}
          style={{
            border: "none",
            borderRadius: "var(--radius)",
            background: "var(--accent)",
            color: "white",
            padding: "8px 16px",
          }}
        >
          Save
        </button>
        {status && (
          <span className="mono" style={{ fontSize: 12, color: "var(--muted)" }}>
            {status}
          </span>
        )}
      </div>

      <hr style={{ margin: "24px 0", border: "none", borderTop: "1px solid var(--border)" }} />

      <details>
        <summary style={{ cursor: "pointer", color: "var(--muted)", fontSize: 13 }}>
          CORS troubleshooting
        </summary>
        <p style={{ color: "var(--muted)", fontSize: 13 }}>
          If requests fail with a network/origin error, your local server may be rejecting the
          extension's origin. For Ollama, restart it with{" "}
          <code className="mono">OLLAMA_ORIGINS=*</code> set, or scope it to{" "}
          <code className="mono">chrome-extension://&lt;your-extension-id&gt;</code>. For
          llama.cpp's server, launch with <code className="mono">--host</code> bound to localhost
          and CORS enabled if your build requires it.
        </p>
      </details>
    </div>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label style={{ display: "block", marginBottom: 16 }}>
      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>{label}</div>
      {children}
      {hint && (
        <div className="mono" style={{ fontSize: 11, color: "var(--muted)", marginTop: 4 }}>
          {hint}
        </div>
      )}
    </label>
  );
}

const inputStyle: React.CSSProperties = {
  width: "100%",
  border: "1px solid var(--border)",
  borderRadius: "var(--radius)",
  padding: "8px",
};
