# 需求变更记录

| 版本 | 变更时间   | 变更内容                                                                                                                                                                                                                                                                                          | 变更原因                                                             | 影响范围                                                                                                                       |
| ---- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| V1.0 | 2026-12-25 | 新增 Desktop 企业认证与官方账号服务剥离需求：员工密码登录、OS 安全 Token、me/bootstrap/config-version 同步；清理官方 OAuth token/refresh token/账号缓存；移除官方个人资料、套餐、权益和用量页；保留普通设置、用户自填 API Key、会话模型选择器和桌面核心。模型调用保持当前链路，代理契约另行补充。 | 企业版接入独立企业认证与统一模型能力目录，停止依赖官方个人账号服务。 | Desktop UI、Main/preload/platform、认证与 bootstrap services、设置缓存、CLI OAuth 初始化、官方账号/套餐/营销页面、测试和文档。 |

## 需求确认时的实施基线（历史记录）

- 尚未开始代码实施；本文件记录已确认的需求基线。
- 当前官方 OAuth 和企业登录并存到企业认证替换完成；用户已要求立即清除官方 token、refresh token 和官方账号缓存且不备份，保留 user provider API Key。执行清理属于实施项，当前尚未执行。
- 企业后端前端契约见用户提供的 `enterprise-server/docs/需求/Desktop企业登录与启动引导/前端对接文档.md`。
- 已识别契约缺口：模型代理 URL/协议/流式契约、Token 过期/续期契约、logout 失败后的安全撤销重试方案、MCP/Agent entryUrl 的认证方式、更新包信任/签名细节。首阶段不猜测模型代理；Token 按不透明长期值处理，401 后重新登录；logout 本地先清 Token。

## 需求确认时的初始验证状态（历史记录）

- 文档确认前未实施代码变更。
- `packages/ui/src/remote-connection-flow/index.ts` 与 `packages/ui/src/workspace-file-tree/WorkspaceFileTree.tsx` 有本会话前段针对运行时错误的修改；它们不是本需求的认证剥离实施。
- 企业 API 尚未在 Desktop 接入；认证、bootstrap、模型授权与离线启动验收均待实现后验证。

## 登录交互修复

- 企业认证 Gate 已接入；本次调整提交交互：点击登录或按 Enter 后，直接复用整页启动加载界面，隐藏表单，避免先看到密码清空。
- 复用既有请求锁和 busy 状态拦截重复提交；Main 继续拥有认证状态。失败返回表单并显示错误、保留用户名，成功进入工作区。输入框和按钮保持 40px。
- 浏览器运行验证：`node work/enterprise-auth/login-loading-check.mjs`，使用 headless Edge 与模拟认证端口，覆盖延迟响应、重复提交、Enter、认证失败、IPC 异常及成功进入；未操作实际员工会话，不代表真实认证接口联调。
- 本次 Lint（0 告警/0 错误）、组件格式检查与全量 `pnpm typecheck` 通过。首轮类型检查缺失 desktop app-control-navigation 声明产物，重新生成后复查通过。架构检查前后均为同样 9 项既有问题，无本次新增。官方模块完整物理剥离不属于本次交互修复的完成声明。

## 登录页样式优化

- 沿用项目 Logo、语义配色、字号与 Input/Button，改为轻量居中表单；去掉独立卡片边框，补充欢迎标题、输入占位与管理员说明，错误使用现有危险提示色。
- 输入框和按钮保持 40px；登录提交立即加载的行为保留。矮窗口下表单独立滚动，标题栏拖动与窗控保持在可见区域，表单不可拖动。
- `node work/enterprise-auth/login-visual-check.mjs`：深浅主题 × 四种窗口（390×600、960×760、1280×800、600×400）共 8 组布局通过，核验输入点击、Tab 焦点、40px 高度、横向溢出与滚动后窗控；已查看深浅主题和窄窗截图。
- `node work/enterprise-auth/login-loading-check.mjs`：提交加载、重复提交拦截、Enter、认证失败/IPC 异常恢复与成功进入通过；使用模拟端口，未操作真实员工会话。
- 全量 `pnpm typecheck`、Lint（0 告警/0 错误）和组件格式检查通过；架构检查仍为相同 9 项既有问题。

## 企业专管模型配置（覆盖早期保留本地 Key 的阶段安排）

- 删除 `EnterpriseApiKeySettings` 本地编辑器，替换为 `EnterpriseModelSettings`：只读展示企业 bootstrap 的模型与 MCP/智能体，不挂载 Provider 表单、不读取 Provider Settings、不允许新增 Key/Base URL/模型。
- Desktop Local Host 固定 `enterpriseManagedModels`，使用空的只读配置源，不读取、迁移、轮询历史 Provider 文件，不装配 Facade 用户写目标；停止本地凭据配置分发及目标导入。独立 CLI/Server 的默认装配不受该 Desktop 选项影响。
- Agent 启动改用独立空模型配置，不向子进程传入旧 Personal 路径。历史文件未物理删除，不读取/输出其中密钥。模型选择的候选、默认选择与有效选择均不复用本地数据，刷新回执和加载中缓存同样收紧。
- 企业代理契约尚未接入，匹配同名 provider/model 也不能使用旧 Key；发送明确拒绝。企业目录可只读展示，当前没有可执行企业模型。本次不修改 enterprise-server。
- 运行层集成：`pnpm exec tsx work/enterprise-auth/managed-model-smoke.ts` 通过，覆盖坏格式历史文件不读取、旧导入与官方账号源不访问、空 Registry、Facade/Repository 写入拒绝、同名配置不复用、Agent 独立空文件可加载、历史合成文件保持原状。
- 浏览器：`node work/enterprise-auth/model-settings-check.mjs` 的深浅主题 × 在线/离线/空目录共 6 场景通过，本地服务访问次数为 0，无输入编辑控件；登录交互回归通过。认证集成 `packages/desktop/scripts/enterprise-auth-smoke.mjs` 通过。
- 全量类型、Lint（0 告警/0 错误）、受影响组件格式检查、Desktop tsup 构建通过。架构检查仍为相同 9 项既有问题，无本次新增。未执行真实员工模型调用联调或完整 Desktop/SSH/WSL E2E。
- 已构建新的 Host，需重启 Desktop 生效；不自动重启用户当前应用。

## 移除缺模型配置横幅

- `ChatErrorBanner` 按三种稳定缺模型配置错误码统一隐藏；Composer 复用同一过滤规则，不再产生空白容器或横幅曝光。
- 删除此横幅的升级/本地模型配置按钮、图标依赖和 SessionPane → Composer → Banner 专用回调。其他错误、详情、反馈、重试与模型调用限制保留。
- 浏览器回归 `node work/enterprise-auth/error-banner-check.mjs` 共 8 场景通过：三种缺配置错误码隐藏、历史不可用规则保留，当前不可用/企业代理/网络错误继续显示，普通错误消息不按文字误隐藏，详情仍可打开。
- Lint（0 告警/0 错误）、格式与 diff 检查通过；架构仍为同样 9 项既有问题。全量类型检查遇到 Desktop 构建后的 app-control-navigation 声明缺失，重新生成后复查通过。

## 帮助入口下线，保留更新

- 按用户最新要求，删除 `WorkspaceHelpMenuButton` 和问号图标，移除首页/任务/设置/自动化/插件市场的帮助下拉入口；删除专用漏洞 URL hook。共享日志/工具服务和原生系统菜单未在本次修改。
- 替换为受管模块 `desktop-update-ui` 的独立 `DesktopUpdateButton`，复用 Main 的更新状态、原 `CheckForUpdates` 命令和 production/Preview 显示策略。检查中/禁用时不可重复点击，下载中显示进度、下载后显示重启更新及版本。
- 更新订阅 hook 移入受管模块，维持先订阅后读初态、迟到快照保护和卸载清理。Windows/Linux 窗控保留，设置页为文字更新按钮预留拖动区边界。
- `node work/enterprise-auth/build-update-entry.mjs` 后执行 `node work/enterprise-auth/update-entry-check.mjs` 通过：深浅主题×中英文、命令转发、禁用、进度、重启文案、竞态、卸载、Preview/非桌面隐藏，以及 390/960 宽度自动化顶栏更新按钮与窗控无重叠。只记录合成命令，未执行真实更新。
- 全量 `pnpm typecheck`、Lint（0 告警/0 错误）通过。架构检查仍为同样 9 项既有问题，本次新增模块与 hook 已登记。未执行整套真实 Desktop E2E；原帮助菜单业务 E2E 仍需随其他入口下线范围一并整理，不将它们声明为通过。
