import path from "node:path";
import { describe, expect, it } from "vitest";
import { parsePackageBinEntry } from "./acpCore";
import { nodeArchiveSuffix, parseNodeSha256Sums, portableNodeBinDir, portableNpmCliPath } from "./acpRegistry";

describe("parsePackageBinEntry", () => {
  it("resolves string and map bin entries safely", () => {
    expect(parsePackageBinEntry({ bin: "./dist/index.js" }, "codex-acp")).toBe("dist/index.js");
    expect(parsePackageBinEntry({ bin: { "codex-acp": "dist/index.js" } }, "codex-acp")).toBe("dist/index.js");
    expect(parsePackageBinEntry({ bin: { other: "bin/cli.mjs" } }, "codex-acp")).toBe("bin/cli.mjs");
  });

  it("rejects traversal, absolute, non-js, and null-byte bin entries", () => {
    expect(parsePackageBinEntry({ bin: "../escape.js" }, "codex-acp")).toBeNull();
    expect(parsePackageBinEntry({ bin: "/abs/index.js" }, "codex-acp")).toBeNull();
    expect(parsePackageBinEntry({ bin: "bin/run.sh" }, "codex-acp")).toBeNull();
    expect(parsePackageBinEntry({ bin: "dist/index.js\0.png" }, "codex-acp")).toBeNull();
    expect(parsePackageBinEntry({}, "codex-acp")).toBeNull();
  });
});

describe("portable Node runtime helpers", () => {
  it("maps supported platforms and architectures to Node archive suffixes", () => {
    expect(nodeArchiveSuffix("win32", "x64")).toBe("win-x64.zip");
    expect(nodeArchiveSuffix("win32", "arm64")).toBe("win-arm64.zip");
    expect(nodeArchiveSuffix("linux", "x64")).toBe("linux-x64.tar.xz");
    expect(nodeArchiveSuffix("darwin", "arm64")).toBe("darwin-arm64.tar.gz");
    expect(nodeArchiveSuffix("freebsd", "x64")).toBeNull();
  });

  it("parses valid SHASUMS256 entries and ignores mismatched or invalid lines", () => {
    const sums = [
      "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  node-v20.19.0-win-x64.zip",
      "4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366  node-v22.24.0-win-x64.zip",
      "05f458a6f16a9f035b1ee8e007416892b081fc3e3ce89f8f60feba99a8efae61 *node-v22.24.0-win-arm64.zip"
    ].join("\n");
    expect(parseNodeSha256Sums(sums, "win-x64.zip")).toEqual({
      archiveName: "node-v22.24.0-win-x64.zip",
      sha256: "4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366"
    });
    expect(parseNodeSha256Sums(sums, "win-arm64.zip")).toEqual({
      archiveName: "node-v22.24.0-win-arm64.zip",
      sha256: "05f458a6f16a9f035b1ee8e007416892b081fc3e3ce89f8f60feba99a8efae61"
    });
    expect(parseNodeSha256Sums(sums, "linux-x64.tar.xz")).toBeNull();
    expect(parseNodeSha256Sums("not-a-hash  node-v22.24.0-win-x64.zip", "win-x64.zip")).toBeNull();
  });

  it("places Windows runtime binaries and npm-cli.js at the expected paths", () => {
    expect(portableNodeBinDir("/data/acp", "win32")).toBe(path.join("/data/acp", "_runtime"));
    expect(portableNodeBinDir("/data/acp", "linux")).toBe(path.join("/data/acp", "_runtime", "bin"));
    expect(portableNpmCliPath("/data/acp", "win32")).toBe(
      path.join("/data/acp", "_runtime", "node_modules", "npm", "bin", "npm-cli.js")
    );
    expect(portableNpmCliPath("/data/acp", "linux")).toBe(
      path.join("/data/acp", "_runtime", "lib", "node_modules", "npm", "bin", "npm-cli.js")
    );
  });
});
