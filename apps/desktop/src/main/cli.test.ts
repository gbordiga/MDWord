import { describe, expect, it } from "vitest";
import { desktopCliCommand, desktopCliOutput } from "./cli";

describe("desktopCliCommand", () => {
  it("reads help and version from a packaged launch", () => {
    expect(desktopCliCommand(["/opt/MDWord/MDWord", "--help"])).toBe("help");
    expect(desktopCliCommand(["/opt/MDWord/MDWord", "-h"])).toBe("help");
    expect(desktopCliCommand(["/usr/bin/mdword", "--version"])).toBe("version");
    expect(desktopCliCommand(["/usr/bin/mdword", "-V"])).toBe("version");
  });

  it("reads the same flags when Electron is started on the app directory", () => {
    expect(desktopCliCommand(["electron", ".", "--help"])).toBe("help");
    expect(desktopCliCommand(["electron", ".", "--version", "notes.md"])).toBe("version");
  });

  it("prefers help when both flags are present", () => {
    expect(desktopCliCommand(["mdword", "--version", "--help"])).toBe("help");
  });

  it("ignores ordinary launches and flags after --", () => {
    expect(desktopCliCommand(["mdword"])).toBeNull();
    expect(desktopCliCommand(["mdword", "notes.md"])).toBeNull();
    expect(desktopCliCommand(["mdword", "--", "--help"])).toBeNull();
  });
});

describe("desktopCliOutput", () => {
  it("prints the app version", () => {
    expect(desktopCliOutput("version", "0.8.9")).toBe("MDWord 0.8.9\n");
  });

  it("prints usage for help", () => {
    const text = desktopCliOutput("help", "0.8.9");
    expect(text).toContain("Usage:");
    expect(text).toContain("mdword [options] [file.md ...]");
    expect(text).toContain("--help");
    expect(text).toContain("--version");
    expect(text.endsWith("\n")).toBe(true);
  });
});
