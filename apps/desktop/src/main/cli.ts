export type DesktopCliCommand = "help" | "version";

const HELP_FLAGS = new Set(["-h", "--help"]);
const VERSION_FLAGS = new Set(["-V", "--version"]);

/**
 * Read `--help` and `--version` from the process arguments.
 * Help wins when both are present. Arguments after `--` are left alone.
 */
export function desktopCliCommand(argv: string[]): DesktopCliCommand | null {
  let version = false;
  for (const arg of argv.slice(1)) {
    if (arg === "--") break;
    if (HELP_FLAGS.has(arg)) return "help";
    if (VERSION_FLAGS.has(arg)) version = true;
  }
  return version ? "version" : null;
}

export function desktopCliOutput(command: DesktopCliCommand, version: string): string {
  if (command === "version") return `MDWord ${version}\n`;
  return [
    "MDWord — write like Word, save as Markdown.",
    "",
    "Usage:",
    "  mdword [options] [file.md ...]",
    "",
    "Options:",
    "  -h, --help       Show this help and exit",
    "  -V, --version    Show the version and exit",
    "",
    "Markdown files open in the MDWord window.",
    ""
  ].join("\n");
}
