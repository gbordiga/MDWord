<p align="center">
  <img src="apps/desktop/resources/icon.svg" alt="MDWord icon" width="72" height="72" />
</p>

<h1 align="center">MDWord</h1>

<p align="center">
  <strong>Write like Word. Collaborate with AI agents. Save as plain Markdown.</strong>
</p>

<p align="center">
  <a href="https://github.com/gbordiga/MDWord/releases/latest">Download Latest Release</a> ·
  <a href="#ai-assistant">AI Assistant</a> ·
  <a href="docs/file-format.md">File Format</a> ·
  <a href="docs/architecture.md">Architecture</a>
</p>

<p align="center">
  <img src="docs/images/editor.png" alt="MDWord document view in dark theme showing A4 page, Properties, financial table, page break, and the AI Assistant using the Codex ACP harness with expandable tool calls" width="100%" />
</p>

---

## Why

A `.docx` is a zip of Office XML. Humans see a page; Git and LLMs see binary noise.

MDWord gives you a real Word-like page (A4, margins, rulers, running headers, numbering, tables, math, diagrams) while keeping the source of truth as plain [MyST Markdown](https://mystmd.org/spec) plus a small `mdoc` YAML block for layout.

```text
You  ↔  AI agents  ↔  page on screen  →  report.md  →  Git, VS Code, LLMs, PDF
```

No proprietary binary. No required cloud account. If MDWord disappears, your file is still a readable document.

---

## AI Assistant

MDWord is built so AI agents can read and edit your documents safely — without converting to/from `.docx` or handing over blind write access.

- **Bring your own local agent (desktop, [ADR-012](docs/adr/ADR-012-acp-agent-provider.md)):** Connect existing CLI coding agents over ACP — **Antigravity**, **Claude Code**, **Codex**, **Cursor**, **Grok Build**, or **OpenCode**. Spawned agents run in a scrubbed environment and never see MDWord's OpenRouter key.
- **Or use OpenRouter (web & desktop):** Paste your own key or sign in with OAuth to use live tool-calling models with a configurable session spend cap and privacy/ZDR controls.
- **Diff cards, never silent overwrites:** Every proposed edit appears as a reviewable **diff card**. Nothing is modified until you click **Apply**, and every applied edit is a single undo step (`Ctrl+Z`).
- **Reads your live buffer:** Agents inspect unsaved changes in open tabs (not just stale files on disk), navigate your workspace, and preserve `mdoc` layout headers and unknown MyST directives.
- **Optional & offline by default:** With no agent or key configured, the assistant is inert and nothing leaves your machine.

Press **`Ctrl+J`** (`Cmd+J` on macOS) to open the assistant panel. Full design and security details: [docs/ai-assistant.md](docs/ai-assistant.md).

<p align="center">
  <img src="docs/images/ai-settings.png" alt="MDWord AI Assistant Agents panel showing local ACP harnesses (Antigravity, Codex, Grok Build, Claude Code, OpenCode) alongside OpenRouter" width="100%" />
</p>

---

## Install

Download the latest desktop installer and **`SHA256SUMS.txt`** from [GitHub Releases](https://github.com/gbordiga/MDWord/releases/latest).

### Windows

1. Download **`MDWord-Setup-<version>.exe`** from the latest release.
2. Run the installer and follow the setup wizard.
3. Because builds are currently unsigned, Windows SmartScreen may show a warning on first launch — click **More info → Run anyway**.

### Linux

Choose the package for your distribution:

- **Arch / Omarchy (`.pacman`)**
  ```sh
  sudo pacman -U ./MDWord-<version>.pacman
  ```
- **Debian / Ubuntu (`.deb`)**
  ```sh
  sudo apt install ./MDWord-<version>.deb
  ```
- **Fedora / openSUSE (`.rpm`)**
  ```sh
  sudo dnf install ./MDWord-<version>.rpm
  ```
- **Any distribution (`.AppImage`)**
  ```sh
  chmod +x MDWord-<version>.AppImage
  ./MDWord-<version>.AppImage
  ```

The `.pacman`, `.deb`, and `.rpm` packages install the `mdword` command, Markdown MIME associations, scalable icon, and licenses. `.pacman` also includes Omarchy icon/theme integration.

### Verify checksums

```sh
sha256sum -c SHA256SUMS.txt --ignore-missing
```

### Updates

Desktop builds check GitHub Releases automatically after launch, download updates in the background, and offer to restart (**File → Updates** to check manually). A Linux install managed by a pacman sync repository updates through `pacman` instead.

### CLI

A packaged Linux install supports:

```sh
mdword --help
mdword --version
```

---

## Features

- **Word-like page editing:** Headings 1–6, rich text formatting, lists & tasks, links, block quotes, callouts, code blocks, page breaks, rulers, margins, running headers/footers (`{{title}}`, `{{page}}` / `{{pages}}`), TOC, and heading numbering.
- **Tables, math & diagrams:** GFM pipe tables with column resize and captions, MyST `{table}` / `{list-table}` / `{csv-table}`, embedded or disk images, KaTeX equations, and Mermaid diagrams.
- **Document & Source views:** Switch freely over the same file. Unknown MyST directives appear as raw cards and are preserved on save.
- **Workspace:** Open a folder with tabs, `[[wikilinks]]`, search, backlinks, and recent files.
- **Print & export:** Print, PDF, and HTML use the same page model as the canvas.
- **Safe local-first editing:** Detects external disk edits before overwriting, drafts unsaved changes for crash recovery, and works fully offline.
- **Optional AI assistant:** Local ACP agents (**Antigravity**, **Claude Code**, **Codex**, **Cursor**, **Grok Build**, **OpenCode**) on desktop, or **OpenRouter** on web & desktop — see [AI Assistant](#ai-assistant).

---

## File format

MDWord stacks existing standards — it does not invent a markup dialect:

```text
CommonMark → GFM → MyST → mdoc (YAML frontmatter only)
```

```markdown
---
title: Q4 Architecture Review
mdoc:
  version: 1
  page: { size: A4, orientation: portrait }
  margins: { top: 20mm, right: 20mm, bottom: 20mm, left: 25mm }
  fontScale: medium
  header: { left: "{{title}}", right: "{{page}} / {{pages}}" }
---

# Executive Summary

:::{note}
This file is still readable Markdown on GitHub, VS Code, or any LLM.
:::
```

Details: [docs/file-format.md](docs/file-format.md) · [docs/mdoc-schema.md](docs/mdoc-schema.md)

---

## Keyboard shortcuts

Press F1 or Ctrl+? in the app (use Cmd instead of Ctrl on macOS).

<details>
<summary>Show all shortcuts</summary>

| Action | Shortcut |
| --- | --- |
| New | Ctrl+N |
| Open | Ctrl+O |
| Open folder | Ctrl+Shift+O |
| Save | Ctrl+S |
| Save as | Ctrl+Shift+S |
| Print | Ctrl+P |
| Undo | Ctrl+Z |
| Redo | Ctrl+Shift+Z |
| Find | Ctrl+F |
| Insert link | Ctrl+K |
| Bold | Ctrl+B |
| Italic | Ctrl+I |
| Underline | Ctrl+U |
| Strikethrough | Ctrl+Shift+X |
| Inline code | Ctrl+E |
| Subscript | Ctrl+, |
| Superscript | Ctrl+. |
| Bullet list | Ctrl+Shift+8 |
| Numbered list | Ctrl+Shift+7 |
| Quote | Ctrl+Shift+B |
| Code block | Ctrl+Alt+C |
| Body | Ctrl+Alt+0 |
| Heading 1 | Ctrl+Alt+1 |
| Heading 2 | Ctrl+Alt+2 |
| Heading 3 | Ctrl+Alt+3 |
| Heading 4 | Ctrl+Alt+4 |
| Command palette | Ctrl+Shift+P |
| Assistant | Ctrl+J |
| Redo | Ctrl+Y |
| Replace | Ctrl+H |
| Heading 1 | Ctrl+1 |
| Heading 2 | Ctrl+2 |
| Larger interface | Ctrl++ |
| Smaller interface | Ctrl+- |
| Reset interface size | Ctrl+0 |
| Keyboard shortcuts | F1 |
| Keyboard shortcuts | Ctrl+? |

</details>

---

## Run from source

Requires **Node 26+** and **pnpm 10**.

```sh
pnpm install
pnpm dev           # web → http://localhost:3000
pnpm dev:desktop   # Electron desktop app
```

Common checks and builds:

```sh
pnpm test          # unit tests
pnpm typecheck     # TypeScript check
pnpm build:web     # static web build
pnpm dist          # local desktop installers
```

---

## Repo layout

| Path | Description |
| --- | --- |
| `apps/web` | Next.js app (web, Electron renderer, Capacitor) |
| `apps/desktop` | Electron main process and installers |
| `apps/mobile` | Android / iOS shells |
| `packages/*` | Parser, serializer, editor, layout, indexer |
| `docs/` | Architecture, format specs, ADRs, releasing |

## License & links

MIT ([LICENSE](LICENSE)) · [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) · [CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) · [AGENTS.md](AGENTS.md)
