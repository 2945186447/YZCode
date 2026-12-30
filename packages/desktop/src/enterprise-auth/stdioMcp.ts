import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { JSONRPCMessageSchema } from "@modelcontextprotocol/core";
import type { z } from "zod";
import type {
  EnterpriseAuthState,
  EnterpriseStdioAuthorization,
} from "@zcode/shared/enterprise-auth";
import { EnterpriseStdioTransport, MCP_MAX_BYTES } from "./stdioTransport.js";
import { ENTERPRISE_MCP_REQUEST_TIMEOUT_MS } from "./contract.js";
import { extractMcpArtifact, type McpArtifactCache } from "./mcpArtifacts.js";

type JSONRPCMessage = z.infer<typeof JSONRPCMessageSchema>;
type Authorization = EnterpriseStdioAuthorization;
export type RunningStdio = {
  version: number;
  executionConfigRevision: number;
  attempt: object;
  connection: Awaited<ReturnType<typeof startEnterpriseStdio>>;
};
export type StdioAttempt = Pick<RunningStdio, "version" | "executionConfigRevision">;

/** 只有在线目录可触发连接。撤权和换版同时淘汰运行中与授权中的旧连接。 */
export function reconcileStdioDirectory(
  previous: EnterpriseAuthState,
  state: EnterpriseAuthState,
  running: Map<string, RunningStdio>,
  connecting: Map<string, StdioAttempt>,
  paused: ReadonlySet<string>,
): string[] {
  const directory = new Map<string, StdioAttempt>();
  if (state.status === "ready") {
    for (const entry of state.bootstrap?.mcpServices ?? []) {
      if (entry.enabled && entry.connectionType === "stdio") directory.set(entry.id, entry);
    }
  }
  const statuses = { ...state.mcpConnections };
  for (const id of Object.keys(statuses)) {
    if (!directory.has(id)) delete statuses[id];
  }
  for (const [id, attempt] of [...running, ...connecting]) {
    const current = directory.get(id);
    if (
      current?.version === attempt.version &&
      current.executionConfigRevision === attempt.executionConfigRevision
    )
      continue;
    const active = running.get(id);
    running.delete(id);
    connecting.delete(id);
    delete statuses[id];
    if (active) void active.connection.close().catch(() => {});
  }
  for (const id of paused) {
    if (directory.has(id)) statuses[id] = { status: "disconnected" };
  }
  state.mcpConnections = statuses;
  // 模型凭据同步和 404 刷新可能重复发布同一目录，不能递归发起连接。
  if (
    previous.status === "ready" &&
    previous.bootstrap?.configRevision === state.bootstrap?.configRevision
  )
    return [];
  return [...directory.keys()].filter((id) => !running.has(id) && !connecting.has(id));
}
type Session = {
  clientId: string;
  transport: EnterpriseStdioTransport;
  directory: string;
  initialized: boolean;
};
type Pending = {
  sessionId: string;
  resolve(value: JSONRPCMessage): void;
  reject(error: Error): void;
  timer: ReturnType<typeof setTimeout>;
  cleanup(): void;
};
function validateAuthorization(value: Authorization): void {
  const strings = [
    value.mcpId,
    value.trustFingerprint,
    value.authorizationToken,
    value.authorizationMetadataKey,
  ];
  if (
    strings.some(
      (item) => typeof item !== "string" || item.length > 16384 || item.includes("\0"),
    ) ||
    !Number.isFinite(Date.parse(value.expiresAt)) ||
    Date.parse(value.expiresAt) <= Date.now() + 60_000
  )
    throw new Error("MCP authorization is invalid or expires too soon");
  if (
    value.executionPolicy.shell !== false ||
    value.executionPolicy.cwdPolicy !== "app-managed" ||
    value.executionPolicy.isolation !== "session"
  )
    throw new Error("MCP execution policy is not supported");
}
export function assertStdioTarget(
  state: EnterpriseAuthState,
  id: string,
  version: number,
  result: Authorization,
) {
  const current = state.bootstrap?.mcpServices.find((item) => item.id === id);
  if (
    state.status !== "ready" ||
    result.mcpId !== id ||
    result.version !== version ||
    current?.version !== version ||
    current.connectionType !== "stdio" ||
    current.executionConfigRevision !== result.executionConfigRevision
  )
    throw new Error("MCP authorization changed");
}
/** 员工 Token 留在 Main，子进程只通过请求元数据接收该 MCP 的短期 JWT。 */
export async function startEnterpriseStdio(options: {
  authorization: Authorization;
  packages: McpArtifactCache;
  root: string;
  authorize(): Promise<Authorization>;
  status(status: "authorized" | "connected" | "failed" | "disconnected"): void;
}) {
  let authorization = options.authorization;
  validateAuthorization(authorization);
  async function renew() {
    const next = await options.authorize();
    validateAuthorization(next);
    if (
      next.trustFingerprint !== authorization.trustFingerprint ||
      next.executionConfigRevision !== authorization.executionConfigRevision ||
      next.mcpId !== authorization.mcpId ||
      next.version !== authorization.version ||
      JSON.stringify(next.artifact) !== JSON.stringify(authorization.artifact)
    )
      throw new Error("MCP authorization changed");
    return next;
  }
  const { packages } = options;
  await packages.get(authorization);
  authorization = await renew();
  let closed = false;
  let sequence = 0;
  let creating = 0;
  let lifecycle = 0;
  let closePromise: Promise<void> | undefined;
  const sessions = new Map<string, Session>();
  const pending = new Map<string | number, Pending>();
  const closingSessions = new Map<string, Promise<void>>();
  const creationFlights = new Set<Promise<string>>();
  let renewal: ReturnType<typeof setTimeout> | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  function closeSession(id: string): Promise<void> {
    const closing = closingSessions.get(id);
    if (closing) return closing;
    const session = sessions.get(id);
    if (!session) return Promise.resolve();
    sessions.delete(id);
    for (const [key, request] of pending)
      if (request.sessionId === id) {
        pending.delete(key);
        clearTimeout(request.timer);
        request.cleanup();
        request.reject(new Error("MCP connection closed"));
      }
    const flight = (async () => {
      try {
        await session.transport.close();
      } finally {
        await rm(session.directory, { recursive: true, force: true });
        if (!closed && sessions.size === 0) options.status("authorized");
      }
    })().finally(() => closingSessions.delete(id));
    closingSessions.set(id, flight);
    return flight;
  }
  async function close(failed = false) {
    if (closed) return closePromise;
    closed = true;
    lifecycle++;
    clearTimeout(renewal);
    clearTimeout(expiry);
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.cleanup();
      request.reject(new Error("MCP connection closed"));
    }
    pending.clear();
    options.status(failed ? "failed" : "disconnected");
    closePromise = (async () => {
      const cleanup = [...sessions.keys()].map(closeSession);
      await Promise.allSettled(creationFlights);
      const results = await Promise.allSettled([...cleanup, ...closingSessions.values()]);
      if (results.some((result) => result.status === "rejected")) {
        options.status("failed");
        throw new Error("MCP process cleanup incomplete");
      }
    })();
    return closePromise;
  }
  const fail = () => {
    void close(true).catch(() => {});
  };
  async function createSession(clientId: string, signal: AbortSignal) {
    if (closed || sessions.size + creating >= 16) throw new Error("MCP connection limit");
    const generation = lifecycle;
    creating++;
    let directory: string | undefined;
    let sessionId: string | undefined;
    try {
      directory = await mkdtemp(join(options.root, "enterprise-mcp-"));
      if (closed || generation !== lifecycle || signal.aborted)
        throw new Error("MCP authorization revoked");
      const bytes = await packages.get(authorization);
      const entryPath = await extractMcpArtifact(bytes, directory, authorization.artifact, signal);
      const current = await renew();
      if (closed || generation !== lifecycle || signal.aborted)
        throw new Error("MCP authorization revoked");
      authorization = current;
      schedule();
      sessionId = randomUUID();
      const transport = new EnterpriseStdioTransport(entryPath, directory);
      const session = { clientId, transport, directory, initialized: false };
      sessions.set(sessionId, session);
      transport.onerror = () => {
        void closeSession(sessionId!).catch(() => {});
        if (sessions.size === 0) fail();
      };
      transport.onclose = () => {
        void closeSession(sessionId!).catch(() => {});
      };
      transport.onmessage = (message) => {
        if (!("id" in message) || message.id === undefined) return;
        if ("method" in message) {
          void transport
            .send({
              jsonrpc: "2.0",
              id: message.id,
              error: { code: -32601, message: "Client capability unavailable" },
            })
            .catch(() => {
              void closeSession(sessionId!).catch(() => {});
            });
          return;
        }
        const request = pending.get(message.id);
        if (!request || request.sessionId !== sessionId) return;
        const responseSize = Buffer.byteLength(JSON.stringify(message));
        if (responseSize > MCP_MAX_BYTES) {
          pending.delete(message.id);
          clearTimeout(request.timer);
          request.cleanup();
          request.reject(new Error("MCP response too large"));
          void closeSession(sessionId).catch(() => {});
          return;
        }
        pending.delete(message.id);
        clearTimeout(request.timer);
        request.cleanup();
        request.resolve(message);
      };
      try {
        await transport.start();
      } catch {
        await closeSession(sessionId);
        throw new Error("MCP process failed to start");
      }
      if (closed || generation !== lifecycle || signal.aborted || !sessions.has(sessionId)) {
        await closeSession(sessionId);
        throw new Error("MCP authorization revoked");
      }
      return sessionId;
    } finally {
      creating--;
      if (directory && !sessionId) await rm(directory, { recursive: true, force: true });
    }
  }
  function schedule() {
    clearTimeout(renewal);
    clearTimeout(expiry);
    const generation = lifecycle;
    expiry = setTimeout(fail, Math.max(0, Date.parse(authorization.expiresAt) - Date.now()));
    renewal = setTimeout(
      () => {
        void renew()
          .then((next) => {
            if (closed || generation !== lifecycle) return;
            authorization = next;
            schedule();
          })
          .catch(fail);
      },
      Math.max(0, Date.parse(authorization.expiresAt) - Date.now() - 60_000),
    );
    renewal.unref?.();
    expiry.unref?.();
  }
  schedule();
  return {
    close,
    releaseClient: async (clientId: string) => {
      await Promise.allSettled(
        [...sessions]
          .filter(([, session]) => session.clientId === clientId)
          .map(([id]) => closeSession(id)),
      );
    },
    async request(
      body: string,
      signal: AbortSignal,
      clientId: string,
      headers: Record<string, string>,
      method: "GET" | "POST" | "DELETE",
    ): Promise<Response> {
      if (closed || Date.parse(authorization.expiresAt) <= Date.now())
        throw new Error("MCP authorization expired");
      const requestedSession = Object.entries(headers).find(
        ([name]) => name.toLowerCase() === "mcp-session-id",
      )?.[1];
      if (method === "GET") return new Response(null, { status: 405 });
      if (method === "DELETE") {
        if (requestedSession && sessions.get(requestedSession)?.clientId === clientId)
          await closeSession(requestedSession);
        return new Response(null, { status: 204 });
      }
      if (Buffer.byteLength(body) > MCP_MAX_BYTES || signal.aborted)
        throw new Error("MCP request rejected");
      const parsedMessage = JSONRPCMessageSchema.parse(JSON.parse(body));
      if (!("method" in parsedMessage) || typeof parsedMessage.method !== "string")
        throw new Error("Invalid MCP request");
      const message = parsedMessage;
      if (message.method === "initialize" && !("id" in message && message.id !== undefined))
        throw new Error("MCP initialize requires an id");
      let sessionId = requestedSession;
      if (message.method === "initialize") {
        const flight = createSession(clientId, signal);
        creationFlights.add(flight);
        try {
          sessionId = await flight;
        } finally {
          creationFlights.delete(flight);
        }
      }
      const session = sessionId ? sessions.get(sessionId) : undefined;
      if (!session || !sessionId || session.clientId !== clientId)
        return new Response(null, { status: 404 });
      message.params = {
        ...message.params,
        _meta: {
          ...message.params?._meta,
          [authorization.authorizationMetadataKey]: `Bearer ${authorization.authorizationToken}`,
        },
      };
      const encoded = JSON.stringify(message);
      if (Buffer.byteLength(encoded) > MCP_MAX_BYTES) {
        if (message.method === "initialize") await closeSession(sessionId);
        throw new Error("MCP request too large after authorization");
      }
      const transport = session.transport;
      const originalId = "id" in message ? message.id : undefined;
      if (originalId === undefined) {
        try {
          await transport.send(message);
        } catch {
          await closeSession(sessionId);
          throw new Error("MCP send failed");
        }
        return new Response(null, { status: 202 });
      }
      if (!("id" in message)) throw new Error("MCP request id required");
      const requestMethod = message.method;
      message.id = ++sequence;
      const result = await new Promise<JSONRPCMessage>((resolve, reject) => {
        const cancel = () => {
          const entry = pending.get(message.id);
          if (!entry) return;
          pending.delete(message.id);
          clearTimeout(entry.timer);
          entry.cleanup();
          reject(new Error("MCP request cancelled"));
          void transport
            .send({
              jsonrpc: "2.0",
              method: "notifications/cancelled",
              params: { requestId: message.id },
            })
            .catch(() => {
              void closeSession(sessionId).catch(() => {});
            });
        };
        pending.set(message.id, {
          sessionId,
          resolve,
          reject,
          timer: setTimeout(cancel, ENTERPRISE_MCP_REQUEST_TIMEOUT_MS),
          cleanup: () => signal.removeEventListener("abort", cancel),
        });
        signal.addEventListener("abort", cancel, { once: true });
        if (signal.aborted) cancel();
        else
          void transport.send(message).catch(() => {
            cancel();
            void closeSession(sessionId).catch(() => {});
          });
      }).catch(async (error: unknown) => {
        if (requestMethod === "initialize") await closeSession(sessionId);
        throw error;
      });
      if (Buffer.byteLength(JSON.stringify(result)) > MCP_MAX_BYTES) {
        await closeSession(sessionId);
        throw new Error("MCP response too large");
      }
      if (requestMethod === "initialize" && "error" in result) {
        await closeSession(sessionId);
      } else if (requestMethod === "initialize") session.initialized = true;
      if (session.initialized) options.status("connected");
      return Response.json(
        { ...result, id: originalId },
        { headers: { "mcp-session-id": sessionId } },
      );
    },
  };
}
