import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { shouldIgnoreWatchEvent, watchWorkspaceFolder } from "./workspaceWatch";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mdword-watch-"));
  tempDirs.push(dir);
  return dir;
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("Timed out waiting for workspace watch event");
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("shouldIgnoreWatchEvent", () => {
  it("ignores skipped directories, OS metadata, and atomic temp files", () => {
    expect(shouldIgnoreWatchEvent("rename", "node_modules")).toBe(true);
    expect(shouldIgnoreWatchEvent("rename", ".git")).toBe(true);
    expect(shouldIgnoreWatchEvent("rename", ".DS_Store")).toBe(true);
    expect(shouldIgnoreWatchEvent("rename", "Thumbs.db")).toBe(true);
    expect(shouldIgnoreWatchEvent("rename", ".notes.md.12345.tmp")).toBe(true);
  });

  it("reports adds/removals of any regular file or folder", () => {
    expect(shouldIgnoreWatchEvent("rename", "notes.md")).toBe(false);
    expect(shouldIgnoreWatchEvent("rename", "assets")).toBe(false);
    expect(shouldIgnoreWatchEvent("rename", "diagram.png")).toBe(false);
    expect(shouldIgnoreWatchEvent("rename", null)).toBe(false);
  });

  it("filters content-only change events to markdown and mdoc config files", () => {
    expect(shouldIgnoreWatchEvent("change", "notes.md")).toBe(false);
    expect(shouldIgnoreWatchEvent("change", "readme.markdown")).toBe(false);
    expect(shouldIgnoreWatchEvent("change", "config.yaml")).toBe(false);
    expect(shouldIgnoreWatchEvent("change", "config.yml")).toBe(false);
    expect(shouldIgnoreWatchEvent("change", "output.log")).toBe(true);
    expect(shouldIgnoreWatchEvent("change", "image.png")).toBe(true);
  });
});

describe("watchWorkspaceFolder", () => {
  it("notifies when files and nested folders are created or removed", async () => {
    const root = await makeTempDir();
    let calls = 0;
    const stop = watchWorkspaceFolder(root, () => {
      calls += 1;
    }, { debounceMs: 40 });

    try {
      await writeFile(path.join(root, "first.md"), "# First\n", "utf8");
      await waitFor(() => calls >= 1);

      const beforeSub = calls;
      const sub = path.join(root, "chapters");
      await mkdir(sub);
      await waitFor(() => calls > beforeSub);

      const beforeNested = calls;
      await writeFile(path.join(sub, "ch1.md"), "# Chapter 1\n", "utf8");
      await waitFor(() => calls > beforeNested);

      const beforeRemove = calls;
      await rm(path.join(root, "first.md"));
      await waitFor(() => calls > beforeRemove);
    } finally {
      stop();
    }

    const stoppedAt = calls;
    await writeFile(path.join(root, "after-stop.md"), "# Ignored\n", "utf8");
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(calls).toBe(stoppedAt);
  });

  it("ignores changes inside skipped directories", async () => {
    const root = await makeTempDir();
    const nodeModules = path.join(root, "node_modules");
    await mkdir(nodeModules);
    let calls = 0;
    const stop = watchWorkspaceFolder(root, () => {
      calls += 1;
    }, { debounceMs: 40 });

    try {
      await writeFile(path.join(nodeModules, "ignored.md"), "# Ignored\n", "utf8");
      await writeFile(path.join(root, ".draft.md.9999.tmp"), "tmp", "utf8");
      await new Promise((resolve) => setTimeout(resolve, 180));
      expect(calls).toBe(0);
    } finally {
      stop();
    }
  });
});
