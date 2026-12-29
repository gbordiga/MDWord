import { describe, expect, it } from "vitest";
import { resolveAcpSpawn } from "./acpCore";
import { nodeArchiveSuffix, parseNodeSha256Sums, portableNodeBinDir } from "./acpRegistry";

describe("resolveAcpSpawn", () => {
  it("passes executables straight through on POSIX and Windows", () => {
    expect(resolveAcpSpawn("/usr/bin/codex", ["acp"], "linux")).toEqual({
      command: "/usr/bin/codex",
      args: ["acp"]
    });
    expect(resolveAcpSpawn("C:\\Program Files\\node\\node.exe", ["index.js"], "win32")).toEqual({
      command: "C:\\Program Files\\node\\node.exe",
      args: ["index.js"]
    });
  });

  it("wraps .cmd shims via cmd.exe /d /s /c on Windows without shell: true", () => {
    const spec = resolveAcpSpawn(
      "C:\\Users\\Jane Doe\\AppData\\Roaming\\MDWord\\acp\\_runtime\\npm.cmd",
      ["install", "--prefix", "C:\\Users\\Jane Doe\\acp\\codex"],
      "win32",
      { ComSpec: "C:\\Windows\\System32\\cmd.exe" }
    );
    expect(spec.command).toBe("C:\\Windows\\System32\\cmd.exe");
    expect(spec.windowsVerbatimArguments).toBe(true);
    expect(spec.args[0]).toBe("/d");
    expect(spec.args[1]).toBe("/s");
    expect(spec.args[2]).toBe("/c");
    expect(spec.args[3]).toContain('"C:\\Users\\Jane Doe\\AppData\\Roaming\\MDWord\\acp\\_runtime\\npm.cmd"');
    expect(spec.args[3]).toContain('"C:\\Users\\Jane Doe\\acp\\codex"');
  });

  it("rejects control characters in Windows .cmd arguments", () => {
    expect(() => resolveAcpSpawn("C:\\npm.cmd", ["ok\nrm -rf /"], "win32")).toThrow(/control character/i);
    expect(() => resolveAcpSpawn("C:\\npm.cmd\0.exe", [], "win32")).not.toThrow();
    expect(() => resolveAcpSpawn("C:\\npm\0.cmd", [], "win32")).toThrow(/control character/i);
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

  it("places Windows runtime binaries at the runtime root and POSIX binaries under bin/", () => {
    expect(portableNodeBinDir("/data/acp", "win32")).toBe("/data/acp/_runtime");
    expect(portableNodeBinDir("/data/acp", "linux")).toBe("/data/acp/_runtime/bin");
  });
});
