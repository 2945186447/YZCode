import { app, BrowserWindow, ipcMain } from "electron";
import { z } from "zod";
import { ZCODE_VERSION } from "@zcode/shared";
import { hostname, platform } from "node:os";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { EnterpriseAuthChannels, enterpriseLoginSchema } from "@zcode/shared/enterprise-auth";
import { EnterpriseSession } from "./session.js";
import type { EnterpriseSessionOptions } from "./contract.js";
import { createEnterpriseStorage } from "./storage.js";
import { createEnterpriseModelGateway } from "./modelGateway.js";
let activeOwner: EnterpriseSession | undefined;
export function bindEnterpriseModelGateway(child: {
  on(event: "message", listener: (message: unknown) => void): unknown;
  once(event: "exit", listener: () => void): unknown;
  postMessage(message: unknown): unknown;
}): void {
  if (!activeOwner) throw new Error("Enterprise session not registered");
  const gateway = createEnterpriseModelGateway(activeOwner);
  child.on("message", (message) => gateway.receive(message, (reply) => child.postMessage(reply)));
  child.once("exit", () => gateway.dispose());
}

declare const __ZCODE_ENTERPRISE_CONFIG__: Pick<
  EnterpriseSessionOptions,
  "baseUrl" | "timeoutMs" | "pollMs" | "retryMs"
>;
/** 构建期固定企业地址，开发和正式包均支持内网 HTTP 与 HTTPS。 */
export function getEnterpriseApiOrigin(): string {
  if (typeof __ZCODE_ENTERPRISE_CONFIG__ === "undefined")
    throw new Error("Missing enterprise API build configuration");
  const url = new URL(__ZCODE_ENTERPRISE_CONFIG__.baseUrl);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    (url.protocol !== "https:" && url.protocol !== "http:")
  ) {
    throw new Error("Invalid enterprise API build configuration");
  }
  return url.origin;
}

export function registerEnterpriseAuth(): void {
  const baseUrl = getEnterpriseApiOrigin();
  const owner = new EnterpriseSession({
    ...__ZCODE_ENTERPRISE_CONFIG__,
    baseUrl,
    storage: createEnterpriseStorage(baseUrl, app.getPath("userData")),
    stdio: {
      root: app.getPath("temp"),
      artifactCacheRoot: resolve(app.getPath("userData"), "enterprise-mcp-packages"),
    },
    device: {
      deviceName: hostname(),
      platform: platform() === "win32" ? "Windows" : platform() === "darwin" ? "macOS" : "Linux",
      desktopVersion: ZCODE_VERSION || app.getVersion(),
    },
  });
  activeOwner = owner;
  const isTrustedRenderer = (rawUrl: string): boolean => {
    try {
      const source = new URL(rawUrl);
      const appRendererDirectory = resolve(import.meta.dirname, "../renderer") + sep;
      const developmentOrigin = process.env.ELECTRON_RENDERER_URL || "http://localhost:5174";
      return app.isPackaged
        ? source.protocol === "file:" && fileURLToPath(source).startsWith(appRendererDirectory)
        : source.origin === new URL(developmentOrigin).origin;
    } catch {
      return false;
    }
  };
  // 只允许本应用窗口的顶层 Renderer；内嵌网站、子 frame 和扩展不能调用认证 IPC。
  const allow = (event: Electron.IpcMainInvokeEvent) => {
    if (
      !BrowserWindow.fromWebContents(event.sender) ||
      event.senderFrame !== event.sender.mainFrame
    ) {
      throw new Error("Enterprise authentication IPC denied");
    }
    if (!isTrustedRenderer(event.sender.mainFrame.url))
      throw new Error("Enterprise authentication IPC origin denied");
  };
  ipcMain.handle(EnterpriseAuthChannels.state, (event) => {
    allow(event);
    return owner.getState();
  });
  ipcMain.handle(EnterpriseAuthChannels.login, (event, input: unknown) => {
    allow(event);
    return owner.login(enterpriseLoginSchema.parse(input));
  });
  ipcMain.handle(EnterpriseAuthChannels.logout, (event) => {
    allow(event);
    return owner.logout();
  });
  ipcMain.handle(EnterpriseAuthChannels.retry, (event) => {
    allow(event);
    return owner.retry();
  });
  ipcMain.handle(EnterpriseAuthChannels.connectMcp, (event, id: unknown) => {
    allow(event);
    return owner.connectMcp(z.string().uuid().parse(id));
  });
  ipcMain.handle(EnterpriseAuthChannels.disconnectMcp, (event, id: unknown) => {
    allow(event);
    return owner.disconnectMcp(z.string().uuid().parse(id));
  });
  owner.subscribe((state) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed() && isTrustedRenderer(win.webContents.getURL())) {
        win.webContents.send(EnterpriseAuthChannels.changed, state);
      }
    }
  });
  app.once("before-quit", () => owner.dispose());
}
