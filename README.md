# MDWord

**Write like Word. Save as text — because that is what AI can actually read.**

MDWord is a word processor for **AI-era documents**. The page looks like Word: A4, margins, header, page numbers. The file is plain Markdown. Models, agents, and search index **text**. They do not read `.docx` well — zipped XML, styles, and binary blobs. A `.md` they can open, quote, edit, and cite.

That is why the project exists. Not to invent another markup. To give people a real page whose source is already the format AI prefers.

It is not Word, Obsidian, Notion, or LaTeX. The source of truth is [MyST Markdown](https://mystmd.org/spec) plus a small layout block called **`mdoc`**.

```
You  →  page on screen  →  report.md  →  an LLM, Git, VS Code, twenty years from now
```

No proprietary binary. No cloud required. If MDWord disappears, the file is still a document — and still readable by a model.

---

## Why

Intelligence reads text. It does not read Word files.

A `.docx` is a zip of Office XML. Humans see a page; a model sees markup, revision junk, and lost structure. Markdown is headings, lists, tables, and meaning — the same document, already tokenized for a machine.

MDWord keeps the **author** in a Word-like UI and the **file** in that text. You write procedures and reports on a page. An assistant can summarize, rewrite, or check the same `.md` without a converter that mangles it.

People who want a real page and people who keep a folder in Git (or in an agent workspace) share **one file**.

| You write | AI and Git see |
| --- | --- |
| Heading 1, a table, margins, a PDF | Clean MyST — not a dump of `word/document.xml` |
| You never have to look at markup | Layout lives in `mdoc` YAML; the body stays prose |

---

## Features

**Writing**
Headings 1–6, bold / italic / underline, lists (including tasks), links, block quotes, callouts, code blocks, page breaks. Ribbon and contextual tabs for tables and images.

**The page**
Paper size and orientation, rulers, margins, type scale, running header and footer (`{{title}}`, `{{page}}` / `{{pages}}`), live table of contents, heading numbering. Layout is stored **in the file**, not in app settings.

**Tables and figures**
GFM pipe tables with column resize and caption. When you need widths or a label, MDWord writes a MyST `{table}` (and keeps `{list-table}` / `{csv-table}`). Images can live on disk or be embedded in the same `.md`. Mermaid diagrams and KaTeX equation blocks render in the page.

**Workspace**
Open a folder. Tabs, `[[wikilinks]]`, search, backlinks. Multiple documents without leaving the editor. Desktop reopens recent documents from the File tab.

**Views**
Document · Source. Same AST. Unknown MyST directives show as a Raw card and are never stripped on save.

**Export**
Print, PDF, and HTML use the same page model as the canvas.

**Safety**
Saving never silently overwrites an edit made outside MDWord: if the file changed on disk, it asks first — overwrite, reload from disk, or cancel. Unsaved work is drafted locally and offered for recovery after a crash.

**Updates**
Desktop builds update themselves from GitHub Releases: MDWord checks after launch, downloads in the background, and offers to restart. A Linux install that comes from a pacman repository updates with the package manager instead. A GitHub `.pacman` installed with `pacman -U` still checks GitHub Releases. Nothing is uploaded; the web build updates when the site is deployed.

**Offline**
Desktop (Windows / macOS / Linux), local-first web, mobile shells. Files stay on the device unless you export or save them yourself.

**Assistant (optional)**
A side panel that finds, reads, and edits your Markdown files in plain language. You bring your own OpenRouter account (sign in or paste a key). Every edit appears as a card with the exact change; nothing is written until you press Apply, and one Apply is one undo step. Nothing is sent anywhere until you connect a key. Desktop and web; see [docs/ai-assistant.md](docs/ai-assistant.md).

---

## Markdown dialects

MDWord does not invent a dialect. It stacks existing ones:

```
CommonMark     body everyone can read
    └── GFM    tables, task lists, strikethrough
         └── MyST    figures, callouts, rich tables, math, mermaid, page-break
              └── mdoc    page size, margins, typography, header/footer  (YAML only)
```

- **`.md` / `.markdown`** — the document. This is the file you share.
- **`mdoc:` in frontmatter** — layout of *this* document. Not a new markup. A processor that ignores it still reads the Markdown.
- **`.mdoc/` in a workspace** — optional templates and workspace config. Not the article itself.

```markdown
---
title: Audit report
mdoc:
  version: 1
  page: { size: A4, orientation: portrait }
  margins: { top: 20mm, right: 20mm, bottom: 20mm, left: 25mm }
  fontScale: medium
  header: { left: "{{title}}", right: "{{page}} / {{pages}}" }
---

# Findings

:::{note}
This file is still Markdown if you open it in GitHub.
:::
```

Details: [file format](docs/file-format.md) · [mdoc schema](docs/mdoc-schema.md)

---

## Keyboard shortcuts

F1 or Ctrl+? opens this list in the app. On a Mac, use Cmd instead of Ctrl.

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

---

## Run it


```sh
pnpm install
pnpm dev           # web  →  http://localhost:3000
pnpm dev:desktop   # Electron
```

A packaged Linux install also answers the launcher:

```sh
mdword --help
mdword --version
```

```sh
pnpm test
pnpm build:web
pnpm dist          # desktop installers
```

Node 26+, pnpm. License [MIT](LICENSE). Third-party code copied into the tree is listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Contributing: [CONTRIBUTING.md](CONTRIBUTING.md). Security reports: [SECURITY.md](SECURITY.md).

---

## Repo

| | |
| --- | --- |
| `apps/web` | Next.js — web, Electron renderer, Capacitor |
| `apps/desktop` | Electron main process and installers |
| `apps/mobile` | Android / iOS shells |
| `packages/*` | parser, serializer, editor, layout, indexer |
| `docs/` | product, ADRs, format |
| `AGENTS.md` | instructions for coding agents |

If a feature cannot live in a structured text file, it does not belong in MDWord.
