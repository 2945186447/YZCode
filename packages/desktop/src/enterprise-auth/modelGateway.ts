import {
  enterpriseModelBridgeRequestSchema,
  type EnterpriseModelOperation,
  type EnterpriseModelReply,
} from "@zcode/shared/enterprise-auth";
import type { EnterpriseSession } from "./session.js";
import { ENTERPRISE_MCP_REQUEST_TIMEOUT_MS } from "./contract.js";
import { randomUUID } from "node:crypto";

/** 每个可信 Host 的有界拉取桥；句柄不能跨 Host 使用。 */
export function createEnterpriseModelGateway(owner: EnterpriseSession) {
  const clientId = randomUUID();
  const streams = new Map<
    string,
    {
      controller: AbortController;
      reader: ReadableStreamDefaultReader<Uint8Array>;
      pending: Uint8Array;
      reading: boolean;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  const close = async (handle: string) => {
    opening.get(handle)?.abort();
    const stream = streams.get(handle);
    if (!stream) return;
    streams.delete(handle);
    clearTimeout(stream.timer);
    stream.controller.abort();
    await stream.reader.cancel().catch(() => {});
  };
  const arm = (handle: string) => setTimeout(() => void close(handle), 120_000);
  let disposed = false;
  const opening = new Map<string, AbortController>();
  let employeeId = owner.getModelSnapshot()?.employeeId;
  let generation = owner.getModelSnapshot()?.state.generation;
  const unsubscribe = owner.subscribe((state) => {
    const nextEmployee = state.bootstrap?.employee.id;
    const nextGeneration = state.models?.generation;
    if (
      state.status !== "ready" ||
      (employeeId && nextEmployee !== employeeId) ||
      generation !== nextGeneration
    ) {
      for (const controller of opening.values()) controller.abort();
      for (const handle of streams.keys()) void close(handle);
    }
    employeeId = nextEmployee;
    generation = nextGeneration;
  });
  async function execute(input: EnterpriseModelOperation): Promise<EnterpriseModelReply> {
    if (disposed) throw new Error("Host disposed");
    switch (input.operation) {
      case "snapshot":
        await owner.getState();
        {
          const snapshot = owner.getModelSnapshot();
          return {
            kind: "snapshot",
            snapshot: snapshot
              ? {
                  ...snapshot,
                  models: [...snapshot.models],
                  availableMcpServiceIds: snapshot.availableMcpServiceIds
                    ? [...snapshot.availableMcpServiceIds]
                    : undefined,
                }
              : null,
          };
        }
      case "cancel":
        await close(input.handle);
        return { kind: "cancelled" };
      case "mcp-open":
      case "open": {
        if (streams.size + opening.size >= 16) throw new Error("Request limit");
        if (streams.has(input.handle) || opening.has(input.handle))
          throw new Error("Duplicate model handle");
        const controller = new AbortController();
        opening.set(input.handle, controller);
        const deadline = setTimeout(
          () => controller.abort(),
          input.operation === "mcp-open" ? ENTERPRISE_MCP_REQUEST_TIMEOUT_MS : 120_000,
        );
        try {
          const response =
            input.operation === "mcp-open"
              ? await owner.openMcpRequest({ ...input, clientId, signal: controller.signal })
              : await owner.openModelRequest({ ...input, signal: controller.signal });
          if (disposed || controller.signal.aborted) {
            await response.body?.cancel();
            throw new Error("Host disposed");
          }
          const handle = input.handle;
          const reader = (
            response.body ??
            new ReadableStream<Uint8Array>({
              start(target) {
                target.close();
              },
            })
          ).getReader();
          streams.set(handle, {
            controller,
            reader,
            pending: new Uint8Array(),
            reading: false,
            timer: arm(handle),
          });
          return {
            kind: "opened",
            handle,
            status: response.status,
            contentType: response.headers.get("content-type") ?? "application/json",
            headers: Object.fromEntries(
              ["mcp-session-id", "mcp-protocol-version", "retry-after"].flatMap((name) => {
                const value = response.headers.get(name);
                return value ? [[name, value]] : [];
              }),
            ),
          };
        } finally {
          clearTimeout(deadline);
          opening.delete(input.handle);
        }
      }
      case "read": {
        const stream = streams.get(input.handle);
        if (!stream || stream.reading) throw new Error("Invalid model stream");
        stream.reading = true;
        clearTimeout(stream.timer);
        stream.timer = arm(input.handle);
        try {
          if (!stream.pending.length) {
            const part = await stream.reader.read();
            if (part.done) {
              await close(input.handle);
              return { kind: "chunk", bytes: [], done: true };
            }
            stream.pending = part.value;
          }
          const chunk = stream.pending.subarray(0, 65536);
          stream.pending = stream.pending.subarray(chunk.length);
          return { kind: "chunk", bytes: Array.from(chunk), done: false };
        } finally {
          stream.reading = false;
        }
      }
    }
  }
  return {
    receive(raw: unknown, send: (reply: unknown) => void): boolean {
      const request = enterpriseModelBridgeRequestSchema.safeParse(raw);
      if (!request.success) return false;
      void execute(request.data.input)
        .catch(
          (): EnterpriseModelReply => ({
            kind: "error",
            message: "Enterprise model transport unavailable",
          }),
        )
        .then((result) => {
          if (!disposed)
            send({ type: "enterprise-model-response", requestId: request.data.requestId, result });
        })
        .catch(() => {});
      return true;
    },
    dispose() {
      disposed = true;
      owner.releaseMcpClient(clientId);
      unsubscribe();
      for (const controller of opening.values()) controller.abort();
      for (const handle of streams.keys()) void close(handle);
    },
  };
}
