/** Provider slug from an OpenRouter model id (`openai/gpt-6` → `openai`). */
export function providerSlug(id: string): string {
  const slash = id.indexOf("/");
  const raw = (slash === -1 ? id : id.slice(0, slash)).replace(/^~/, "").toLowerCase();
  return ALIASES[raw] ?? raw;
}

const ALIASES: Record<string, string> = {
  "meta-llama": "meta",
  mistralai: "mistral",
  "x-ai": "xai",
  moonshotai: "moonshot",
  "z-ai": "zhipu",
  thudm: "zhipu"
};

const MARKS: Record<string, { bg: string; fg: string; label: string; path: string }> = {
  openai: {
    bg: "#10a37f",
    fg: "#ffffff",
    label: "OpenAI",
    path: "M8 2.4c.7 0 1.3.3 1.7.8A2.4 2.4 0 0 1 12 5.6c0 .4-.1.8-.3 1.1A2.4 2.4 0 0 1 12.8 9a2.4 2.4 0 0 1-1.5 2.2 2.4 2.4 0 0 1-3.6 1.5A2.4 2.4 0 0 1 4 11.2 2.4 2.4 0 0 1 3.2 9c.2-.3.3-.7.3-1.1A2.4 2.4 0 0 1 4.7 3.2 2.4 2.4 0 0 1 8 2.4Zm0 1.5a1.4 1.4 0 0 0-1.3.9 3.2 3.2 0 0 0-.9 5.2 1.4 1.4 0 0 0 2.2.2 3.2 3.2 0 0 0 2.6-4.4A1.4 1.4 0 0 0 8 3.9Z"
  },
  anthropic: {
    bg: "#d4a27f",
    fg: "#1f1f1f",
    label: "Anthropic",
    path: "M4.2 12.2 7.1 3.8h1.8l2.9 8.4H10l-.6-1.8H6.6L6 12.2H4.2Zm2.8-3.2h1.9L8 5.8 7 9Z"
  },
  google: {
    bg: "#ffffff",
    fg: "#4285f4",
    label: "Google",
    path: "M8.1 7.4v1.7h2.8c-.1.8-.8 2.3-2.8 2.3A3.1 3.1 0 1 1 8 4.9c.9 0 1.6.3 2 .7l1.4-1.3A5 5 0 1 0 8 13a4.6 4.6 0 0 0 4.7-5.1c0-.3 0-.6-.1-.8H8.1Z"
  },
  deepseek: {
    bg: "#4d6bfe",
    fg: "#ffffff",
    label: "DeepSeek",
    path: "M3.2 8.2c1.6-2.8 4.2-4 6.6-3.4 1.4.3 2.4 1.3 3 2.6-.8-.4-1.7-.5-2.5-.2 1.3.7 2.1 1.8 2.3 3.2-1.5-1.3-3.3-1.7-5.1-1.1-1.5.5-2.7 1.6-3.4 3.1C3.4 11.2 3 9.7 3.2 8.2Z"
  },
  meta: {
    bg: "#0668e1",
    fg: "#ffffff",
    label: "Meta",
    path: "M3.4 10.6c0-2.6 1.2-5.2 2.8-5.2.9 0 1.5.8 2.3 2.4.8-1.6 1.4-2.4 2.3-2.4 1.6 0 2.8 2.6 2.8 5.2 0 1.2-.5 1.9-1.3 1.9-.9 0-1.5-1.1-2.3-2.8-.8 1.7-1.4 2.8-2.3 2.8-.8 0-1.3-.7-1.3-1.9Zm1.5-.2c.4 0 .9-.9 1.5-2.3-.6-1.3-1.1-2.1-1.5-2.1-.5 0-1.1 1.4-1.1 2.3s.5 2.1 1.1 2.1Zm6.2 0c.6 0 1.1-1.2 1.1-2.1s-.6-2.3-1.1-2.3c-.4 0-.9.8-1.5 2.1.6 1.4 1.1 2.3 1.5 2.3Z"
  },
  mistral: {
    bg: "#fa520f",
    fg: "#ffffff",
    label: "Mistral",
    path: "M3 4h2.2v2.2H3V4Zm3.4 0H8.6v2.2H6.4V4Zm3.4 0H12v2.2H9.8V4ZM3 6.9h2.2v2.2H3V6.9Zm6.8 0H12v2.2H9.8V6.9ZM3 9.8h2.2V12H3V9.8Zm3.4 0H8.6V12H6.4V9.8Zm3.4 0H12V12H9.8V9.8Z"
  },
  xai: {
    bg: "#111111",
    fg: "#ffffff",
    label: "xAI",
    path: "M4 4h2.1l1.9 3.1L10 4h2.1L9.1 8.2 12.2 12H10L8 8.8 6 12H3.9l3.1-3.8L4 4Z"
  },
  qwen: {
    bg: "#615ced",
    fg: "#ffffff",
    label: "Qwen",
    path: "M8 3.2A4.8 4.8 0 1 1 4.4 11l1.3-1.1A3.2 3.2 0 1 0 8 4.8V3.2Zm-.2 3.3h1.6v4.2H7.8V6.5Z"
  },
  microsoft: {
    bg: "#ffffff",
    fg: "#111111",
    label: "Microsoft",
    path: "M3.2 3.2h4.4v4.4H3.2V3.2Zm5.2 0h4.4v4.4H8.4V3.2ZM3.2 8.4h4.4v4.4H3.2V8.4Zm5.2 0h4.4v4.4H8.4V8.4Z"
  },
  amazon: {
    bg: "#232f3e",
    fg: "#ff9900",
    label: "Amazon",
    path: "M4.2 9.6c1.8 1.3 4.2 1.6 6.4.6l.5 1c-2.6 1.3-5.6.9-7.8-.8l.9-.8Zm6.6.9 1.3-.3-.2 1.5-1.1-1.2ZM5.1 4.2h1.7l.4 1.2h1.5l.4-1.2h1.7L8.6 9.4H7.2L6.9 8.4H5.4L5.1 9.4H3.7L5.1 4.2Zm1.1 3.1h1.1l-.5-1.7-.6 1.7Z"
  },
  cohere: {
    bg: "#39594d",
    fg: "#ffffff",
    label: "Cohere",
    path: "M8 3.4a4.6 4.6 0 1 1 0 9.2A4.6 4.6 0 0 1 8 3.4Zm0 1.6a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z"
  },
  perplexity: {
    bg: "#20808d",
    fg: "#ffffff",
    label: "Perplexity",
    path: "M7.3 3h1.4v3.1L11.2 4v1.7L8.7 7.2 11.2 8.7v1.7L8.7 8.9V13H7.3V8.9L4.8 10.4V8.7L7.3 7.2 4.8 5.7V4l2.5 2.1V3Z"
  },
  nvidia: {
    bg: "#76b900",
    fg: "#111111",
    label: "NVIDIA",
    path: "M3.2 8.1c1.8-2.4 4.2-3.4 6.8-2.8.8.2 1.5.6 2.1 1.1-.9-.2-1.8-.1-2.6.4 1.4.4 2.4 1.4 2.8 2.8-1.6-1.4-3.6-1.8-5.5-1.1-1.2.5-2.2 1.4-2.8 2.6-.6-1-.9-2-.8-3Z"
  },
  moonshot: {
    bg: "#111111",
    fg: "#ffffff",
    label: "Moonshot",
    path: "M9.6 3.4A4.8 4.8 0 1 0 12.4 10 3.8 3.8 0 0 1 9.6 3.4Z"
  },
  zhipu: {
    bg: "#1a56db",
    fg: "#ffffff",
    label: "Zhipu",
    path: "M4 4.2h8v1.6H6.6L12 11.8v1.5H4v-1.6h5.4L4 5.7V4.2Z"
  }
};

/** Small provider mark for a model row. Unknown providers get a letter tile. */
export function ProviderIcon({ id }: { id: string }) {
  const slug = providerSlug(id);
  const mark = MARKS[slug];
  const letter = (slug[0] ?? "?").toUpperCase();
  return (
    <span
      aria-hidden
      className="inline-flex h-4 w-4 shrink-0 items-center justify-center overflow-hidden rounded-[4px]"
      style={{ background: mark?.bg ?? "#ececec", color: mark?.fg ?? "#404040" }}
    >
      {mark ? (
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
          <path d={mark.path} fill="currentColor" />
        </svg>
      ) : (
        <span className="text-[9px] font-semibold leading-none">{letter}</span>
      )}
    </span>
  );
}
