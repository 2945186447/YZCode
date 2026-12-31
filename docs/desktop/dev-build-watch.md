# Desktop 开发构建 watcher 范围

## 背景

`pnpm dev:desktop` 在启动 Electron 前会并行运行 Vite 和 tsup watch。Desktop 包目录同时
包含 E2E 缓存、远程 mock CDN、内置 Agent 和本地 CUA Helper 等生成物；这些内容不是
TypeScript 开发源码，却会被默认的 `tsup --watch`（watch path 为 `.`）扫描。

当这些生成目录很大时，main/host 的构建 marker 迟迟不会出现，`dev.mjs` 只能持续输出
`Waiting for build artifacts`。这条日志是等待状态，不是 Electron 自身的错误。

## 目标

### 开发窗口首次连接

Vite 监听、启动脚本就绪探测和 Electron 的 `ELECTRON_RENDERER_URL` 共用
`http://127.0.0.1:5174`。只绑定本机回环地址，端口被占用时禁止自动换端口。
避免 Node 与 Chromium 对 localhost 选择不同的地址族，导致探测成功而首次导航
报 `ERR_CONNECTION_REFUSED`。开发脚本仅在首页返回 HTTP 200 和 HTML 时放行。
验收时检查监听地址、探测和导航目标一致，错误响应不得启动窗口。正式包仍加载本地文件。

### 企业协议依赖

Desktop 开发时，Vite 直接加载已安装的企业协议 ESM 包。该包的本地 tarball 会在同一路径更新，Vite 的全局依赖版本号可能不变。仅排除预构建时，Electron 仍会将带 `?v=` 的文件缓存一年，导致新入口导入旧版子模块。

开发服务对协议包入口、子路径和内部相对依赖都使用需要重新验证的地址。更新并安装协议包后，重启开发服务，确认 `index.js` 和 `resource-contracts.js` 响应为 `Cache-Control: no-cache`，并且渲染进程加载的导出与服务端一致。其他依赖保留 Vite 版本缓存，正式构建不使用该解析规则。

### 开发窗口启动恢复

网络状态变化可能中断本地 Vite 模块加载。开发窗口等静态入口加载结束后再检查渲染入口的启动标记。若入口未执行且根节点仍为空，保留启动画面，在当前窗口最多自动重试两次。连续失败时提供手动重试。正常冷启动、已经挂载的界面、更新状态窗口和安装包不触发自动重试。

验证时模拟入口加载中断、连续失败、恢复成功和慢加载。检查未启动的空窗口不会被标记为就绪，成功后重置重试次数，正常启动期间不会提前刷新。

### 构建监听范围

桌面开发 watch 只监听会触发 main/host/preload/scheduler 重建的源码和依赖，排除不会参与
开发构建增量更新的生成目录，缩短首次启动和 watcher 建立时间。必须同时收窄 watch root；
只设置 `--ignore-watch` 仍会让 tsup 先对 `.` 做全量 glob，无法解决首次扫描成本。

启动链路保持不变：

```text
dev:runtime
  +--> vite dev
  +--> tsup --watch + 生成目录黑名单
  `--> dev.mjs
          `--> 等待 main/host/preload marker 后启动 Electron
```

## 黑名单

以下路径相对于 `packages/desktop`，只用于本地开发 watcher 排除，不改变构建、打包或运行时
资源准备：

- `mock-cdn/**`
- `bundled-agents/**`
- `.e2e-cache/**`
- `.e2e-artifacts/**`
- `.e2e-home-*/**`（E2E 隔离 home）
- `dist-cua-helper/**`

这些目录可以继续由 E2E、Helper 或 runtime asset 流程写入；写入不会触发 Desktop bundle
重建。`out`、`.git` 和 `node_modules` 继续使用 tsup 默认排除规则。

watch root 显式覆盖 `packages/desktop/src` 以及 `services`、`server`、`shared`、`rpc`、
`client`、`provider`、`provider-node` 的 `src` 目录，保持 workspace 源码变更可触发重建。

## 约束

1. `dev:runtime` 和 `dev:local-cli` 使用同一份 watch root 与 blacklist，避免标准桌面和远控
   local-cli 启动路径行为漂移。
2. 只改变 chokidar 的监听范围，不改变 tsup entry、输出目录、ready marker 或 Electron
   启动门禁。
3. 黑名单必须使用 glob 形式并在 shell 中引用，避免 `*` 被宿主 shell 提前展开。
4. 修改后仍应保留 workspace 源码变化触发构建的能力；如果后续将依赖源码移出默认 watch
   范围，需显式增加对应 source path 并更新本 spec。

## 验收

- package scripts 中两个 Desktop watch 入口都包含完整黑名单。
- 相关静态测试通过。
- `tsup --watch` 日志显示每个黑名单路径在 `Ignoring changes` 中出现。
- 在包含大体积生成目录的 checkout 中，watcher 不再因这些目录的扫描阻塞 ready marker。
- `pnpm typecheck`、`pnpm lint` 和受影响单测通过。

## 开发重启时的产物保留

`pre-dev` 与 `pre-dev:local-cli` 只清除本轮构建就绪标记，不删除整个 `out`。Agent 编译可能较长；提前删除目录会让已有桌面进程或此时重新打开的 Electron 失去 `package.json.main`，出现 “Cannot find module out/main/index.js”。现有 Main/Host/Preload 等产物保留到各目标重编译替换；`dev.mjs` 仍等待本轮所有标记和 main 入口存在才启动。正式打包继续采用独立的全量清理规则。

回归：临时桌面根预置 main/host 入口与全部 marker，执行重置后入口字节保持不变、marker 全部消失；无 out 目录和重复重置均可正常结束。

## 正式编译日志

正式构建的 tsup 与 Vite 继续并行，但各自的 stdout/stderr 直接写入 `out/metadata/build-logs/tsup.log`、`vite.log`，不让两个编译器同时写 Windows ConPTY。子进程禁用颜色输出；终端只显示日志路径、阶段启动、每 15 秒的运行耗时和完成状态。失败必须返回非零状态，并附日志末尾及路径。日志目录不随 Main/Renderer 清理而删除，electron-builder 必须排除该目录，诊断日志不进入安装包。

验收：真实子进程在 stdout/stderr 写入大量内容时，输出句柄为普通文件；成功和非零退出都保留完整日志。并行启动仍有效。使用相同源码分别验证 tsup 和 Vite 的实际生产构建，不能用耗时提示代表编译完成。
