import { app, BrowserWindow, ipcMain, net, safeStorage, shell, type WebContents } from "electron";
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { z } from "zod";
import { maskKey, looksLikeKey } from "@mdword/shared";
import {
  MAX_HISTORY_BYTES,
  MAX_REQUEST_BODY_BYTES,
  SecureStorageUnavailable,
  authUrl,
  createPkce,
  loopbackCallbackUrl,
  forwardableHeaders,
  historyFileName,
  isOpenRouterUrl,
  readStoredKey,
  writeStoredKey,
  type BlobFile,
  type SecretBox
} from "./assistantCore";

const box: SecretBox = {
  isEncryptionAvailable: () => safeStorage.isEncryptionAvailable(),
  backend: () => {
    const get = (safeStorage as unknown as { getSelectedStorageBackend?: () => string }).getSelectedStorageBackend;
    return typeof get === "function" ? get.call(safeStorage) : undefined;
  },
  encryptString: (v) => safeStorage.encryptString(v),
  decryptString: (b) => safeStorage.decryptString(b)
};

const SIGN_IN_TIMEOUT_MS = 5 * 60 * 1000;
const KEY_EXCHANGE_TIMEOUT_MS = 30 * 1000;

function keyFile(): BlobFile {
  const file = path.join(app.getPath("userData"), "assistant", "openrouter.key");
  return {
    read: async () => {
      try {
        return await fs.readFile(file);
      } catch {
        return null;
      }
    },
    write: async (data) => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, data, { mode: 0o600 });
    },
    remove: async () => {
      await fs.rm(file, { force: true });
    }
  };
}

function historyPath(workspaceKey: string): string {
  return path.join(app.getPath("userData"), "assistant-history", historyFileName(workspaceKey));
}

const requests = new Map<string, AbortController>();
let signInServers: http.Server[] = [];
let cancelSignIn: (() => void) | null = null;

function closeServers(servers: http.Server[]): void {
  for (const server of servers) {
    server.close();
    server.closeAllConnections?.();
  }
}

function focusAppWindows(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (win.isDestroyed()) continue;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
}

function listen(server: http.Server, port: number, host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.off("error", onError);
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("no port"));
        return;
      }
      resolve(address.port);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, host);
  });
}

const initSchema = z.object({
  method: z.enum(["GET", "POST"]).optional(),
  headers: z.array(z.tuple([z.string(), z.string()])).optional(),
  body: z.string().max(MAX_REQUEST_BODY_BYTES).optional()
});

async function startRequest(sender: WebContents, id: string, url: string, rawInit: unknown) {
  if (!isOpenRouterUrl(url)) throw new Error("Only openrouter.ai is allowed.");
  const init = initSchema.parse(rawInit ?? {});
  const key = await readStoredKey(box, keyFile());
  if (!key) throw new Error("No OpenRouter key is saved.");
  if (requests.has(id)) throw new Error("Duplicate request id.");
  const controller = new AbortController();
  requests.set(id, controller);
  const headers = { ...forwardableHeaders(init.headers ?? []), authorization: `Bearer ${key}` };
  let response: Response;
  try {
    response = await net.fetch(url, {
      method: init.method ?? "GET",
      headers,
      body: init.body,
      signal: controller.signal,
      redirect: "error"
    });
  } catch (error) {
    requests.delete(id);
    throw error;
  }
  const outHeaders: [string, string][] = [];
  response.headers.forEach((value, name) => {
    if (name.toLowerCase() !== "set-cookie") outHeaders.push([name, value]);
  });
  // The body is pumped after the headers are returned, as events the renderer already listens for.
  void (async () => {
    const send = (event: unknown) => {
      if (!sender.isDestroyed()) sender.send("assistant.requestEvent", event);
    };
    try {
      if (response.body) {
        const reader = response.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          send({ id, type: "chunk", data: value });
        }
      }
      send({ id, type: "end" });
    } catch (error) {
      send({ id, type: "error", message: controller.signal.aborted ? "aborted" : String((error as Error)?.message ?? error) });
    } finally {
      requests.delete(id);
    }
  })();
  return { status: response.status, statusText: response.statusText, headers: outHeaders };
}

const successPage = (title: string, body: string) =>
  `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font-family:system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem"><h1 style="font-size:1.25rem">${title}</h1><p>${body}</p>`;

async function signIn(): Promise<{ ok: boolean; cancelled?: boolean }> {
  cancelSignIn?.();
  const { verifier, challenge } = createPkce();
  return new Promise((resolve) => {
    let settled = false;
    const server = http.createServer();
    const servers = [server];
    const finish = (result: { ok: boolean; cancelled?: boolean }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      closeServers(servers);
      if (signInServers === servers) signInServers = [];
      cancelSignIn = null;
      resolve(result);
    };
    const timer = setTimeout(() => finish({ ok: false }), SIGN_IN_TIMEOUT_MS);
    cancelSignIn = () => finish({ ok: false, cancelled: true });
    signInServers = servers;

    const onRequest = (req: http.IncomingMessage, res: http.ServerResponse) => {
      if (settled) {
        res.writeHead(400).end();
        return;
      }
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (url.pathname !== "/callback") {
        res.writeHead(404).end();
        return;
      }
      focusAppWindows();
      const code = url.searchParams.get("code");
      if (!code) {
        res.writeHead(400, { "content-type": "text/html; charset=utf-8" }).end(successPage("Sign in failed", "No code was returned. You can close this tab."));
        finish({ ok: false });
        return;
      }
      void (async () => {
        try {
          const response = await net.fetch("https://openrouter.ai/api/v1/auth/keys", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
            redirect: "error",
            signal: AbortSignal.timeout(KEY_EXCHANGE_TIMEOUT_MS)
          });
          const body = (await response.json()) as { key?: unknown };
          if (!response.ok || typeof body.key !== "string" || !looksLikeKey(body.key)) throw new Error("exchange failed");
          if (settled) {
            res.writeHead(400).end();
            return;
          }
          await writeStoredKey(box, keyFile(), body.key);
          res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(successPage("Signed in", "You can close this tab and return to MDWord."));
          finish({ ok: true });
        } catch (error) {
          const detail =
            error instanceof SecureStorageUnavailable
              ? "MDWord could not save the key in the system keyring. You can close this tab."
              : "You can close this tab and paste a key in MDWord instead.";
          res.writeHead(500, { "content-type": "text/html; charset=utf-8" }).end(successPage("Sign in failed", detail));
          finish({ ok: false });
        }
      })();
    };
    server.on("request", onRequest);
    server.on("error", () => finish({ ok: false }));
    void listen(server, 0, "127.0.0.1")
      .then(async (port) => {
        if (settled) return;
        const ipv6 = http.createServer(onRequest);
        try {
          await listen(ipv6, port, "::1");
          if (settled) {
            closeServers([ipv6]);
            return;
          }
          ipv6.on("error", () => finish({ ok: false }));
          servers.push(ipv6);
        } catch {
          ipv6.close();
        }
        if (settled) return;
        await shell.openExternal(authUrl(challenge, loopbackCallbackUrl(port)));
      })
      .catch(() => finish({ ok: false }));
  });
}

export function registerAssistantIpc(): void {
  ipcMain.handle("assistant.keyStatus", async () => {
    const key = await readStoredKey(box, keyFile());
    return { hasKey: Boolean(key), masked: key ? maskKey(key) : null };
  });

  ipcMain.handle("assistant.saveKey", async (_e, value: unknown) => {
    const key = z.string().max(512).parse(value).trim();
    if (!looksLikeKey(key)) throw new Error("invalid-key");
    try {
      await writeStoredKey(box, keyFile(), key);
    } catch (error) {
      if (error instanceof SecureStorageUnavailable) throw new Error("secure-storage-unavailable");
      throw error;
    }
  });

  ipcMain.handle("assistant.clearKey", async () => {
    await keyFile().remove();
  });

  ipcMain.handle("assistant.signIn", () => signIn());
  ipcMain.handle("assistant.cancelSignIn", () => {
    cancelSignIn?.();
  });

  ipcMain.handle("assistant.requestStart", (e, payload: unknown) => {
    const parsed = z.object({ id: z.string().max(64), url: z.string().max(2048), init: z.unknown() }).parse(payload);
    return startRequest(e.sender, parsed.id, parsed.url, parsed.init);
  });
  ipcMain.handle("assistant.requestAbort", (_e, id: unknown) => {
    requests.get(z.string().parse(id))?.abort();
  });

  ipcMain.handle("assistant.history.load", async (_e, workspaceKey: unknown) => {
    try {
      return await fs.readFile(historyPath(z.string().max(4096).parse(workspaceKey)), "utf8");
    } catch {
      return null;
    }
  });
  ipcMain.handle("assistant.history.save", async (_e, payload: unknown) => {
    const { key, json } = z.object({ key: z.string().max(4096), json: z.string().max(MAX_HISTORY_BYTES) }).parse(payload);
    const file = historyPath(key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, json, "utf8");
  });
  ipcMain.handle("assistant.history.clear", async (_e, key: unknown) => {
    await fs.rm(historyPath(z.string().max(4096).parse(key)), { force: true });
  });
}
