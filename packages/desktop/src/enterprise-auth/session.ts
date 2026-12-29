import { z } from "zod";
import {
  enterpriseBootstrapSchema,
  enterpriseEmployeeSchema,
  enterpriseLoginSchema,
  modelCredentialsSchema,
  stdioAuthorizationSchema,
  type EnterpriseStdioAuthorization,
  type EnterpriseMcpService,
  type EnterpriseModelState,
  type EnterpriseModelSnapshot,
  type EnterpriseAuthState,
  type EnterpriseLogin,
} from "@zcode/shared/enterprise-auth";
import { startEnterpriseStdio } from "./stdioMcp.js";
import { openEnterpriseHttpMcpRequest } from "./httpMcp.js";
import { EnterpriseApiTransport, RequestFailure } from "./transport.js";

import type { EnterpriseSessionOptions } from "./contract.js";
export type { EnterpriseSessionStorage } from "./contract.js";
const loginResponse = z.object({
  tokenType: z.literal("Bearer"),
  accessToken: z.string().min(1).max(16384),
  employee: enterpriseEmployeeSchema,
});

/** 唯一会话 owner：命令串行、epoch 撤销迟到结果，Token 永不进入状态投影。 */
export class EnterpriseSession {
  private readonly stdio = new Map<
    string,
    {
      version: number;
      executionConfigRevision: number;
      attempt: object;
      connection: Awaited<ReturnType<typeof startEnterpriseStdio>>;
    }
  >();
  private readonly connecting = new Map<string, object>();
  private readonly recovering = new Set<string>();
  private state: EnterpriseAuthState = {
    revision: 0,
    status: "loading",
    bootstrap: null,
    error: null,
    syncedAt: null,
  };
  private epoch = 0;
  private initialized = false;
  private token: string | null = null;
  private employeeId: string | null = null;
  private pending: Promise<unknown> = Promise.resolve();
  private readonly api: EnterpriseApiTransport;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly listeners = new Set<(state: EnterpriseAuthState) => void>();
  private generation = 0;
  private modelCredential: { apiKey: string; baseUrl: string; configRevision: number } | null =
    null;
  private readonly modelRequests = new Set<AbortController>();
  private modelRefresh: Promise<void> | undefined;
  constructor(private readonly options: EnterpriseSessionOptions) {
    this.api = new EnterpriseApiTransport({
      baseUrl: options.baseUrl,
      desktopVersion: options.device.desktopVersion,
      fetch: options.fetch,
    });
  }

  subscribe(listener: (state: EnterpriseAuthState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  private publish(patch: Partial<EnterpriseAuthState>): EnterpriseAuthState {
    this.state = { ...this.state, ...patch, revision: this.state.revision + 1 };
    for (const [id, running] of this.stdio) {
      const entry = this.state.bootstrap?.mcpServices.find((item) => item.id === id);
      if (
        this.state.status !== "ready" ||
        !entry ||
        entry.connectionType !== "stdio" ||
        entry.version !== running.version ||
        entry.executionConfigRevision !== running.executionConfigRevision
      ) {
        this.stdio.delete(id);
        void running.connection.close().catch(() => {});
      }
    }
    for (const listener of this.listeners) listener(this.state);
    return this.state;
  }
  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.pending.then(operation, operation);
    this.pending = result.catch(() => undefined);
    return result;
  }
  private cancel(): number {
    this.api.cancel();
    clearTimeout(this.timer);
    this.revokeModels();
    for (const running of this.stdio.values()) void running.connection.close().catch(() => {});
    this.stdio.clear();
    this.connecting.clear();
    this.recovering.clear();
    return ++this.epoch;
  }
  private revokeModels(): void {
    this.generation++;
    this.modelCredential = null;
    for (const request of this.modelRequests) request.abort();
    this.modelRequests.clear();
  }
  private modelState(
    status: EnterpriseModelState["status"],
    error?: RequestFailure,
  ): EnterpriseModelState {
    return {
      status,
      generation: this.generation,
      configRevision: this.modelCredential?.configRevision ?? null,
      errorCode: error?.errorCode ?? null,
    };
  }
  private assertCurrent(epoch: number): void {
    if (epoch !== this.epoch) throw new RequestFailure(0);
  }
  private request(path: string, token: string | null, body?: unknown): Promise<unknown> {
    return this.api.request(path, token, body);
  }
  private schedule(failed: boolean): void {
    clearTimeout(this.timer);
    if (!this.token) return;
    this.timer = setTimeout(
      () => {
        void this.retry();
      },
      failed ? 30_000 : (this.options.pollMs ?? 300_000),
    );
    this.timer.unref?.();
  }
  private async invalidate(): Promise<void> {
    this.cancel();
    const employeeId = this.employeeId;
    // 删除失败不能谎报已退出；Token 在安全库确认删除后才发布 signed-out。
    await this.options.storage.clearSession();
    if (employeeId) await this.options.storage.clearModelCredential(employeeId);
    this.token = null;
    this.employeeId = null;
    clearTimeout(this.timer);
    this.publish({
      status: "signed-out",
      bootstrap: null,
      syncedAt: null,
      error: null,
      models: this.modelState("unavailable"),
      mcpConnections: {},
    });
    await this.options.storage.clearCache().catch(() => {
      this.publish({ error: "已退出，配置缓存清理失败，请重试。" });
    });
  }
  private async synchronize(
    epoch: number,
    checkVersion: boolean,
    forceBootstrap = false,
  ): Promise<void> {
    const token = this.token;
    if (!token) return;
    try {
      if (
        checkVersion &&
        !forceBootstrap &&
        this.state.status === "ready" &&
        this.state.bootstrap
      ) {
        const version = z
          .object({ configRevision: z.number().int().nonnegative().safe() })
          .parse(await this.request("config/version", token));
        this.assertCurrent(epoch);
        if (version.configRevision === this.state.bootstrap.configRevision) {
          if (this.state.models?.status !== "ready") await this.synchronizeModels(epoch);
          this.schedule(
            this.state.models?.status !== "ready" && this.state.models?.status !== "empty-catalog",
          );
          return;
        }
      }
      const me = z
        .object({ employee: enterpriseEmployeeSchema })
        .parse(await this.request("auth/me", token));
      this.assertCurrent(epoch);
      if (me.employee.id !== this.employeeId) {
        throw new RequestFailure(401);
      }
      const bootstrap = enterpriseBootstrapSchema.parse(await this.request("bootstrap", token));
      this.assertCurrent(epoch);
      if (bootstrap.employee.id !== this.employeeId) throw new RequestFailure(401);
      if (this.state.bootstrap && bootstrap.configRevision < this.state.bootstrap.configRevision) {
        throw new RequestFailure(500);
      }
      const syncedAt = new Date().toISOString();
      if (this.state.bootstrap?.configRevision !== bootstrap.configRevision) this.revokeModels();
      await this.options.storage.saveCache(bootstrap, syncedAt);
      this.assertCurrent(epoch);
      this.publish({
        status: "ready",
        bootstrap,
        syncedAt,
        error: null,
        models: this.modelState("syncing"),
      });
      await this.synchronizeModels(epoch);
      this.schedule(
        this.state.models?.status !== "ready" && this.state.models?.status !== "empty-catalog",
      );
    } catch (error) {
      if (epoch !== this.epoch) return;
      if (error instanceof RequestFailure && error.status === 401) {
        await this.invalidate();
        return;
      }
      this.revokeModels();
      const hasUsableBootstrap = this.state.bootstrap !== null;
      this.publish({
        models: this.modelState("offline", error instanceof RequestFailure ? error : undefined),
        status: hasUsableBootstrap ? "offline" : "unavailable",
        error:
          error instanceof z.ZodError
            ? "企业配置校验失败，请管理员检查发布配置。"
            : hasUsableBootstrap
              ? "企业服务暂时不可用，已保留上次有效配置。"
              : "企业服务暂时不可用，尚无可用配置。请检查网络后重试。",
      });
      this.schedule(true);
    }
  }
  private async synchronizeModels(epoch: number): Promise<void> {
    const token = this.token;
    const bootstrap = this.state.bootstrap;
    if (!token || !bootstrap) return;
    const previousCredential = this.modelCredential;
    this.modelCredential = null;
    this.publish({ models: this.modelState("syncing") });
    try {
      let candidate = bootstrap;
      for (let attempt = 0; attempt < 3; attempt++) {
        if (!candidate.modelCapabilities.length) {
          this.assertCurrent(epoch);
          const syncedAt = new Date().toISOString();
          await this.options.storage.saveCache(candidate, syncedAt);
          this.assertCurrent(epoch);
          if (this.state.bootstrap?.configRevision !== candidate.configRevision)
            this.revokeModels();
          this.publish({
            bootstrap: candidate,
            syncedAt,
            models: this.modelState("empty-catalog"),
          });
          return;
        }
        const credential = modelCredentialsSchema.parse(
          await this.request("model-credentials", token),
        );
        this.assertCurrent(epoch);
        if (candidate.configRevision === credential.configRevision) {
          const endpoint = new URL(credential.baseUrl);
          if (
            !["http:", "https:"].includes(endpoint.protocol) ||
            endpoint.username ||
            endpoint.password ||
            endpoint.search ||
            endpoint.hash
          )
            throw new RequestFailure(503, "MODEL_CONFIG_INVALID");
          await this.options.storage.saveModelCredential(candidate.employee.id, credential);
          this.assertCurrent(epoch);
          const syncedAt = new Date().toISOString();
          await this.options.storage.saveCache(candidate, syncedAt);
          this.assertCurrent(epoch);
          if (
            previousCredential?.configRevision !== credential.configRevision ||
            this.state.bootstrap?.configRevision !== candidate.configRevision
          )
            this.revokeModels();
          this.modelCredential = credential;
          this.publish({ bootstrap: candidate, syncedAt, models: this.modelState("ready") });
          return;
        }
        const next = enterpriseBootstrapSchema.parse(await this.request("bootstrap", token));
        this.assertCurrent(epoch);
        if (next.employee.id !== this.employeeId) throw new RequestFailure(401);
        if (next.configRevision < candidate.configRevision)
          throw new RequestFailure(503, "MODEL_CONFIG_INVALID");
        candidate = next;
      }
      throw new RequestFailure(503, "MODEL_KEY_SYNC_PENDING");
    } catch (error) {
      if (epoch !== this.epoch) return;
      this.revokeModels();
      if (error instanceof RequestFailure && error.status === 401) {
        await this.invalidate();
        return;
      }
      const failure = error instanceof RequestFailure ? error : undefined;
      const status =
        failure?.errorCode === "MODEL_KEY_NOT_ASSIGNED"
          ? "not-configured"
          : failure?.errorCode === "MODEL_KEY_SYNC_PENDING"
            ? "syncing"
            : failure?.errorCode === "MODEL_CONFIG_INVALID"
              ? "invalid-config"
              : "unavailable";
      this.publish({ models: this.modelState(status, failure) });
      this.schedule(true);
    }
  }
  /** 仅 Main 内部消费；投影不含 endpoint 或 Key。 */
  getModelSnapshot(): EnterpriseModelSnapshot | null {
    const bootstrap = this.state.bootstrap;
    if (!bootstrap) return null;
    return {
      employeeId: bootstrap.employee.id,
      models: bootstrap.modelCapabilities,
      state: this.state.models ?? this.modelState("unavailable"),
      resources: bootstrap,
      resourcesReady: this.state.status === "ready",
    };
  }
  /** 员工 Token 只在 Main 注入 MCP 网关请求；不经 IPC 返回身份头。 */
  private async authorizeStdio(id: string, version: number): Promise<EnterpriseStdioAuthorization> {
    const device = this.options.stdio;
    const epoch = this.epoch;
    if (!device || !this.token || this.state.status !== "ready")
      throw new Error("MCP authorization unavailable");
    let result: EnterpriseStdioAuthorization;
    try {
      result = stdioAuthorizationSchema.parse(
        await this.request(`mcp-services/${id}/connection-authorization`, this.token, {
          expectedVersion: version,
          platform: device.platform,
          arch: device.arch,
        }),
      );
    } catch (error) {
      if (!(error instanceof RequestFailure && [404, 409].includes(error.status)))
        await this.handleMcpFailure(error, epoch);
      throw error;
    }
    this.assertCurrent(epoch);
    const current = this.state.bootstrap?.mcpServices.find((item) => item.id === id);
    if (
      this.state.status !== "ready" ||
      result.mcpId !== id ||
      result.version !== version ||
      result.platform !== device.platform ||
      result.arch !== device.arch ||
      current?.version !== version ||
      current.connectionType !== "stdio" ||
      current.executionConfigRevision !== result.executionConfigRevision
    )
      throw new Error("MCP authorization changed");
    return result;
  }
  private async handleMcpFailure(error: unknown, epoch: number, id?: string): Promise<void> {
    if (epoch !== this.epoch) return;
    if (error instanceof RequestFailure && error.status === 401) {
      this.cancel();
      await this.enqueue(() => this.invalidate());
    } else if (error instanceof RequestFailure) {
      if (id && [403, 404].includes(error.status)) await this.disconnectMcp(id);
      if (error.status === 409 && id) void this.recoverMcp(id, epoch).catch(() => {});
      else if (error.status === 404 || error.status === 409) void this.refreshBootstrap();
      if (error.status === 503) this.schedule(true);
    }
  }
  private async recoverMcp(id: string, epoch: number): Promise<void> {
    if (epoch !== this.epoch || this.recovering.has(id)) return;
    this.recovering.add(id);
    try {
      await this.disconnectMcp(id);
      if (epoch !== this.epoch) return;
      await this.refreshBootstrap();
      if (epoch === this.epoch) await this.connectMcp(id);
    } finally {
      this.recovering.delete(id);
    }
  }
  async connectMcp(id: string): Promise<EnterpriseAuthState> {
    if (this.connecting.has(id) || this.stdio.has(id)) return this.state;
    const entry = this.state.bootstrap?.mcpServices.find((item) => item.id === id);
    const device = this.options.stdio;
    if (!entry || entry.connectionType !== "stdio" || !device || this.state.status !== "ready")
      return this.state;
    if (
      !entry.platformTargets.some(
        (target) => target.platform === device.platform && target.arch === device.arch,
      )
    )
      return this.publish({
        mcpConnections: {
          ...this.state.mcpConnections,
          [id]: { status: "failed", message: "当前设备平台或架构不受支持，请联系管理员。" },
        },
      });
    const attempt = {};
    this.connecting.set(id, attempt);
    const epoch = this.epoch;
    this.publish({
      mcpConnections: { ...this.state.mcpConnections, [id]: { status: "connecting" } },
    });
    let authorization: EnterpriseStdioAuthorization | undefined;
    let conflict = false;
    try {
      authorization = await this.authorizeStdio(id, entry.version);
      const config = authorization;
      const connection = await startEnterpriseStdio({
        authorization,
        root: device.root,
        authorize: () =>
          this.authorizeStdio(id, entry.version).catch(async (error: unknown) => {
            await this.handleMcpFailure(error, epoch, id);
            throw error;
          }),
        trust: async (input) => {
          const trusted = await device.trust(input);
          this.assertCurrent(epoch);
          return trusted && this.connecting.get(id) === attempt;
        },
        status: (status) => {
          if (
            epoch !== this.epoch ||
            (this.connecting.get(id) !== attempt && this.stdio.get(id)?.attempt !== attempt)
          )
            return;
          if (this.state.mcpConnections?.[id]?.status !== status)
            this.publish({ mcpConnections: { ...this.state.mcpConnections, [id]: { status } } });
          if (status === "failed" || status === "disconnected") this.stdio.delete(id);
          if (status !== "authorized" && this.token)
            void this.request(`mcp-services/${id}/status`, this.token, {
              status,
              desktopVersion: this.options.device.desktopVersion,
              configVersion: entry.version,
              platformConfigId: config.platformConfigId,
            }).catch((error) => {
              void this.handleMcpFailure(error, epoch, id);
            });
        },
      });
      const current = this.state.bootstrap?.mcpServices.find((item) => item.id === id);
      if (
        epoch !== this.epoch ||
        this.connecting.get(id) !== attempt ||
        this.state.status !== "ready" ||
        current?.connectionType !== "stdio" ||
        current.version !== entry.version ||
        current.executionConfigRevision !== entry.executionConfigRevision
      ) {
        await connection.close();
        return this.state;
      }
      this.stdio.set(id, {
        version: entry.version,
        executionConfigRevision: entry.executionConfigRevision,
        attempt,
        connection,
      });
      this.publish({
        mcpConnections: { ...this.state.mcpConnections, [id]: { status: "authorized" } },
      });
    } catch (error) {
      conflict = error instanceof RequestFailure && error.status === 409;
      if (error instanceof RequestFailure && error.status === 404) void this.refreshBootstrap();
      if (epoch === this.epoch && this.connecting.get(id) === attempt) {
        if (error instanceof RequestFailure && error.status === 401) {
          this.cancel();
          await this.enqueue(() => this.invalidate());
        } else {
          this.publish({
            mcpConnections: {
              ...this.state.mcpConnections,
              [id]: {
                status: "failed",
                message:
                  error instanceof RequestFailure
                    ? (error.errorCode ?? "MCP_AUTHORIZATION_FAILED")
                    : "本机授权、依赖或信任检查未通过，请检查运行环境后重试。",
              },
            },
          });
        }
      }
    } finally {
      if (this.connecting.get(id) === attempt) this.connecting.delete(id);
    }
    if (conflict && epoch === this.epoch) await this.recoverMcp(id, epoch);
    return this.state;
  }
  async disconnectMcp(id: string): Promise<EnterpriseAuthState> {
    this.connecting.delete(id);
    const running = this.stdio.get(id);
    this.stdio.delete(id);
    await running?.connection.close();
    return this.publish({
      mcpConnections: { ...this.state.mcpConnections, [id]: { status: "disconnected" } },
    });
  }
  releaseMcpClient(clientId: string): void {
    for (const running of this.stdio.values())
      void running.connection.releaseClient(clientId).catch(() => {});
  }
  async openMcpRequest(input: {
    clientId: string;
    mcpId: string;
    generation: number;
    method: "GET" | "POST" | "DELETE";
    body?: string;
    headers: Record<string, string>;
    signal: AbortSignal;
  }): Promise<Response> {
    const bootstrap = this.state.bootstrap;
    if (this.state.status !== "ready" || !this.token || input.generation !== this.generation)
      throw new Error("Enterprise MCP authorization unavailable");
    const entry = bootstrap?.mcpServices.find((item) => item.id === input.mcpId && item.enabled);
    if (!entry) throw new Error("Enterprise MCP is not authorized");
    if (entry.connectionType === "stdio") {
      const connection = this.stdio.get(entry.id)?.connection;
      if (!connection) throw new Error("Enterprise MCP requires local trust");
      return connection.request(
        input.body ?? "",
        input.signal,
        input.clientId,
        input.headers,
        input.method,
      );
    }
    const epoch = this.epoch;
    const generation = this.generation;
    const controller = new AbortController();
    this.modelRequests.add(controller);
    try {
      const current = () =>
        epoch === this.epoch &&
        generation === this.generation &&
        !controller.signal.aborted &&
        this.state.status === "ready";
      return await openEnterpriseHttpMcpRequest({
        baseUrl: this.options.baseUrl,
        desktopVersion: this.options.device.desktopVersion,
        token: this.token,
        entry: entry as Extract<EnterpriseMcpService, { connectionType: "http" }>,
        input: { ...input, signal: AbortSignal.any([input.signal, controller.signal]) },
        fetch: this.options.fetch ?? fetch,
        isCurrent: current,
        onUnauthorized: async () => {
          this.cancel();
          await this.enqueue(() => this.invalidate());
        },
        onUnavailable: async (status) => {
          await this.handleMcpFailure(new RequestFailure(status), epoch);
        },
        onTransportFailure: () => {
          if (epoch !== this.epoch || input.signal.aborted || controller.signal.aborted) return;
          this.revokeModels();
          this.publish({ status: "offline", models: this.modelState("unavailable") });
          this.schedule(true);
        },
      });
    } finally {
      this.modelRequests.delete(controller);
    }
  }
  async openModelRequest(input: {
    modelId: string;
    apiType: "openai-responses" | "openai-chat-completions";
    generation: number;
    body: string;
    signal: AbortSignal;
  }): Promise<Response> {
    const epoch = this.epoch;
    const controller = new AbortController();
    this.modelRequests.add(controller);
    const signal = AbortSignal.any([input.signal, controller.signal]);
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const snapshot = this.getModelSnapshot();
        const credential = this.modelCredential;
        if (signal.aborted) throw new Error("Model request cancelled");
        if (
          epoch !== this.epoch ||
          this.state.status !== "ready" ||
          snapshot?.state.status !== "ready" ||
          !credential ||
          (attempt === 0 && input.generation !== snapshot.state.generation)
        )
          throw new Error("Enterprise model authorization unavailable");
        const model = snapshot.models.find(
          (item) => item.id === input.modelId && item.apiTypes.includes(input.apiType),
        );
        if (!model || JSON.parse(input.body)?.model !== model.model)
          throw new Error("Enterprise model binding denied");
        const response = await (this.options.fetch ?? fetch)(
          `${credential.baseUrl.replace(/\/$/, "")}/${input.apiType === "openai-responses" ? "responses" : "chat/completions"}`,
          {
            method: "POST",
            redirect: "error",
            cache: "no-store",
            headers: {
              Authorization: `Bearer ${credential.apiKey}`,
              "Content-Type": "application/json",
              Accept: "text/event-stream, application/json",
            },
            body: input.body,
            signal,
          },
        );
        if (epoch !== this.epoch || signal.aborted) {
          await response.body?.cancel();
          throw new Error("Model request cancelled");
        }
        if (response.status !== 401) {
          if (!response.ok) {
            await response.body?.cancel();
            this.modelRequests.delete(controller);
            return new Response(
              JSON.stringify({ error: { message: "Enterprise model service request failed" } }),
              { status: response.status, headers: { "content-type": "application/json" } },
            );
          }
          if (!response.body) {
            this.modelRequests.delete(controller);
            return response;
          }
          const reader = response.body.getReader();
          const release = () => this.modelRequests.delete(controller);
          return new Response(
            new ReadableStream<Uint8Array>(
              {
                async pull(target) {
                  try {
                    const part = await reader.read();
                    if (controller.signal.aborted) throw new Error("Model stream cancelled");
                    if (part.done) {
                      release();
                      target.close();
                    } else target.enqueue(part.value);
                  } catch {
                    release();
                    target.error(new Error("Model stream interrupted"));
                  }
                },
                async cancel() {
                  controller.abort();
                  release();
                  await reader.cancel().catch(() => {});
                },
              },
              { highWaterMark: 0 },
            ),
            { status: response.status, headers: response.headers },
          );
        }
        await response.body?.cancel();
        if (attempt === 1) {
          this.modelCredential = null;
          this.publish({ models: this.modelState("unavailable") });
          throw new Error("Model credentials rejected; contact administrator");
        }
        if (!this.modelRefresh) {
          const refresh = this.enqueue(() => this.synchronizeModels(epoch));
          this.modelRefresh = refresh;
          void refresh
            .finally(() => {
              if (this.modelRefresh === refresh) this.modelRefresh = undefined;
            })
            .catch(() => {});
        }
        await this.modelRefresh;
      }
      throw new Error("Model request unavailable");
    } catch {
      this.modelRequests.delete(controller);
      throw new Error(
        signal.aborted ? "Model request cancelled" : "Enterprise model request failed",
      );
    } finally {
      if (signal.aborted) this.modelRequests.delete(controller);
    }
  }
  async getState(): Promise<EnterpriseAuthState> {
    return this.enqueue(async () => {
      if (this.initialized) return this.state;
      this.initialized = true;
      const epoch = this.epoch;
      try {
        const session = await this.options.storage.readSession();
        this.assertCurrent(epoch);
        if (!session) return this.publish({ status: "signed-out" });
        this.token = session.token;
        this.employeeId = session.employeeId;
        const cache = await this.options.storage.readCache(session.employeeId);
        this.assertCurrent(epoch);
        if (cache) this.publish({ bootstrap: cache.bootstrap, syncedAt: cache.syncedAt });
        await this.synchronize(epoch, false);
      } catch {
        if (epoch === this.epoch) {
          this.initialized = false;
          this.publish({
            status: "unavailable",
            error: "无法读取系统安全凭据，请解锁系统凭据存储后重试。",
          });
        }
      }
      return this.state;
    });
  }
  async login(input: EnterpriseLogin): Promise<EnterpriseAuthState> {
    const credentials = enterpriseLoginSchema.parse(input);
    const epoch = this.cancel();
    return this.enqueue(async () => {
      if (epoch !== this.epoch) return this.state;
      this.publish({
        status: "loading",
        error: null,
        bootstrap: null,
        syncedAt: null,
        models: this.modelState("unavailable"),
      });
      try {
        // 新登录不能复用上个员工配置。旧安全凭据须先清除，写入失败也不能恢复旧账号。
        await this.options.storage.clearSession();
        if (this.employeeId) await this.options.storage.clearModelCredential(this.employeeId);
        this.token = null;
        this.employeeId = null;
        await this.options.storage.clearCache();
        const result = loginResponse.parse(
          await this.request("auth/login", null, {
            ...credentials,
            ...this.options.device,
          }),
        );
        this.assertCurrent(epoch);
        await this.options.storage.saveSession({
          token: result.accessToken,
          employeeId: result.employee.id,
        });
        this.assertCurrent(epoch);
        this.token = result.accessToken;
        this.employeeId = result.employee.id;
        this.initialized = true;
        await this.synchronize(epoch, false);
      } catch (error) {
        if (epoch !== this.epoch) return this.state;
        this.publish({
          status: "signed-out",
          error:
            error instanceof RequestFailure && (error.status === 400 || error.status === 401)
              ? "用户名或密码错误，或账号已停用。"
              : "登录失败，请检查企业服务和系统安全凭据存储后重试。",
          models: this.modelState(
            "unavailable",
            error instanceof RequestFailure ? error : undefined,
          ),
        });
      }
      return this.state;
    });
  }
  async logout(): Promise<EnterpriseAuthState> {
    this.cancel();
    return this.enqueue(async () => {
      const token = this.token;
      await this.invalidate();
      this.initialized = true;
      // 只在内存保留被撤销凭据用于有界重试，不重新写入磁盘或安全库。
      if (token) void this.api.revoke(token);
      return this.state;
    });
  }
  async retry(): Promise<EnterpriseAuthState> {
    if (!this.initialized) return this.getState();
    return this.enqueue(async () => {
      if (this.token) await this.synchronize(this.epoch, true);
      return this.state;
    });
  }

  private async refreshBootstrap(): Promise<EnterpriseAuthState> {
    if (!this.initialized) return this.getState();
    return this.enqueue(async () => {
      if (this.token) await this.synchronize(this.epoch, true, true);
      return this.state;
    });
  }

  dispose(): void {
    this.cancel();
    this.listeners.clear();
  }
}
