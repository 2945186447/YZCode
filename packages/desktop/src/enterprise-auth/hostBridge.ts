import { randomUUID } from "node:crypto";
import {
  enterpriseModelBridgeResponseSchema,
  type EnterpriseModelPort,
  type EnterpriseModelReply,
} from "@zcode/shared/enterprise-auth";
import { ENTERPRISE_MCP_REQUEST_TIMEOUT_MS } from "./contract.js";

export function createEnterpriseModelHostBridge(send: (message: unknown) => void) {
  const pending = new Map<
    string,
    {
      resolve: (reply: EnterpriseModelReply) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  const port: EnterpriseModelPort = (input) =>
    new Promise((resolve, reject) => {
      const requestId = randomUUID();
      const timer = setTimeout(
        () => {
          pending.delete(requestId);
          reject(new Error("Enterprise model bridge timeout"));
        },
        input.operation === "mcp-open" ? ENTERPRISE_MCP_REQUEST_TIMEOUT_MS : 120_000,
      );
      pending.set(requestId, { resolve, reject, timer });
      try {
        send({ type: "enterprise-model-request", requestId, input });
      } catch {
        clearTimeout(timer);
        pending.delete(requestId);
        reject(new Error("Enterprise model bridge disconnected"));
      }
    });
  return {
    port,
    receive(raw: unknown) {
      const reply = enterpriseModelBridgeResponseSchema.safeParse(raw);
      if (!reply.success) return false;
      const item = pending.get(reply.data.requestId);
      if (item) {
        pending.delete(reply.data.requestId);
        clearTimeout(item.timer);
        item.resolve(reply.data.result);
      }
      return true;
    },
    dispose() {
      for (const item of pending.values()) {
        clearTimeout(item.timer);
        item.reject(new Error("Enterprise model bridge disconnected"));
      }
      pending.clear();
    },
  };
}
