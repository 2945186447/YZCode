import { createHash, randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { crc32 } from "node:zlib";
import yauzl from "yauzl";
import {
  mcpPackageManifestSchema,
  mcpPackageEntryMaxBytes,
  mcpPackageManifestMaxBytes,
  mcpArtifactManifestSchema,
  type McpArtifact,
  type EnterpriseMcpService,
  type EnterpriseAuthState,
} from "@zcode/shared/enterprise-auth";
import type { EnterpriseSessionOptions } from "./contract.js";
import { type EnterpriseApiTransport, RequestFailure } from "./transport.js";

const digest = (value: Buffer | string) => createHash("sha256").update(value).digest("hex");
const packageName = (artifact: McpArtifact) => `${artifact.id}-${artifact.sha256}.zip`;
const managedZip = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}-[a-f0-9]{64}\.zip$/i;

export function syncMcpArtifacts(
  current: McpArtifactCache | undefined,
  state: EnterpriseAuthState,
  options: EnterpriseSessionOptions,
  api: EnterpriseApiTransport,
  token: string | null,
  onUnauthorized: (error: RequestFailure) => void,
) {
  const device = options.stdio;
  const bootstrap = state.bootstrap;
  if (state.status !== "ready" || !device || !bootstrap || !token) {
    current?.close();
    return undefined;
  }
  if (current?.revision === bootstrap.configRevision) return current;
  const services = bootstrap.mcpServices.filter((s) => s.enabled && s.connectionType === "stdio");
  const cache =
    current ??
    new McpArtifactCache(
      device.artifactCacheRoot,
      bootstrap.employee.id,
      options.baseUrl,
      token,
      options.fetch ?? fetch,
      onUnauthorized,
    );
  const revision = bootstrap.configRevision;
  cache.updateDirectory(services, revision);
  // 最后一个本机服务下架时，在线目录已经足以确认清理范围。冷启动也要清除上次遗留的包。
  const manifest = services.length ? api.request("mcp-artifacts", token) : Promise.resolve([]);
  void manifest
    .then((data) => cache.prefetch(data, revision))
    .catch((error: unknown) => {
      // 清单请求失败不能当作空清单。身份失效交回会话处理。
      if (error instanceof RequestFailure && error.status === 401) onUnauthorized(error);
    });
  return cache;
}

export class McpArtifactCache {
  revision?: number;
  private readonly directory: string;
  private versions = new Map<string, number>();
  private readonly downloads = new Map<
    string,
    {
      services: Set<string>;
      controller: AbortController;
      promise: Promise<Buffer>;
    }
  >();
  private mutations: Promise<void> = Promise.resolve();
  private readonly lifetime = new AbortController();

  constructor(
    root: string,
    employeeId: string,
    private readonly origin: string,
    private readonly token: string,
    private readonly fetcher: typeof fetch,
    private readonly onUnauthorized: (error: RequestFailure) => void,
  ) {
    this.directory = join(root, digest(JSON.stringify([origin, employeeId])));
  }

  close() {
    this.lifetime.abort();
  }

  updateDirectory(services: readonly EnterpriseMcpService[], revision: number) {
    const versions = new Map(services.map((s) => [s.id, s.version]));
    this.revision = revision;
    // 共享同一 ZIP 时，只在所有使用方均已撤销或换版后中止下载。
    for (const [name, flight] of this.downloads) {
      for (const id of flight.services) {
        if (versions.get(id) !== this.versions.get(id)) flight.services.delete(id);
      }
      if (!flight.services.size) {
        this.downloads.delete(name);
        flight.controller.abort();
      }
    }
    this.versions = versions;
  }

  // 串行化最终改名和清理，避免撤权时已经提交给文件系统的改名在清理之后才完成。
  private mutate(operation: () => Promise<void>) {
    const result = this.mutations.then(operation);
    this.mutations = result.catch(() => {});
    return result;
  }

  async prefetch(raw: unknown, revision: number) {
    if (this.revision !== revision || this.lifetime.signal.aborted) return;
    const manifest = mcpArtifactManifestSchema
      .parse(raw)
      .filter(({ mcpId, version }) => this.versions.get(mcpId) === version);
    const keep = new Set(manifest.map(({ artifact }) => packageName(artifact)));
    await this.mutate(() => this.prune(keep, revision));
    for (const entry of manifest) {
      this.lifetime.signal.throwIfAborted();
      if (this.revision !== revision) return;
      await this.get(entry).catch(() => {});
    }
  }

  private async prune(keep: Set<string>, revision: number) {
    for (const entry of await readdir(this.directory, { withFileTypes: true }).catch(() => [])) {
      if (this.lifetime.signal.aborted || this.revision !== revision) return;
      if (entry.isFile() && managedZip.test(entry.name) && !keep.has(entry.name))
        await rm(join(this.directory, entry.name), { force: true }).catch(() => {});
    }
  }

  async get({
    mcpId: serviceId,
    version,
    artifact,
  }: {
    mcpId: string;
    version: number;
    artifact: McpArtifact;
  }): Promise<Buffer> {
    this.lifetime.signal.throwIfAborted();
    if (this.versions.get(serviceId) !== version)
      throw new Error("MCP release is no longer active");
    const expectedUrl = new URL(
      `/api/desktop/mcp-services/${serviceId}/artifacts/${artifact.id}`,
      this.origin,
    );
    if (artifact.downloadUrl !== expectedUrl.href)
      throw new Error("Invalid MCP package origin or path");
    const key = packageName(artifact);
    const pending = this.downloads.get(key);
    if (pending) {
      pending.services.add(serviceId);
      return pending.promise;
    }
    const controller = new AbortController();
    const signal = AbortSignal.any([
      this.lifetime.signal,
      controller.signal,
      AbortSignal.timeout(120_000),
    ]);
    const promise = this.load(join(this.directory, key), artifact, signal).finally(() => {
      if (this.downloads.get(key)?.controller === controller) this.downloads.delete(key);
    });
    this.downloads.set(key, { services: new Set([serviceId]), controller, promise });
    return promise;
  }

  private async load(file: string, artifact: McpArtifact, signal: AbortSignal) {
    try {
      if ((await stat(file)).size === artifact.sizeBytes) {
        const bytes = await readFile(file, { signal });
        if (digest(bytes) === artifact.sha256) return bytes;
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    signal.throwIfAborted();
    const response = await this.fetcher(artifact.downloadUrl, {
      signal,
      headers: { Authorization: `Bearer ${this.token}`, Accept: "application/zip" },
      redirect: "error",
      cache: "no-store",
    });
    if (signal.aborted) {
      await response.body?.cancel().catch(() => {});
      signal.throwIfAborted();
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      const failure = new RequestFailure(response.status, "MCP_ARTIFACT_DOWNLOAD_FAILED");
      if (response.status === 401) this.onUnauthorized(failure);
      throw failure;
    }
    const bytes = Buffer.alloc(artifact.sizeBytes);
    let size = 0;
    const reader = response.body.getReader();
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        if (chunk.value.length > bytes.length - size) {
          await reader.cancel();
          throw new Error("MCP package exceeds declared size");
        }
        bytes.set(chunk.value, size);
        size += chunk.value.length;
      }
    } finally {
      reader.releaseLock();
    }
    if (bytes.length !== size || digest(bytes) !== artifact.sha256)
      throw new Error("MCP package integrity check failed");
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const temporary = `${file}.${randomUUID()}.part`;
    try {
      await writeFile(temporary, bytes, { flag: "wx", mode: 0o600, signal });
      await this.mutate(async () => {
        signal.throwIfAborted();
        await rename(temporary, file);
      });
    } finally {
      await rm(temporary, { force: true });
    }
    return bytes;
  }
}

// Never run an executable from a mutable cache. Each session gets a fresh extraction.
export async function extractMcpArtifact(
  bytes: Buffer,
  directory: string,
  artifact: McpArtifact,
  signal: AbortSignal,
): Promise<string> {
  const root = join(directory, "package");
  await mkdir(root, { mode: 0o700 });
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(bytes, { lazyEntries: true, strictFileNames: true }, (error, zip) => {
      if (error) return reject(error);
      const entryPath = join(root, "index.cjs");
      const names = new Set<string>();
      const fail = () => {
        zip.close();
        reject(new Error("Invalid MCP package"));
      };
      if (zip.entryCount !== 2) return fail();
      zip.on("error", fail);
      zip.on("end", () => {
        zip.close();
        if (names.size === 2) resolve(entryPath);
        else reject(new Error("Incomplete MCP package"));
      });
      async function extract(entry: yauzl.Entry) {
        signal.throwIfAborted();
        const name = entry.fileName;
        const kind = (entry.externalFileAttributes >>> 16) & 0xf000;
        const limit =
          name === "manifest.json" ? mcpPackageManifestMaxBytes : mcpPackageEntryMaxBytes;
        if (
          !["manifest.json", "index.cjs"].includes(name) ||
          names.has(name) ||
          entry.isEncrypted() ||
          (kind && kind !== 0x8000) ||
          !entry.uncompressedSize ||
          entry.uncompressedSize > limit
        )
          throw new Error("Invalid MCP archive entry");
        names.add(name);
        const input = await new Promise<Readable>((ok, bad) =>
          zip.openReadStream(entry, (err, stream) => (err ? bad(err) : ok(stream))),
        );
        let crc = 0;
        let nonempty = false,
          content = "";
        const decoder = new TextDecoder("utf-8", { fatal: true });
        const output = createWriteStream(
          name === "manifest.json" ? join(root, "manifest.json") : entryPath,
          { flags: "wx", mode: 0o600 },
        );
        await pipeline(
          input,
          async function* (source) {
            for await (const chunk of source) {
              crc = crc32(chunk, crc);
              const text = decoder.decode(chunk, { stream: true });
              if (text.includes("\0")) throw new Error("Invalid MCP file");
              if (name === "manifest.json") content += text;
              if (text.trim()) nonempty = true;
              yield chunk;
            }
          },
          output,
          { signal },
        );
        decoder.decode();
        if (!nonempty || crc !== entry.crc32) throw new Error("Damaged MCP archive entry");
        if (name === "manifest.json") {
          const meta = mcpPackageManifestSchema.parse(JSON.parse(content));
          if (meta.name !== artifact.name || meta.version !== artifact.version)
            throw new Error("MCP manifest mismatch");
        }
      }
      zip.on("entry", (entry: yauzl.Entry) => {
        void extract(entry)
          .then(() => zip.readEntry())
          .catch(fail);
      });
      zip.readEntry();
    });
  });
}
