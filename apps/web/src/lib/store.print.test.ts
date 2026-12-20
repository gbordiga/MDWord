import { beforeEach, describe, expect, it, vi } from "vitest";
import { openDocument } from "@mdword/document-model";

type Deferred = { resolve: () => void; reject: (error: unknown) => void };

const host = vi.hoisted(() => ({
  prints: [] as Deferred[],
  pdfs: [] as Deferred[]
}));

vi.mock("./host", () => ({
  getHost: () => ({
    platform: "electron",
    app: {
      readRecovery: async () => null,
      writeRecovery: async () => undefined,
      clearRecovery: async () => undefined
    },
    files: {},
    shell: {},
    export: {
      print: () =>
        new Promise<void>((resolve, reject) => {
          host.prints.push({ resolve, reject });
        }),
      pdf: () =>
        new Promise<void>((resolve, reject) => {
          host.pdfs.push({ resolve, reject });
        })
    }
  })
}));

const { useApp } = await import("./store");

beforeEach(() => {
  host.prints.length = 0;
  host.pdfs.length = 0;
  useApp.setState({
    path: "/ws/doc.md",
    model: openDocument("---\ntitle: Doc\n---\n\nHello\n"),
    busy: null,
    errorMessage: null
  });
});

describe("printDocument busy state", () => {
  it("keeps the newer exportPdf busy state when a superseded print resolves", async () => {
    const firstPrint = useApp.getState().printDocument();
    await vi.waitFor(() => expect(host.prints).toHaveLength(1));

    const secondPdf = useApp.getState().exportPdf();
    await vi.waitFor(() => expect(host.pdfs).toHaveLength(1));
    expect(useApp.getState().busy).toEqual({
      kind: "export",
      label: "Preparing PDF…",
      blocking: true
    });

    // Main process cancels the superseded preview, resolving the first IPC.
    host.prints[0]!.resolve();
    await firstPrint;

    expect(useApp.getState().busy).toEqual({
      kind: "export",
      label: "Preparing PDF…",
      blocking: true
    });

    host.pdfs[0]!.resolve();
    await secondPdf;

    expect(useApp.getState().busy).toBeNull();
  });

  it("keeps a newer print busy state after finishBusy unlocks an older preview", async () => {
    const firstPrint = useApp.getState().printDocument();
    await vi.waitFor(() => expect(host.prints).toHaveLength(1));

    // AppShell clears busy after 30s while the preview window can stay open.
    useApp.getState().finishBusy();
    expect(useApp.getState().busy).toBeNull();

    const secondPrint = useApp.getState().printDocument();
    await vi.waitFor(() => expect(host.prints).toHaveLength(2));
    expect(useApp.getState().busy?.blocking).toBe(true);

    host.prints[0]!.resolve();
    await firstPrint;

    expect(useApp.getState().busy?.blocking).toBe(true);

    host.prints[1]!.resolve();
    await secondPrint;

    expect(useApp.getState().busy).toBeNull();
  });
});
