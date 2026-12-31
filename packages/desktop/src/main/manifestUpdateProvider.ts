import { posix } from "node:path";
import type { CustomPublishOptions } from "builder-util-runtime";
import type { ElectronReleaseChannel } from "@zcode/shared";
import { desktopManifestPath, desktopManifestSchema } from "@zcode/shared/enterprise-auth";
import electronUpdater, {
  Provider,
  AppImageUpdater,
  DebUpdater,
  RpmUpdater,
  PacmanUpdater,
  type AppUpdater,
  type ResolvedUpdateFileInfo,
  type UpdateInfo,
} from "electron-updater";
import type { ProviderRuntimeOptions } from "electron-updater/out/providers/Provider.js";

interface ManifestUpdateProviderOptions {
  endpointOrigin: string;
  manifestUrl?: string;
  resolveReleaseChannel: () => Promise<ElectronReleaseChannel>;
}

export function getElectronReleasePlatform(): string {
  const platform = process.platform === "win32" ? "windows" : process.platform;
  const arch = process.arch;
  const cpu =
    arch === "x64" ? "x86_64" : arch === "arm64" ? "aarch64" : arch === "ia32" ? "x86" : arch;
  return platform + "-" + cpu;
}

// 强更和常规检查使用同一份企业清单。禁止转发登录 Cookie 或跟随重定向更换发布源。
export async function fetchDesktopManifest(
  origin: string,
  channel: ElectronReleaseChannel,
  manifestUrl?: string,
) {
  const url = new URL(manifestUrl ?? desktopManifestPath, origin);
  url.searchParams.set("platform", getElectronReleasePlatform());
  url.searchParams.set("channel", channel);
  const response = await electronUpdater.autoUpdater.netSession.fetch(url.href, {
    headers: { Accept: "application/json" },
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok || !response.body) throw new Error("Update manifest HTTP " + response.status);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 1024 * 1024) {
      await reader.cancel();
      throw new Error("Update manifest too large");
    }
    chunks.push(value);
  }
  return desktopManifestSchema.parse(JSON.parse(Buffer.concat(chunks).toString("utf8")));
}

function getLinuxUpdateExtensions(updater: AppUpdater): readonly string[] | null {
  // Linux 的实际更新器由安装包类型决定，不能把 deb/rpm/pacman 统一当作
  // 不支持更新的产物删除；复用已有 updater 实例，避免再次读取安装类型产生分歧。
  if (updater instanceof AppImageUpdater) return [".appimage"];
  if (updater instanceof DebUpdater) return [".deb"];
  if (updater instanceof RpmUpdater) return [".rpm"];
  if (updater instanceof PacmanUpdater) return [".pkg.tar.zst", ".pacman"];
  return null;
}

// 导出公开构造签名，避免生成声明时展开匿名子类及其继承的私有字段（TS4094）。
export function createManifestUpdateProvider(
  options: ManifestUpdateProviderOptions,
): new (
  config: CustomPublishOptions,
  updater: AppUpdater,
  runtimeOptions: ProviderRuntimeOptions,
) => Provider<UpdateInfo> {
  return class ManifestUpdateProvider extends Provider<UpdateInfo> {
    private readonly linuxExtensions: readonly string[] | null;
    private readonly baseUrl: URL;

    constructor(
      _config: CustomPublishOptions,
      updater: AppUpdater,
      runtimeOptions: ProviderRuntimeOptions,
    ) {
      super(runtimeOptions);
      this.linuxExtensions = getLinuxUpdateExtensions(updater);
      this.baseUrl = new URL(options.manifestUrl ?? desktopManifestPath, options.endpointOrigin);
    }

    override get isUseMultipleRangeRequest(): boolean {
      return false;
    }

    override async getLatestVersion(): Promise<UpdateInfo> {
      const channel = await options.resolveReleaseChannel();
      const { release } = await fetchDesktopManifest(
        options.endpointOrigin,
        channel,
        options.manifestUrl,
      );
      // electron-updater 需要可比较的版本号，空清单只在此处转换。保留请求渠道供 Main 丢弃迟到响应。
      const info: UpdateInfo & { zcodeReleaseChannel: ElectronReleaseChannel } = {
        version: release?.version ?? "0.0.0",
        files: release ? [release.file] : [],
        // 仅用于满足 electron-updater 类型，企业接口只传单个 file。
        path: release?.file.url ?? "",
        sha512: release?.file.sha512 ?? "",
        releaseDate: "",
        releaseNotes: release?.releaseNotes,
        zcodeReleaseChannel: channel,
      };
      return info;
    }

    override resolveFiles(updateInfo: UpdateInfo): ResolvedUpdateFileInfo[] {
      const [file] = updateInfo.files;
      if (!file?.sha512) throw new Error("Update file missing or invalid");
      const url = new URL(file.url, this.baseUrl);
      const extensions = this.linuxExtensions;
      if (extensions && !extensions.some((ext) => url.pathname.toLowerCase().endsWith(ext))) {
        throw new Error("Update package does not match the installed Linux format");
      }
      // PacmanUpdater 用 info.url 计算缓存名，不能传入完整 URL。
      const info = extensions?.includes(".pkg.tar.zst")
        ? { ...file, url: posix.basename(url.pathname) }
        : file;
      return [{ url, info }];
    }
  };
}
