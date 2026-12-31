# 需求变更记录

## YZCode 产品统一

- 产品名称、界面与系统文案统一 YZCode；开发/测试/安装包使用相同应用身份 `dev.yzcode.app`。
- 默认业务根为 `~/.yzcode`，Electron userData 为 YZCode。按用户确认使用全新目录，旧目录保留但不读取、不迁移、不删除；关闭历史 MCP 数据扫描。
- 同步 Desktop/Main/Host/Agent、CLI、Server、存储管理、安装器保护、Chrome 扩展文案及开发工具缓存路径。检查更新入口保留。
- 详细验证与未通过门禁见 `doc/yzcode-product-unification.md`；包含真实 Electron 新目录启动通过记录。未发布或重启用户应用。
- 修复开发重启在 Agent 编译前删除 `out` 导致 Electron 入口缺失的问题；只重置本轮构建就绪标记，保留现有产物，并补充 4 条启动工程回归。
- 修复产品更名误改冻结 `0006_default_workspace_tasks` SQL 导致登录后数据库启动失败/空白的问题；恢复原校验值，以 0012 追加支持新默认目录，补充结构化 checksum 错误类别。用户数据库副本、Electron Host/CLI 存储准备及完整登录后侧栏/输入区验收通过；旧数据与账本未改写。

| 版本 | 变更时间   | 变更内容                                                                                                                                                                                                                                                                                           | 变更原因                                                        | 影响范围                                                                                                                                                                           |
| ---- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| V1.0 | 2026-12-25 | 需求初次创建：完整移除浏览器 Web、手机远控、分享发布/导入/管理及其运行代码、专用测试和文档；保留 Desktop 核心、CLI/TUI/Agent、Server HTTP/stdio、SSH/WSL、BrowserView/Browser Use 和普通消息渲染。旧分享链接/客户端失效；旧本地分享与设备配置文件保留但不再读取/展示。`zcode --web` 明确提示下线。 | 用户目前不需要这些产品能力，同时要求 Desktop 核心功能不受影响。 | 根构建/发行、`packages/web`、`packages/web-share`、Desktop 远控入口、共享 UI、Services/Client/Shared/Server 专用接口、workspace、测试、历史规格/活跃文档；保留能力按引用逐项确认。 |

## 实施记录

- 已删除浏览器 Web、Web Share、Android 远控壳、share-ui、若干远控/分享专用 UI 入口、分享 deep link 消费、专用测试/fixture 和专用文档目录。SessionPane 分享发布/导入流程仍待移除。
- 已清理 Web 构建/发行入口、远控专用开发入口、远控专用 tsconfig、UI share export 和部分架构策略残留。
- 已保留普通会话时间线、Markdown/附件/代码渲染、BrowserView/Browser Use、CLI/Agent、Server、SSH/WSL 与普通 workspace 导航。
- 本轮继续删除 Services 的完整 `conversation-share` 实现、服务构造/注册、远程 workspace 转发和 Desktop Host attachment 包装器；移除 Shared 根入口的分享协议导出及远程 attachment RPC allowlist 中的分享通道。
- 再一轮移除 Shared 分享 wire schemas/content 类型与 ServiceChannels 标识、分享只读时间线及快照展示组件、分享专用 UI helpers 和旧浏览器 fixture；把普通会话仍使用的 timeline marker divider 拆到独立组件。清理选择面板遗留布局同步和 UI 分享文案资源。
- 清理 Desktop E2E 配置中的分享 mock route、分享用例 fixture 引用和剩余分享专用人工回归脚本；Shared platform/channel contract 中删除 Main/Renderer Web 远控 IPC 定义。
- 移除 `zcode://share/import` deep link 识别、缓存、投递和 preload/renderer 的 ShareImport bridge；同时移除已不再对应实现的远控 workspace 同步 preload/platform 适配。
- 继续拆除 Desktop 远控对常规远程会话的耦合：移除远程会话 manager 的手机 bridge 回调、窗口生命周期 dispose 回调、WebRemoteControl IPC 注册和手机日志拉取命令；删除已无生产调用的 Desktop WebRemoteControl manager、relay、device storage、renderer action/reconnect/status helper。
- 本轮删除 Shared Relay V2 契约/心跳/重试/mobile push schema 与 fake relay fixture、手机输入预测线格式模块，以及 Client 侧已失去实现的 relay adapter 公共导出；清理 Relay V2 和 fake fixture 的 package exports。
- 清理 AppSettings 中远控设备身份、远控上次启用上下文和 mobile push 开关的类型/schema，并移除设置页开关、搜索条目和文案。旧设置文件仍在磁盘，但新 schema 不再读取/保留这些字段。
- 从 Shared endpoint builder 移除无人消费的远控页面 URL、远控 callback、分享 callback、relay URL 以及远控版本门槛判断；保留 API、更新、计划等仍在使用的 endpoint。
- 本轮恢复 `SessionPane.tsx` 到未改动基线，撤销此前通过宽范围文本删除造成的普通会话状态栏/队列/Composer/命令恢复代码缺失；继续保留其它已确认的分享下线文件删除，SessionPane 分享流待按结构安全拆除。
- 移除项目未读监听器对 WebRemoteControl 手机查看状态事件的订阅与读状态回写，仅保留 Desktop 前台任务导航和本地/普通远程 workspace 的未读处理；移除 Root 启动门禁中的 WebRemoteControl replayable 专用 provider 逻辑及远控 workspace reconnect 平台回调。
- typecheck 新发现 `packages/client/src/index.ts` 原本还提供 WebSocket、MessagePort 和 RemoteServiceAccess 的普通连接入口；恢复全部普通连接导出，同时保留已删除的 acknowledged relay 专用导出。
- 本轮完成 `SessionPane` 分享发布、导入副本读取、选择面板、预检和分享弹窗清理；移除独立 `web-remote-control` UI 目录与移动 Shell；清理多个远控专用 E2E、fixture、wdio hook，并删除手机远控读取状态 E2E helper 的调用点。普通 SSH/WSL workspace 导航与 Desktop 的主会话、Composer、时间线保留。Root/App/WorkspaceShellLayout 仍有旧远控 props 和布局分支待彻底删除；Desktop Main/Preload、Shared 远控协议、构建和 CLI 下线提示、全部 E2E/架构策略残留仍需继续处理。当前不代表完整下线交付。

## 当前验证结果

- 依赖已通过 `pnpm install --store-dir C:\Users\24531\Desktop\Aias\YZCode_go\.pnpm-store --ignore-scripts` 安装；使用 pnpm 10.33.2，仓库提示当前 Node v24.24.0 与 CLI 期望 v24.14.0 不完全一致。
- `pnpm lint` 通过，报告 602 条 warning、0 error；session-control boundary、LibreOffice launcher/profile 和 Python interpreter 检查通过。
- `pnpm typecheck` 通过（Node v24.24.0，仓库期望 v24.14.0，存在 engine warning）。
- `pnpm architecture:check -- --changed` 通过，0 条违规。
- Desktop/CLI/Server E2E 尚未执行；完整 typecheck 尚未通过，且远控 E2E 与专用 helper 仍存在引用断裂，因此 E2E 暂无可信运行条件。

## 初始验证状态

文档归档阶段尚未开始代码改动，V1.0 验收项均待实施后执行。已知当前仓库没有 `node_modules`，本地架构检查曾因缺少 TypeScript 包无法启动；用户环境需准备仓库依赖后执行已确认的检查集。此前一次基线 freshness 检查尝试联网 fetch 时凭据上下文不可用；需求实现本身不要求联网 fetch。不得将上述环境条件描述为代码通过/失败。
