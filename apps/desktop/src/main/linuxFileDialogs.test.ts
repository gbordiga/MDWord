import { describe, expect, it } from "vitest";
import { dialogParent, enableLinuxPortalFileDialogs, showOpenFileDialog, showSaveFileDialog } from "./linuxFileDialogs";

describe("Linux portal file dialogs", () => {
  it("asks GTK for the portal on Linux when the session has not chosen", () => {
    const env: NodeJS.ProcessEnv = {};
    enableLinuxPortalFileDialogs("linux", env);
    expect(env.GTK_USE_PORTAL).toBe("1");
  });

  it("leaves an explicit portal choice and other platforms alone", () => {
    const disabled: NodeJS.ProcessEnv = { GTK_USE_PORTAL: "0" };
    enableLinuxPortalFileDialogs("linux", disabled);
    expect(disabled.GTK_USE_PORTAL).toBe("0");

    const other: NodeJS.ProcessEnv = {};
    enableLinuxPortalFileDialogs("darwin", other);
    expect(other.GTK_USE_PORTAL).toBeUndefined();
  });

  it("attaches a live window and ignores a destroyed one", async () => {
    const live = { isDestroyed: () => false };
    const destroyed = { isDestroyed: () => true };
    expect(dialogParent(live as never)).toBe(live);
    expect(dialogParent(destroyed as never)).toBeUndefined();
    expect(dialogParent(null)).toBeUndefined();

    const calls: unknown[] = [];
    const showOpen = (async (...args: unknown[]) => {
      calls.push(args);
      return { canceled: true, filePaths: [] };
    }) as never;
    await showOpenFileDialog(showOpen, live as never, { properties: ["openFile"] });
    await showOpenFileDialog(showOpen, null, { properties: ["openDirectory"] });
    expect(calls).toEqual([
      [live, { properties: ["openFile"] }],
      [{ properties: ["openDirectory"] }]
    ]);

    const saveCalls: unknown[] = [];
    const showSave = (async (...args: unknown[]) => {
      saveCalls.push(args);
      return { canceled: true, filePath: "" };
    }) as never;
    await showSaveFileDialog(showSave, live as never, { defaultPath: "note.md" });
    expect(saveCalls).toEqual([[live, { defaultPath: "note.md" }]]);
  });
});
