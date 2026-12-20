import net from "node:net";
import { describe, expect, it } from "vitest";
import {
  hyprlandEventSocket,
  parseHyprlandRounding,
  readHyprlandRounding,
  watchHyprlandRounding
} from "./omarchyRounding";

describe("Hyprland window rounding", () => {
  it("reads the integer rounding from hyprctl JSON", () => {
    expect(parseHyprlandRounding('{"option":"decoration:rounding","int":8,"set":true}')).toBe(8);
    expect(parseHyprlandRounding('{"int":0}')).toBe(0);
    expect(parseHyprlandRounding('{"int":-1}')).toBeNull();
    expect(parseHyprlandRounding("not json")).toBeNull();
  });

  it("builds the event socket only for a Hyprland session", () => {
    expect(
      hyprlandEventSocket({
        XDG_RUNTIME_DIR: "/run/user/1000",
        HYPRLAND_INSTANCE_SIGNATURE: "abc_123"
      })
    ).toBe("/run/user/1000/hypr/abc_123/.socket2.sock");
    expect(hyprlandEventSocket({ XDG_RUNTIME_DIR: "/run/user/1000" })).toBeNull();
    expect(
      hyprlandEventSocket({
        XDG_RUNTIME_DIR: "/run/user/1000",
        HYPRLAND_INSTANCE_SIGNATURE: "../escape"
      })
    ).toBeNull();
  });

  it("asks hyprctl only inside Hyprland", async () => {
    const calls: string[] = [];
    await expect(
      readHyprlandRounding({}, async (command) => {
        calls.push(command);
        return '{"int":4}';
      })
    ).resolves.toBeNull();
    expect(calls).toEqual([]);
    await expect(
      readHyprlandRounding(
        { XDG_RUNTIME_DIR: "/run/user/1000", HYPRLAND_INSTANCE_SIGNATURE: "sig" },
        async () => '{"int":4}'
      )
    ).resolves.toBe(4);
  });

  it("reads rounding again when Hyprland reloads its config", async () => {
    let radius = 0;
    const seen: Array<number | null> = [];
    const clients: net.Socket[] = [];
    const server = net.createServer((client) => {
      clients.push(client);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("expected a TCP port");
    const stop = watchHyprlandRounding(
      (value) => seen.push(value),
      { XDG_RUNTIME_DIR: "/run/user/1000", HYPRLAND_INSTANCE_SIGNATURE: "sig" },
      {
        read: async () => radius,
        connect: () => net.createConnection({ host: "127.0.0.1", port: address.port })
      }
    );
    try {
      const firstDeadline = Date.now() + 2000;
      while (!seen.includes(0) && Date.now() < firstDeadline) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(seen).toContain(0);
      radius = 6;
      const connectDeadline = Date.now() + 2000;
      while (clients.length === 0 && Date.now() < connectDeadline) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      clients[0]?.write("configreloaded>>\n");
      const reloadDeadline = Date.now() + 2000;
      while (!seen.includes(6) && Date.now() < reloadDeadline) {
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      expect(seen).toContain(6);
    } finally {
      stop();
      for (const client of clients) client.destroy();
      await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    }
  });
});
