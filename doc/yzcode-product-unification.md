# YZCode 产品名称与数据目录统一

## 已确认范围

- 唯一产品名 YZCode，开发、测试、打包均使用相同应用名；取消 ZCode、ZCode Dev、ZCode Preview 的独立产品身份。测试/生产是运行环境，不再生成另一种产品名称。
- Windows 应用数据目录 `%APPDATA%\YZCode`；macOS/Linux 使用 Electron 对 YZCode 的标准 userData 目录。业务根统一 `~/.yzcode`，设置/会话/日志仍在其 `v2` 下，CLI 在 `cli` 下，Server 在 `server` 下。
- 用户明确选择全新目录：旧 `.zcode` 和 Electron 的 ZCode/Dev/Preview 目录不迁移、不删除、不自动扫描或回退。旧安全凭据命名空间不读取；企业登录需在新目录重新登录。
- 显式指定隔离 HOME/userData/数据根的测试机制保留；默认开发入口不再额外使用 `.zcode-dev-home`。
- 安装包 productName、AppUserModelId、应用窗口/关于/错误/系统权限文案、界面多语言名称、默认工作区、日志归档和工具进程显示名统一。Linux 包/可执行名 `yzcode`，应用标识 `dev.yzcode.app`。
- `@zcode/*` 包名、内部类型/IPC/协议标识和既有环境变量属于代码契约，本次保留以避免破坏跨进程互操作；不机械替换第三方插件 manifest 名称、外部网站/服务地址或依赖代码。
- 安装器同时保护 `.yzcode` 与旧 `.zcode` 目录，避免覆盖安装损毁遗留文件；仅检查目录存在，不导入或使用旧数据。开发工具缓存使用 `.yzcode-runtime` / `.yzcode-dev-plugins`；旧目录保留。

## 归属与时序

构建身份函数 → 打包与 Main 同一产品名/标识 → Main 在日志/Host 启动前固定新 userData 与设置根 → Host/Agent/CLI/Server 的默认路径都为 `.yzcode` → 新目录创建空数据。不存在旧目录导入分支；测试用显式隔离目录。

## 验收

1. 构建 test/production、设置旧 Preview 标志时产品名与 appId 均相同；Windows 开发/安装身份一致。
2. 隔离 HOME 下预置旧目录哨兵与旧设置/Key，启动路径解析只指向新目录，旧文件不变；新默认路径、资源管理器存储扫描、导出日志、CLI/Server 与 Agent 一致。
3. UI 和窗口标题不存在独立 ZCode 产品文案；旧内部契约保留不算用户可见产品。
4. 运行相关工程/CLI 路径测试、类型、Lint、架构与 Desktop 构建；不自动关闭/重启用户应用、不删除本机旧数据。

## 已执行验证（Windows / Node 24.24.0 / pnpm 10.33.2）

- `pnpm lint`：0 warnings、0 errors，附加 session-control、LibreOffice、Python 门禁通过。
- `pnpm typecheck`：退出码 0。CLI 的 Node 固定版本为 24.14.0，当前环境存在版本提示。
- 产品标识、macOS 开发 bundle、E2E 运行路径、Linux 安装包配置、生产构建计划：28 条通过；10 条因 Windows 平台跳过（含 macOS shell 验收）。
- CLI adapters 的 config、server-credential-file、skills：110 条通过、2 条跳过。bootstrap 路径测试：3 条通过；修正了原有测试硬编码 POSIX 分隔符的问题。
- 独立路径脚本 `work/enterprise-auth/yzcode-path-smoke.ts`：隔离 HOME 预置旧设置、CLI 配置和 MCP 记录，只解析新路径，不回退；旧文件内容不变。
- `pnpm --filter @zcode/cli... -r build`、Desktop `tsup`、renderer `vite build`：通过。Renderer 保留体积与插件耗时提示。
- Windows NSIS 安装器烟雾测试：通过；未执行正式安装或发布。
- 企业认证 HTTP / 系统 keyring / 缓存 / 离线 / 401 / 退出 / 员工隔离集成脚本：通过，使用合成账号与独立命名空间。
- 实际 Electron 新目录启动脚本 `work/enterprise-auth/yzcode-desktop-smoke.mjs`：应用名 YZCode、userData 为隔离 APPDATA 下的 YZCode；进入企业登录页并成功填写用户名、保持 signed-out，未读取旧哨兵数据，未发现 renderer pageerror。未提交真实账号登录。开发构建的启动验收使用现有 `localhost:5174` Renderer；不代表正式安装包及 macOS/Linux 实机验收。

## 未通过项与边界

- `pnpm architecture:check --changed`：最终 37 条诊断（1 条已有 lint disable，36 条未受管模块新文件诊断），未通过。先前记录为 9 条；产品文本/目录说明/更新入口注释改名触及了 28 个当前 HEAD 已存在、但相对 upstream merge-base 属于新增的未受管文件，因此本次变更范围触发更多登记诊断。未刷新架构基线、未新增这些业务源文件，也未借改名改变其依赖。不能把这个门禁写成通过。
- 额外执行的 `adapters/tests/mcp-config-source-registry.test.ts` 有 1/12 失败：共享插件配置源的虚拟夹具未得到预期 plugin server。该测试和相关产品路径无改名差异；临时夹具诊断改动已撤回，不借此次改名修改插件运行逻辑。
- 已定位并修复开发启动提前删除 `out` 的问题：`pre-dev` / `pre-dev:local-cli` 改为只清除 ready marker，保留现有入口供构建期间使用，正常启动仍等待重新编译后的全部 marker。`devStartupReadyState` 4 条测试通过，临时目录验证 marker 重置不删除入口文件。已重建 Main/Host/Preload/Scheduler 等产物，真实 Electron 启动通过。未调整用户正在运行的进程或自动重启。
- 本次验证不覆盖全部桌面会话、SSH/WSL 或真实企业后端联调；不宣称全量 E2E 通过。内部 `zcode` 命令/包/协议兼容标识、第三方 Computer Use producer 的二进制名称与官网地址保留，不作为第二种产品。

## 生效方式

用户自行重启桌面开发进程或使用新构建。新目录不带旧会话、设置、账号缓存或登录状态，需要重新企业登录。旧 `.zcode`、ZCode/Dev/Preview 目录及旧系统凭据保留，不迁移、不读取、不删除。

## 启动迁移校验修复

用户提供的启动诊断在数据库副本上复现为 `0006_default_workspace_tasks` checksum 不一致。历史迁移 SQL 中 `.zcode/workspace/default` 属于已发布的不可变输入，必须原样保留；它仅匹配当前数据库内的路径字段，不读取旧目录。

- 恢复 0006 原始 SQL 与校验值 `688bfe3cb7548ffb5ccbade2f5d71c05b14452a2aa32e5ace2e60f313680eaa4`，不修改用户账本，不跳过校验。
- `.yzcode/workspace/default` 使用追加的 `0012_yzcode_default_workspace_tasks` 迁移，同样仅解除首次自动创建、未编辑、单 root 默认容器中的任务组织归属，保留会话事实、置顶/归档/未读/执行目录与用户创建或编辑的项目。
- 错误类型提供稳定 `checksum_mismatch` kind，Worker 透传迁移 ID，避免退化为 `sql_failed`。
- 回归必须覆盖冻结校验值、旧账本兼容、追加迁移幂等、编辑项目保护、任务字段保持和 checksum 分类；在用户数据库副本及完整 Host 存储准备入口执行，不以登录页验收代替数据库启动。

### 本次修复验证结果

- 修改前工程回归两项均失败，分别证明 0006 校验值漂移与 `sql_failed` 错误分类；修复后两项通过。
- `work/startup-failure/verify.ts`：用户日志包数据库副本与新空库均到达 ready；历史任务和旧迁移账本保持不变，0012 只记账一次；合成自动默认项目正确解除归属，编辑/新建/多 root 项目不变，置顶/归档/未读/执行目录保持。
- `work/startup-failure/host-worker-smoke.mjs`：实际编译的 Host tasksStorageWorker 在 Electron Node 中连续两次成功，然后 CLI 聊天库存储准备协议成功；合成篡改副本返回 `checksum_mismatch` 与精确迁移 ID。
- `work/startup-failure/post-login-smoke.mjs`：真实 Electron、隔离 HOME、用户日志包数据库副本，测试进程内注入合成员工认证状态，进入项目侧栏与会话输入区；pageErrors 为空。未调用真实账号登录、未修改生产认证逻辑、未触碰原始数据库。
- Desktop tsup、CLI 构建、完整类型检查和 Lint 通过（0 warnings / 0 errors）。架构检查仍为已有 37 条登记诊断，未新增诊断。
- 当前窗口旧 Host PID 36156 的 chunk-HWCQZXOI 持续报旧 checksum；编译不会替换已加载模块，需要用户完整退出并重启开发命令。仅刷新 Renderer 不能更新 Host。未自动重启用户应用。
