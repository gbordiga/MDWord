import { beforeEach, describe, expect, it, vi } from "vitest";
import { openDocument } from "@mdword/document-model";

vi.mock("./host", () => ({
  getHost: () => ({
    app: {
      readRecovery: async () => null,
      writeRecovery: async () => undefined,
      clearRecovery: async () => undefined
    },
    files: {},
    shell: {},
    export: {}
  })
}));

const { useApp } = await import("./store");
const { createUntitledTab } = await import("./documentTabs");

const SOURCE = `---
title: Doc
language: en
---

Hello world
`;

function session(source = SOURCE) {
  const tab = { ...createUntitledTab(openDocument(source), source), path: "/ws/doc.md" };
  useApp.setState({
    tabs: [tab],
    activeTabId: tab.id,
    model: tab.model,
    path: tab.path,
    dirty: false,
    lastSavedContent: tab.lastSavedContent,
    documentUndo: tab.documentUndo,
    workspace: null,
    busy: null,
    errorMessage: null
  });
  return tab;
}

beforeEach(() => {
  useApp.getState().flushPendingEdits();
});

describe("removeFrontmatterKey", () => {
  it("keeps a pending body edit when language is cleared", () => {
    session();
    const edited = SOURCE.replace("Hello world", "Hello world, just typed");
    useApp.getState().applySource(edited);

    useApp.getState().removeFrontmatterKey("language");

    const source = useApp.getState().model.source;
    expect(source).toContain("Hello world, just typed");
    expect(source).not.toMatch(/^language:/m);
    expect(source).not.toMatch(/^lingua:/m);
    expect(useApp.getState().model.frontmatter.language).toBeUndefined();
  });

  it("does not restore a default language after the key is removed", () => {
    session();
    useApp.getState().removeFrontmatterKey("language");
    const source = useApp.getState().model.source;
    expect(source).not.toMatch(/^language:/m);
    expect(source).not.toMatch(/^lingua:/m);
    expect(useApp.getState().model.frontmatter.language).toBeUndefined();
  });

  it("clears lingua from the live document after a pending source edit", () => {
    const source = `---
title: Doc
lingua: it
---

Corpo originale
`;
    session(source);
    const edited = source.replace("Corpo originale", "Corpo appena scritto");
    useApp.getState().applySource(edited);

    useApp.getState().removeFrontmatterKey("lingua");

    const next = useApp.getState().model.source;
    expect(next).toContain("Corpo appena scritto");
    expect(next).not.toMatch(/^lingua:/m);
    expect(useApp.getState().model.frontmatter.lingua).toBeUndefined();
  });
});
