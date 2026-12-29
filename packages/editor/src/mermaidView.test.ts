import type { Editor } from "@tiptap/core";
import type { Node as ProseNode } from "@tiptap/pm/model";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MERMAID_TYPOGRAPHY_EVENT, createMermaidView } from "./mermaidView";

vi.mock("@mdword/renderer", () => ({
  renderMermaidSvg: vi.fn(async () => "<svg data-testid='mock-mermaid'></svg>")
}));

function makeElement(tagName: string) {
  const listeners = new Map<string, Set<EventListener>>();
  const classes = new Set<string>();
  return {
    tagName: tagName.toUpperCase(),
    className: "",
    textContent: "",
    innerHTML: "",
    hidden: false,
    type: "",
    value: "",
    spellcheck: false,
    dataset: {} as Record<string, string>,
    isConnected: false,
    classList: {
      add: (name: string) => classes.add(name),
      remove: (name: string) => classes.delete(name),
      toggle: (name: string, force?: boolean) => {
        if (force === undefined ? !classes.has(name) : force) classes.add(name);
        else classes.delete(name);
      }
    },
    setAttribute: vi.fn(),
    append: vi.fn(),
    addEventListener: vi.fn((event: string, listener: EventListener) => {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(listener);
    }),
    removeEventListener: vi.fn((event: string, listener: EventListener) => {
      listeners.get(event)?.delete(listener);
    })
  };
}

function fakeMermaidNode(source = "flowchart LR\n  A --> B"): ProseNode {
  return {
    type: { name: "mermaid" },
    attrs: { source, caption: "" }
  } as unknown as ProseNode;
}

describe("createMermaidView", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("does not throw when editor.view throws before mount", () => {
    vi.stubGlobal("document", { createElement: makeElement });
    let mounted = false;
    const dom = makeElement("div");

    const editor = {
      get view() {
        if (!mounted) {
          throw new Error("[tiptap error]: The editor view is not available. Cannot access view['dom'].");
        }
        return { dom };
      }
    } as unknown as Editor;

    const view = createMermaidView({
      node: fakeMermaidNode(),
      editor,
      getPos: () => 0
    });

    expect(view.dom.dataset.testid).toBe("doc-mermaid");
    expect(dom.addEventListener).not.toHaveBeenCalled();

    // Attaches the typography listener once the view becomes available.
    mounted = true;
    view.update(fakeMermaidNode("flowchart TB\n  X --> Y"));
    expect(dom.addEventListener).toHaveBeenCalledWith(MERMAID_TYPOGRAPHY_EVENT, expect.any(Function));

    view.destroy();
    expect(dom.removeEventListener).toHaveBeenCalledWith(MERMAID_TYPOGRAPHY_EVENT, expect.any(Function));
  });
});
