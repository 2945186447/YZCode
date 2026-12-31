import type { EnterpriseMcpService } from "@zcode/shared/enterprise-auth";
import { ENTERPRISE_MCP_REQUEST_TIMEOUT_MS } from "./contract.js";

const MAX_MCP_BYTES = 10 * 1024 * 1024;

async function readBody(response: Response): Promise<Buffer> {
  if (!response.body) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      total += part.value.byteLength;
      if (total > MAX_MCP_BYTES) throw new Error("Enterprise MCP response too large");
      chunks.push(part.value);
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks);
}

function protocolError(body: Buffer, token: string): string {
  const fallback = { error: { message: "Enterprise MCP request denied or unavailable" } };
  try {
    const value = JSON.parse(body.toString("utf8"));
    if (
      value?.jsonrpc !== "2.0" ||
      !Number.isSafeInteger(value.error?.code) ||
      typeof value.error?.message !== "string" ||
      !(value.id === null || typeof value.id === "string" || typeof value.id === "number")
    )
      return JSON.stringify(fallback);
    // 网关错误只转发协议身份与错误摘要，data 可能包含上游上下文或秘密。
    const message = value.error.message
      .split(token)
      .join("[redacted]")
      .replace(/Bearer\s+[^\s"']+/gi, "Bearer [redacted]")
      .slice(0, 2048);
    return JSON.stringify({
      jsonrpc: "2.0",
      id: value.id,
      error: { code: value.error.code, message },
    });
  } catch {
    return JSON.stringify(fallback);
  }
}
export interface EnterpriseHttpMcpRequest {
  method: "GET" | "POST" | "DELETE";
  body?: string;
  headers: Record<string, string>;
  signal: AbortSignal;
}

export async function openEnterpriseHttpMcpRequest(options: {
  baseUrl: string;
  desktopVersion: string;
  token: string;
  entry: Extract<EnterpriseMcpService, { connectionType: "http" }>;
  input: EnterpriseHttpMcpRequest;
  fetch: typeof fetch;
  isCurrent(): boolean;
  onUnauthorized(): Promise<void>;
  onUnavailable(status: number): Promise<void>;
  onTransportFailure(): void;
}): Promise<Response> {
  const { entry, input } = options;
  if (Buffer.byteLength(input.body ?? "") > MAX_MCP_BYTES)
    throw new Error("Enterprise MCP request too large");
  const gatewayUrl = new URL(entry.gatewayUrl);
  const apiUrl = new URL(options.baseUrl);
  if (
    gatewayUrl.username ||
    gatewayUrl.password ||
    gatewayUrl.search ||
    gatewayUrl.hash ||
    (gatewayUrl.protocol !== "https:" &&
      !(apiUrl.protocol === "http:" && gatewayUrl.origin === apiUrl.origin))
  )
    throw new Error("Enterprise MCP gateway URL is invalid");
  const headers = new Headers({
    Authorization: `Bearer ${options.token}`,
    "X-YZCode-Desktop-Version": options.desktopVersion,
  });
  for (const [name, value] of Object.entries(input.headers))
    if (
      [
        "accept",
        "content-type",
        "mcp-session-id",
        "mcp-protocol-version",
        "last-event-id",
      ].includes(name.toLowerCase())
    )
      headers.set(name, value);
  try {
    const response = await options.fetch(gatewayUrl, {
      method: input.method,
      headers,
      body: input.method === "POST" ? input.body : undefined,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.any([
        input.signal,
        AbortSignal.timeout(ENTERPRISE_MCP_REQUEST_TIMEOUT_MS),
      ]),
    });
    if (!options.isCurrent()) {
      await response.body?.cancel();
      throw new Error("Enterprise MCP session changed");
    }
    if (response.status === 401) {
      await response.body?.cancel();
      await options.onUnauthorized();
      throw new Error("Enterprise session expired");
    }
    if (!response.ok) {
      if ([403, 404, 409, 503].includes(response.status))
        await options.onUnavailable(response.status);
      const body = await readBody(response);
      if (!options.isCurrent()) throw new Error("Enterprise MCP session changed");
      return new Response(protocolError(body, options.token), {
        status: response.status,
        headers: {
          "content-type": "application/json",
          ...(response.headers.has("retry-after")
            ? { "retry-after": response.headers.get("retry-after")! }
            : {}),
        },
      });
    }
    if (!response.body) return response;
    const body = await readBody(response);
    if (!options.isCurrent()) throw new Error("Enterprise MCP session changed");
    return new Response(Uint8Array.from(body), {
      status: response.status,
      headers: response.headers,
    });
  } catch (error) {
    if (
      !input.signal.aborted &&
      !(error instanceof Error && error.message === "Enterprise session expired")
    )
      options.onTransportFailure();
    throw error;
  }
}
