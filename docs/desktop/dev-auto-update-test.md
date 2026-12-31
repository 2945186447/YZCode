# 桌面端开发态自动更新验证

## 目的

开发态默认不初始化自动更新。企业更新源使用构建期 ENTERPRISE_API_BASE_URL，开发缺省指向本机 8787。正式包由根目录 `.env.production` 默认开启自动更新，构建时仍需提供企业 HTTP 或 HTTPS 地址，例如 `http://desktop.example.com:8787`。如需关闭，在 `.env.production.local` 设置 `ZCODE_AUTO_UPDATE=0` 后重新构建。企业登录共用该地址，使用 HTTP 时登录信息与令牌将明文传输。

企业后端提供以下入口。

```text
GET /api/desktop/updates/manifest?platform=windows-x86_64&channel=stable
GET /api/desktop/updates/download?platform=windows-x86_64
```

启动检查和下载无需登录凭据。平台与架构、发布通道决定清单。稳定渠道为 stable，预览渠道为 preview。无发布记录时显示已是最新版本。

## 启动方式

在 YZCode 根目录运行以下命令对接企业后端。

```powershell
pnpm dev:desktop:update
```

- 普通开发和演示模式均使用桌面构建版本。未指定 `APP_VERSION` 时取根 `package.json` 的版本，当前为 4.2.0。同版本应显示已是最新版本，只有更高版本才提示下载。
- Windows 独立试跑时，在 enterprise-server 运行 `pnpm desktop:demo`，再在 YZCode 运行 `pnpm dev:desktop:update --demo`。默认演示版本 4.2.1 仅用于测试。演示窗口使用独立数据目录并自动打开，演示包是 4 MiB 不可执行数据，不会覆盖安装。
- 已有本仓库 Vite 和 Main 构建监听时，使用 `pnpm dev:desktop:update --demo --reuse` 避免重启构建。确认本机 5174 为本仓库开发服务。
- Windows 跨仓回归运行 `node scripts/enterprise-update-smoke.mjs`，默认从同级 enterprise-server 启动临时演示服务，覆盖同版本、下载、强制门槛、损坏包和撤回。可将后端目录作为首个参数。
- `ZCODE_AUTO_UPDATE_DEV=1` 只在开发态显式开启自动更新；未设置时保持开发态不检查更新。
- `ZCODE_AUTO_UPDATE_DEV_VERSION` 用于模拟当前客户端版本，例如当前版本按 `3.3.1` 比较，测试环境 stable 返回 `3.3.2`、preview 返回 `3.3.3` 时即可验证通道切换。

## 行为边界

- 生产包不读取这些开发态开关，仍按打包配置和服务端 manifest provider 检查更新。
- 自定义更新源只接受未打包开发态配置；`--` 后的开关一律忽略。更新源安全回归运行 `node packages/desktop/scripts/auto-update-source-security-smoke.mjs`，使用独立 Electron profile 与本机 HTTP 服务，只检查清单，不下载安装包。
- 该安全夹具显式启用更新器的 `forceDevUpdateConfig`，使普通 Linux Electron 在没有 `APPIMAGE` 时也能请求清单；仍保留每个场景的 `app.isPackaged` 值，不改变产品对打包态的判断。增加 `--appimage` 可在当前 Electron 宿主中强制选择真实 `AppImageUpdater`，覆盖其激活与请求路径；这不等于真实 Linux 安装或 AppImage 文件替换验收。
- `pnpm --filter @zcode/desktop test:auto-update-source-security-smoke` 依次执行默认更新器和 AppImageUpdater 的全部场景。CI 的 `test:auto-update-source-security` 使用已有 macOS E2E runner：更新器、manifest provider、深链解析、共享 endpoint 及其导出入口变更的 MR 自动执行，schedule 流水线也执行；release 目标 MR 和 schedule 使用仅包含此安全检查的独立 CI 配置，不启动打包、发布或业务 E2E；失败阻断，运行证据保留 7 天。该检查不使用已退役的 App 业务单测，不需要完整业务构建或真实账号。
- 开发态会设置 `electron-updater` 的 `forceDevUpdateConfig`，并读取 `packages/desktop/dev-app-update.yml` 作为本地缓存初始化占位；真实下载 URL 仍来自测试环境 manifest 响应。
- 开发态点击“重启以更新”只重启当前 dev app，用于验证 UI 状态闭环，不尝试让未打包应用接管真实安装器。
