import { contextBridge, ipcRenderer } from "electron";

const api = {
  platform: "electron" as const,
  files: {
    open: () => ipcRenderer.invoke("files.open"),
    openPath: (path: string) => ipcRenderer.invoke("files.read", path).then((content: string) => ({ path, content })),
    save: (input: { path: string; content: string }) => ipcRenderer.invoke("files.save", input),
    saveAs: (content: string, suggestedName?: string) =>
      ipcRenderer.invoke("files.saveAs", { content, suggestedName }),
    openRecent: (path: string) => ipcRenderer.invoke("files.openRecent", path),
    removeRecent: (path: string) => ipcRenderer.invoke("files.removeRecent", path),
    openFolder: () => ipcRenderer.invoke("files.openFolder"),
    openRecentFolder: (path: string) => ipcRenderer.invoke("files.openRecentFolder", path),
    removeRecentFolder: (path: string) => ipcRenderer.invoke("files.removeRecentFolder", path),
    list: (folder: string) => ipcRenderer.invoke("files.list", folder),
    watchWorkspace: (folder: string, onChange: () => void) => {
      const listener = (_event: unknown, changedRoot: string) => {
        if (changedRoot === folder) onChange();
      };
      ipcRenderer.on("files.workspaceChanged", listener);
      void ipcRenderer.invoke("files.watchWorkspace", folder);
      return () => {
        ipcRenderer.removeListener("files.workspaceChanged", listener);
        void ipcRenderer.invoke("files.unwatchWorkspace", folder);
      };
    },
    read: (path: string) => ipcRenderer.invoke("files.read", path),
    readBytes: (path: string) => ipcRenderer.invoke("files.readBytes", path),
    readDataUrl: (path: string) => ipcRenderer.invoke("files.readDataUrl", path),
    readMany: (paths: string[]) => ipcRenderer.invoke("files.readMany", paths),
    write: (path: string, content: string) => ipcRenderer.invoke("files.write", { path, content }),
    exists: (path: string) => ipcRenderer.invoke("files.exists", path),
    rename: (from: string, to: string) => ipcRenderer.invoke("files.rename", { from, to }),
    mkdir: (path: string) => ipcRenderer.invoke("files.mkdir", path),
    copy: (from: string, to: string) => ipcRenderer.invoke("files.copy", { from, to }),
    remove: (path: string) => ipcRenderer.invoke("files.remove", path),
    copyIntoAssets: (sourcePath: string, workspaceRoot: string) =>
      ipcRenderer.invoke("files.copyIntoAssets", { sourcePath, workspaceRoot }),
    canWrite: async () => true
  },
  app: {
    getPreferences: () => ipcRenderer.invoke("app.getPreferences"),
    setTitleBarOverlayHeight: (height: number) => ipcRenderer.invoke("app.setTitleBarOverlayHeight", height),
    setMinimumWidth: (width: number) => ipcRenderer.invoke("app.setMinimumWidth", width),
    omarchySession: ipcRenderer.sendSync("app.omarchySession") === true,
    omarchyTheme: ipcRenderer.sendSync("app.omarchyTheme"),
    getOmarchyTheme: () => ipcRenderer.invoke("app.getOmarchyTheme"),
    onOmarchyTheme: (handler: (theme: unknown) => void) => {
      const listener = (_event: unknown, theme: unknown) => handler(theme);
      ipcRenderer.on("app.omarchyThemeChanged", listener);
      return () => ipcRenderer.removeListener("app.omarchyThemeChanged", listener);
    },
    omarchyChrome: ipcRenderer.sendSync("app.omarchyChrome"),
    getOmarchyChrome: () => ipcRenderer.invoke("app.getOmarchyChrome"),
    onOmarchyChrome: (handler: (style: unknown) => void) => {
      const listener = (_event: unknown, style: unknown) => handler(style);
      ipcRenderer.on("app.omarchyChromeChanged", listener);
      return () => ipcRenderer.removeListener("app.omarchyChromeChanged", listener);
    },
    omarchyRounding: ipcRenderer.sendSync("app.omarchyRounding"),
    getOmarchyRounding: () => ipcRenderer.invoke("app.getOmarchyRounding"),
    onOmarchyRounding: (handler: (radius: unknown) => void) => {
      const listener = (_event: unknown, radius: unknown) => handler(radius);
      ipcRenderer.on("app.omarchyRoundingChanged", listener);
      return () => ipcRenderer.removeListener("app.omarchyRoundingChanged", listener);
    },
    setPreferences: (prefs: unknown) => ipcRenderer.invoke("app.setPreferences", prefs),
    listRecovery: async () => [],
    writeRecovery: (id: string, content: string, meta: Record<string, unknown>) =>
      ipcRenderer.invoke("app.writeRecovery", { id, content, meta }),
    readRecovery: (id: string) => ipcRenderer.invoke("app.readRecovery", id),
    clearRecovery: (id: string) => ipcRenderer.invoke("app.clearRecovery", id),
    exportDiagnostics: () => ipcRenderer.invoke("app.exportDiagnostics"),
    takeLaunchFile: () => ipcRenderer.invoke("app.takeLaunchFile"),
    getMarkdownAssociation: () => ipcRenderer.invoke("app.getMarkdownAssociation"),
    setMarkdownAssociation: () => ipcRenderer.invoke("app.setMarkdownAssociation"),
    updates: {
      status: () => ipcRenderer.invoke("app.updateStatus"),
      check: () => ipcRenderer.invoke("app.checkForUpdates"),
      install: () => ipcRenderer.invoke("app.installUpdate"),
      onStatus: (handler: (status: unknown) => void) => {
        const listener = (_event: unknown, status: unknown) => handler(status);
        ipcRenderer.on("app.updateStatus", listener);
        return () => ipcRenderer.removeListener("app.updateStatus", listener);
      }
    },
    notifyCloseGuardReady: () => ipcRenderer.send("app.closeGuardReady"),
    allowClose: () => ipcRenderer.send("app.allowClose"),
    cancelClose: () => ipcRenderer.send("app.cancelClose"),
    onRequestClose: (handler: () => void) => {
      const listener = () => handler();
      ipcRenderer.on("app.requestClose", listener);
      return () => ipcRenderer.removeListener("app.requestClose", listener);
    },
    onOpenDocument: (handler: (path: string) => void) => {
      const listener = (_event: unknown, filePath: string) => handler(filePath);
      ipcRenderer.on("app.openDocument", listener);
      return () => ipcRenderer.removeListener("app.openDocument", listener);
    },
    onPrintDocument: (handler: () => void) => {
      const listener = () => handler();
      ipcRenderer.on("app.print", listener);
      return () => ipcRenderer.removeListener("app.print", listener);
    }
  },
  assistant: {
    keyStatus: () => ipcRenderer.invoke("assistant.keyStatus"),
    saveKey: (key: string) => ipcRenderer.invoke("assistant.saveKey", key),
    clearKey: () => ipcRenderer.invoke("assistant.clearKey"),
    signIn: () => ipcRenderer.invoke("assistant.signIn"),
    cancelSignIn: () => ipcRenderer.invoke("assistant.cancelSignIn"),
    requestStart: (id: string, url: string, init: unknown) =>
      ipcRenderer.invoke("assistant.requestStart", { id, url, init }),
    requestAbort: (id: string) => ipcRenderer.invoke("assistant.requestAbort", id),
    onRequestEvent: (handler: (event: unknown) => void) => {
      const listener = (_event: unknown, payload: unknown) => handler(payload);
      ipcRenderer.on("assistant.requestEvent", listener);
      return () => ipcRenderer.removeListener("assistant.requestEvent", listener);
    },
    shell: {
      available: () => ipcRenderer.invoke("assistant.shell.available"),
      run: (request: unknown) => ipcRenderer.invoke("assistant.shell.run", request),
      cancel: (id: string) => ipcRenderer.invoke("assistant.shell.cancel", id)
    },
    acp: {
      listAgents: () => ipcRenderer.invoke("assistant.acp.listAgents"),
      testAgent: (request: unknown) => ipcRenderer.invoke("assistant.acp.testAgent", request),
      authenticate: (request: unknown) => ipcRenderer.invoke("assistant.acp.authenticate", request),
      submitAuthCode: (code: string) => ipcRenderer.invoke("assistant.acp.submitAuthCode", code),
      cancelAuthenticate: () => ipcRenderer.invoke("assistant.acp.cancelAuthenticate"),
      installAdapter: (preset: string) => ipcRenderer.invoke("assistant.acp.installAdapter", preset),
      uninstallAdapter: (preset: string) => ipcRenderer.invoke("assistant.acp.uninstallAdapter", preset),
      prepareSession: (request: unknown) => ipcRenderer.invoke("assistant.acp.prepareSession", request),
      setConfigOption: (request: unknown) => ipcRenderer.invoke("assistant.acp.setConfigOption", request),
      setMode: (request: unknown) => ipcRenderer.invoke("assistant.acp.setMode", request),
      startTurn: (request: unknown) => ipcRenderer.invoke("assistant.acp.startTurn", request),
      cancelTurn: (turnId: string) => ipcRenderer.invoke("assistant.acp.cancelTurn", turnId),
      resetSession: (sessionKey: string) => ipcRenderer.invoke("assistant.acp.resetSession", sessionKey),
      respondPermission: (requestId: string, response: unknown) =>
        ipcRenderer.invoke("assistant.acp.respondPermission", { requestId, response }),
      respondFsRead: (requestId: string, response: unknown) =>
        ipcRenderer.invoke("assistant.acp.respondFsRead", { requestId, response }),
      respondFsWrite: (requestId: string, response: unknown) =>
        ipcRenderer.invoke("assistant.acp.respondFsWrite", { requestId, response }),
      onEvent: (handler: (event: unknown) => void) => {
        const listener = (_event: unknown, payload: unknown) => handler(payload);
        ipcRenderer.on("assistant.acp.event", listener);
        return () => ipcRenderer.removeListener("assistant.acp.event", listener);
      }
    },
    history: {
      load: (key: string) => ipcRenderer.invoke("assistant.history.load", key),
      save: (key: string, json: string) => ipcRenderer.invoke("assistant.history.save", { key, json }),
      clear: (key: string) => ipcRenderer.invoke("assistant.history.clear", key)
    }
  },
  export: {
    pdf: (html: string, options: { suggestedName?: string; sourcePath?: string | null } = {}) =>
      ipcRenderer.invoke("export.pdf", {
        html,
        suggestedName: options.suggestedName,
        sourcePath: options.sourcePath
      }),
    docx: (bytes: Uint8Array, options: { suggestedName?: string; sourcePath?: string | null } = {}) =>
      ipcRenderer.invoke("export.docx", {
        bytes,
        suggestedName: options.suggestedName,
        sourcePath: options.sourcePath
      }),
    print: (
      html: string,
      options: {
        suggestedName?: string;
        pageWidthMicrons?: number;
        pageHeightMicrons?: number;
      } = {}
    ) => ipcRenderer.invoke("export.print", { html, ...options })
  },
  shell: {
    openExternal: (url: string) => ipcRenderer.invoke("shell.openExternal", url)
  }
};

contextBridge.exposeInMainWorld("mdword", Object.freeze(api));
