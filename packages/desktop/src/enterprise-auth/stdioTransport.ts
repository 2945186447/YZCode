import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { JSONRPCMessageSchema } from "@modelcontextprotocol/core";
import { getDefaultEnvironment } from "@modelcontextprotocol/client/stdio";
import {
  captureProcessTreeSnapshotAsync,
  shouldSpawnInDetachedProcessGroup,
  terminateProcessTreeAndWait,
} from "@zcode/services/process/processTreeTerminator";
import type { EnterpriseStdioAuthorization } from "@zcode/shared/enterprise-auth";
import type { z } from "zod";

type Message = z.infer<typeof JSONRPCMessageSchema>;
export const MCP_MAX_BYTES = 10 * 1024 * 1024;

/** Main 持有进程句柄；SDK 的普通 close 只回收 root，无法保证后代随撤权退出。 */
export class EnterpriseStdioTransport {
  onmessage?: (message: Message) => void;
  onerror?: () => void;
  onclose?: () => void;
  private child?: ChildProcessWithoutNullStreams;
  private closing?: Promise<void>;
  private buffer = Buffer.alloc(0);
  private startedAt = 0;
  private exitedAt?: number;
  constructor(
    private readonly connection: EnterpriseStdioAuthorization["connection"],
    private readonly cwd: string,
  ) {}
  async start(): Promise<void> {
    if (this.child || this.closing) throw new Error("MCP process already started");
    if (process.platform === "win32" && /\.(?:cmd|bat)$/i.test(this.connection.command))
      throw new Error("MCP requires a native executable");
    this.startedAt = Date.now();
    const child = spawn(this.connection.command, this.connection.args, {
      cwd: this.cwd,
      env: { ...getDefaultEnvironment(), ...this.connection.env },
      shell: false,
      windowsHide: true,
      detached: shouldSpawnInDetachedProcessGroup(),
      stdio: "pipe",
    });
    this.child = child;
    child.stderr.resume(); // 秘密可能出现在服务端 stderr；不转发、不落日志。
    child.once("exit", () => {
      this.exitedAt = Date.now();
      this.onclose?.();
    });
    child.on("error", () => this.onerror?.());
    child.stdin.on("error", () => this.onerror?.());
    child.stdout.on("error", () => this.onerror?.());
    child.stdout.on("data", (chunk: Buffer) => this.receive(chunk));
    await new Promise<void>((resolve, reject) => {
      const failed = () => {
        child.off("spawn", started);
        reject(new Error("MCP process failed to start"));
      };
      const started = () => {
        child.off("error", failed);
        resolve();
      };
      child.once("error", failed);
      child.once("spawn", started);
    });
  }
  private receive(chunk: Buffer): void {
    if (this.closing) return;
    // 逐行检查完整消息，不能仅依赖当前读缓冲大小（一次 chunk 可含多条响应）。
    let offset = 0;
    while (offset < chunk.length) {
      const newline = chunk.indexOf(10, offset);
      const end = newline < 0 ? chunk.length : newline;
      if (this.buffer.length + end - offset > MCP_MAX_BYTES) {
        this.onerror?.();
        return;
      }
      this.buffer = Buffer.concat([this.buffer, chunk.subarray(offset, end)]);
      if (newline < 0) return;
      const line = this.buffer;
      this.buffer = Buffer.alloc(0);
      offset = newline + 1;
      try {
        const parsed = JSONRPCMessageSchema.parse(JSON.parse(line.toString("utf8")));
        this.onmessage?.(parsed);
      } catch {
        this.onerror?.();
        return;
      }
      if (this.closing) return;
    }
  }
  async send(message: Message): Promise<void> {
    const body = JSON.stringify(message);
    if (Buffer.byteLength(body) > MCP_MAX_BYTES) throw new Error("MCP request too large");
    const child = this.child;
    if (this.closing || !child || child.exitCode !== null || child.signalCode !== null)
      throw new Error("MCP process unavailable");
    await new Promise<void>((resolve, reject) => {
      child.stdin.write(`${body}\n`, (error) =>
        error ? reject(new Error("MCP send failed")) : resolve(),
      );
    });
  }
  close(): Promise<void> {
    return (this.closing ??= this.closeProcess());
  }
  private async closeProcess(): Promise<void> {
    const child = this.child;
    if (!child?.pid) return;
    const options = {
      ownedProcessStartedAtMs: this.startedAt,
      resolveOwnedProcessExitedAtMs: () => this.exitedAt,
      ...(process.platform === "win32" ? { windowsCleanupDeadlineAtMs: Date.now() + 8_000 } : {}),
    };
    // EOF 可能让 root 先于后代退出；必须在发 EOF 前固定身份快照。
    const snapshot = await captureProcessTreeSnapshotAsync(child, options);
    child.stdin.end();
    const result = await terminateProcessTreeAndWait(child, {
      ...options,
      snapshot,
      ...(process.platform === "win32" ? {} : { ownedProcessGroupId: child.pid }),
    });
    child.stdin.destroy();
    child.stdout.destroy();
    child.stderr.destroy();
    this.buffer = Buffer.alloc(0);
    if (result.remainingPids.length) throw new Error("MCP process cleanup incomplete");
  }
}
