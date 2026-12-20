import { execFile } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const MAX_ROUNDING = 64;

/** Hyprland's effective window rounding, in pixels. Null when this session is not Hyprland. */
export function parseHyprlandRounding(stdout: string): number | null {
  try {
    const parsed = JSON.parse(stdout) as { int?: unknown };
    const value = typeof parsed.int === "number" ? parsed.int : Number(parsed.int);
    if (!Number.isInteger(value) || value < 0 || value > MAX_ROUNDING) return null;
    return value;
  } catch {
    return null;
  }
}

export function hyprlandEventSocket(env: NodeJS.ProcessEnv = process.env): string | null {
  const signature = env.HYPRLAND_INSTANCE_SIGNATURE?.trim();
  const runtime = env.XDG_RUNTIME_DIR?.trim();
  if (!signature || !runtime) return null;
  if (signature.includes("/") || signature.includes("\\") || signature.includes("\0")) return null;
  return path.posix.join(runtime, "hypr", signature, ".socket2.sock");
}

export async function readHyprlandRounding(
  env: NodeJS.ProcessEnv = process.env,
  run: (command: string, args: string[]) => Promise<string> = defaultHyprctl
): Promise<number | null> {
  if (!hyprlandEventSocket(env)) return null;
  try {
    return parseHyprlandRounding(await run("hyprctl", ["-j", "getoption", "decoration:rounding"]));
  } catch {
    return null;
  }
}

async function defaultHyprctl(command: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync(command, args, { timeout: 1500, windowsHide: true });
  return stdout;
}

/**
 * Follow Hyprland's rounding. The compositor announces a config reload on its
 * event socket, so the value is read again then. A dropped socket reconnects.
 */
export function watchHyprlandRounding(
  onChange: (radius: number | null) => void,
  env: NodeJS.ProcessEnv = process.env,
  deps: {
    read?: () => Promise<number | null>;
    connect?: (socketPath: string) => net.Socket;
  } = {}
): () => void {
  const socketPath = hyprlandEventSocket(env);
  if (!socketPath) return () => undefined;

  const read = deps.read ?? (() => readHyprlandRounding(env));
  const connect = deps.connect ?? ((target: string) => net.createConnection(target));
  let stopped = false;
  let socket: net.Socket | null = null;
  let buffer = "";
  let reconnect: NodeJS.Timeout | undefined;
  let delay = 1000;
  let last: number | null | undefined;
  let reading = false;
  let again = false;

  const emit = (radius: number | null) => {
    if (stopped || radius === last) return;
    last = radius;
    onChange(radius);
  };

  const refresh = () => {
    if (stopped) return;
    if (reading) {
      again = true;
      return;
    }
    reading = true;
    void read()
      .then((radius) => emit(radius))
      .finally(() => {
        reading = false;
        if (again) {
          again = false;
          refresh();
        }
      });
  };

  const scheduleReconnect = () => {
    if (stopped || reconnect) return;
    reconnect = setTimeout(() => {
      reconnect = undefined;
      open();
    }, delay);
    delay = Math.min(delay * 2, 60_000);
  };

  const open = () => {
    if (stopped) return;
    socket?.destroy();
    buffer = "";
    const next = connect(socketPath);
    socket = next;
    next.setEncoding("utf8");
    next.on("connect", () => {
      delay = 1000;
      refresh();
    });
    next.on("data", (chunk: string) => {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      if (lines.some((line) => line.startsWith("configreloaded>>"))) refresh();
    });
    next.on("error", () => undefined);
    next.on("close", () => {
      if (socket === next) socket = null;
      scheduleReconnect();
    });
  };

  refresh();
  open();

  return () => {
    stopped = true;
    if (reconnect) clearTimeout(reconnect);
    socket?.destroy();
    socket = null;
  };
}
