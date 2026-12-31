# YZCode 项目架构与技术栈

> 依据仓库当前源码、workspace 配置、包清单、入口文件、`README.md`、`AGENTS.md` 与架构策略整理。本文描述代码结构和职责，不代表每个可选运行模式都已在当前环境启动验证。

## 1. 项目概览

YZCode 是一个 TypeScript/JavaScript AI 编程工作台单仓库，当前主要交付形态包括：

- **桌面应用**：Electron 桌面端，承载主窗口、Host、渲染 UI、原生能力及打包资源。
- **Web 应用**：浏览器 UI 和配套 Node 服务端；同一服务也支持 Agent/CLI 及远程连接场景。
- **命令行产品**：独立的 ZCode CLI/TUI/Agent runtime 工作区，具有自己的分包、构建和测试体系。
- **共享能力**：业务服务、协议和类型、RPC、客户端连接器、模型 Provider、UI 组件、插件 API 等。

仓库采用 pnpm workspace。根 `package.json` 标识产品版本 `4.2.0`，`apps/zcode-cli` 是 workspace 子项目，内部包分别发布/构建。根 Node 与 pnpm 版本由 `mise.toml` 固定为 **Node 24.14.0**、**pnpm 10.33.2**。

## 2. 系统分层

```mermaid
flowchart TB
  subgraph Product[产品入口与平台适配]
    Desktop[Desktop Electron\nMain / Preload / Host / Renderer]
    Web[Web React\n浏览器平台适配]
    ServerCLI[Server CLI\n独立服务启动器]
    AgentCLI[Agent CLI / TUI\n命令行产品]
  end
  subgraph Presentation[界面层]
    UI[共享 UI\nReact 组件 / hooks / Zustand]
    TUI[TUI 交互界面]
  end
  subgraph Application[应用与业务服务层]
    Services[Services\n会话、项目、设置、文件、插件等]
    Core[CLI Core / Bootstrap\nAgent 编排与启动组装]
    SessionControl[Session Control\n会话控制领域与应用规则]
  end
  subgraph Infrastructure[连接器与基础设施]
    Client[Client SDK\nMessagePort / WebSocket / 远程访问]
    Server[Server\nHTTP / WebSocket / stdio / SSH 远程]
    Provider[Provider / Provider Node\n模型配置与 Node 运行适配]
    RPC[RPC\n通道、协议、序列化、代理]
    Storage[Adapters\n文件、SQLite、进程、平台 IO]
  end
  subgraph Contracts[共享契约]
    Shared[Shared\n协议、类型、平台接口、校验]
    PluginAPI[Plugin API\n插件扩展契约]
  end
  Desktop --> UI
  Web --> UI
  AgentCLI --> TUI
  Desktop --> Services
  Web --> Client
  UI --> Services
  UI --> Shared
  Services --> SessionControl
  Services --> Provider
  Services --> RPC
  Services --> Shared
  Client --> RPC
  Client --> Shared
  Server --> Services
  Server --> Client
  Server --> Shared
  Core --> Storage
  Core --> Provider
  Core --> Shared
  RPC --> Shared
  Desktop --> PluginAPI
```

图表达主要职责与依赖方向，不表示所有包间的每条具体 import。实际依赖治理以 `architecture-policy.yaml`、包公开入口及对应模块契约为准。

### 2.1 按层说明

1. **产品入口/平台层**：`packages/desktop`、`packages/web`、`packages/server`、`packages/zcode-server-cli`、`apps/zcode-cli/packages/cli`。处理 Electron、浏览器、HTTP 进程、终端等运行环境入口。
2. **呈现层**：`packages/ui` 是桌面和 Web 共用的 React 应用 UI；CLI 的 TUI 位于 `apps/zcode-cli/packages/tui`。界面通过 hooks、服务接口和平台抽象工作。
3. **应用服务层**：`packages/services` 承载大部分产品业务服务；`apps/zcode-cli/packages/core` 与 `bootstrap` 组织 CLI Agent 的核心流程和依赖装配；`packages/session-control` 提供分层会话控制能力。
4. **连接与基础设施层**：`packages/client` 负责服务访问和传输连接；`packages/server` 实现服务接入、远程和协议终止；`packages/rpc` 提供跨边界 RPC；Provider packages 连接模型能力；CLI adapters 落地存储、文件和运行时 IO。
5. **契约/共享层**：`packages/shared` 放跨端协议、运行时类型、平台抽象和安全/远程契约；CLI 的 `contracts`/`shared-types` 及 `packages/plugin-api` 提供各自公开契约。

## 3. 主要模块清单

### 3.1 产品与运行入口

| 模块       | 位置                          | 主要职责                                                                                                                                                                                                     |
| ---------- | ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Desktop    | `packages/desktop`            | Electron 应用、窗口生命周期、主进程、Preload bridge、Host、Renderer、原生进程、升级和跨平台打包。源码明确分为 `src/main`、`src/preload`、`src/host`、`src/renderer`，并有 extension-host、scheduler 等子域。 |
| Web        | `packages/web`                | 浏览器端入口和平台实现；包括认证、会话分享、分享管理、Web 远程控制等功能域。通过 `@zcode/ui` 复用主体界面。                                                                                                  |
| Server     | `packages/server`             | Node 服务入口；Hono HTTP/WS 服务、stdio 服务、远程 SSH/连接/握手/部署，以及 Source Server 能力。可承载 Web 静态资源和工作区 Agent 服务。                                                                     |
| Server CLI | `packages/zcode-server-cli`   | 独立 Server 启动、参数解析与进程管理入口。                                                                                                                                                                   |
| Agent CLI  | `apps/zcode-cli/packages/cli` | `zcode` Agent CLI 命令入口，负责命令路由、参数解析、构建为 `zcode.cjs`；根发行命令还可分流到 TUI/Web。                                                                                                       |
| TUI        | `apps/zcode-cli/packages/tui` | 终端交互界面。                                                                                                                                                                                               |

### 3.2 共享产品能力

| 模块            | 位置                       | 主要职责                                                                                                                                                                                                                                                                                                        |
| --------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Shared UI       | `packages/ui`              | 共享 React 页面、对话、输入、文件树、终端、任务、设置、插件界面、远程控制、hooks、i18n、Zustand stores 和基础组件。                                                                                                                                                                                             |
| Services        | `packages/services`        | 面向应用的服务集合。目录覆盖 session/zcode-session、project/project-storage、file/fs、terminal、settings/storage、provider/model-provider、plugins/extensions/skills、remote projects/sync、MCP、Git、telemetry、credential、feedback、memory、voice、task groups 等。它为 Host/UI 提供有边界的服务接口和实现。 |
| Client SDK      | `packages/client`          | 服务客户端与远程服务访问；支持 MessagePort、WebSocket 等传输和协议桥接。                                                                                                                                                                                                                                        |
| RPC             | `packages/rpc`             | 跨进程/线程/连接的通道、IPC、代理通道、远程连接、协议、buffer、序列化及日志中间件。                                                                                                                                                                                                                             |
| Provider        | `packages/provider`        | 模型 Provider 的跨运行时配置/类型/公共能力。                                                                                                                                                                                                                                                                    |
| Provider Node   | `packages/provider-node`   | Provider 的 Node 端实现和运行时能力。                                                                                                                                                                                                                                                                           |
| Session Control | `packages/session-control` | 有明确 contract、domain、application 分层的会话控制逻辑；供桌面/CLI 集成。                                                                                                                                                                                                                                      |
| Plugin API      | `packages/plugin-api`      | UI Plugin 的公开 API、扩展接口和工具支持。                                                                                                                                                                                                                                                                      |
| Design Runtime  | `packages/design-runtime`  | 浏览器设计模式注入页面使用的运行时。                                                                                                                                                                                                                                                                            |
| Web Share       | `packages/web-share`       | 分享体验相关的独立 Web 包。                                                                                                                                                                                                                                                                                     |
| Stream Animate  | `packages/stream-animate`  | 流式内容显示/动画辅助能力。                                                                                                                                                                                                                                                                                     |

### 3.3 CLI 与插件工作区

`apps/zcode-cli` 是嵌套 pnpm/Turbo 工作区，除入口包外主要包含：

- **核心与组装**：`core`（Agent 核心、工具、运行时）、`bootstrap`（运行时装配）、`contracts`、`shared-types`、`adapters`。
- **模型和执行基础设施**：Node REPL host、telemetry、debug、i18n、swift-bridge。
- **内置能力插件**：Browser Use、Design、Documents、PDF、Presentations、Spreadsheets、Image Search、Plugin Creator、Skill Creator、Superpowers、Visualization、ZCode Guide、ZCode Sites、ZCode CUA、Android/iOS Simulator 等。
- **工作流**：`dynamic-workflow` 与 `dynamic-workflow-runtime`。
- **验证与工具**：`tools/provider-regression`、`tools/prompt-trajectory`、`tools/typescript`，以及 e2e fixtures。

插件包自身提供能力/资源；共享执行宿主（如 Node REPL host）承载运行面。具体插件是否默认启用、可用范围及发行物覆盖以各插件 manifest、构建配置和运行模式为准。

### 3.4 工程与交付支撑

- `scripts/`：bootstrap、构建/打包、开发启动、架构检查、生成器、测试门禁和发行辅助。
- `config/`：产品和内置配置。
- `specs/`、`docs/`：功能规格、测试约定、设计与运维文档。
- `third-party/`、`NOTICE.md`：第三方声明、打包审查材料。
- `packages/e2e-report`：端到端测试报告构建/呈现支持。
- `packages/formal-proof`、`packages/model-option-map`、`packages/zcode-cua`：形式化/模型映射/CUA 等专项能力。
- `packages/android`：仓库中的 Android 工程，使用 Gradle Kotlin DSL；不是根 pnpm workspace package。

## 4. 技术栈

| 领域          | 技术/工具                                                                       | 仓库证据与用途                                                                                                  |
| ------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 语言          | TypeScript、JavaScript (ESM)、少量脚本语言                                      | 主体包使用 TypeScript；Node 运行环境为 24.x。                                                                   |
| Monorepo      | pnpm workspace；CLI 子工作区使用 Turbo                                          | 根 `pnpm-workspace.yaml` 管理 packages、apps/dev-docs、zcode-cli 及其子包。                                     |
| 桌面          | Electron、React、Vite、tsup                                                     | `packages/desktop` 的 main/preload/host/renderer 和桌面构建。                                                   |
| Web UI        | React 19、Vite、Tailwind CSS 4                                                  | `packages/web` 与共享 `packages/ui`。                                                                           |
| UI 状态/组件  | Zustand、Radix/shadcn 风格组件、Lexical、xterm.js 等                            | 对话输入、编辑器、终端、图表、文档/表格/演示预览等。                                                            |
| HTTP/WS       | Hono、`@hono/node-server`、`@hono/node-ws`、`ws`                                | `packages/server` HTTP/WebSocket 服务。                                                                         |
| RPC/进程通信  | 自研 `@zcode/rpc`、MessagePort、WebSocket、stdio                                | Desktop Host、Renderer、Web、Server 之间的消息和请求。                                                          |
| AI/Agent      | CLI 自有 runtime/core、Provider 集成、MCP、ACP SDK、插件机制                    | 模型调用、工具执行、Agent 会话和扩展。UI 依赖 `ai` 等流式呈现/协议库；不同入口的 Agent 执行职责应以各自包为准。 |
| 本地系统能力  | Node.js APIs、`node-pty`、SSH2、系统密钥存储等                                  | 终端、文件/进程、凭据和远程工作区功能。                                                                         |
| 数据与存储    | 服务层持久化；CLI 使用 Node `node:sqlite` 的 SQLite adapters                    | CLI session store 可直接看到 SQLite 实现；桌面/服务存储细节需按具体服务进一步追踪。                             |
| 校验/构建质量 | TypeScript project references、Oxlint、Oxfmt、Vitest/Node test、WebdriverIO/E2E | 根脚本与包级脚本定义检查、格式、工程测试和桌面 E2E。                                                            |
| Android       | Gradle Kotlin DSL                                                               | `packages/android` 独立 Android 工程。                                                                          |

## 5. 典型运行路径

### 5.1 桌面应用

```text
Electron Main / Preload
        ↕ window-scoped Host 与 RPC/IPC
共享 UI Renderer → UI hooks → Services
                              ↓
                   Provider / 文件 / 进程 / 存储
```

Main 侧拥有窗口、原生操作、进程调度和消息转发边界；业务会话状态由 Host/服务/Agent 运行时对应 owner 管理。Renderer 使用平台 service contract，不直接实现 Node 原生 IO。

### 5.2 Web 应用

```text
浏览器入口 packages/web
   → 浏览器平台适配 + Client SDK
   → HTTP / WebSocket
   → packages/server
   → Services + Agent/工作区运行能力
```

Web 和 Desktop 共用 `packages/ui` 的主要界面组件，但平台能力分别通过 platform/service adapter 注入。Web 服务可同时承载静态页面、API 与 WebSocket。

### 5.3 CLI/TUI

```text
zcode CLI → 参数与命令入口 → bootstrap 装配
                           → core Agent/runtime/tools
                           → adapters (SQLite、文件、模型与系统 IO)
                           → TUI 或非交互输出
```

CLI 也可由根发行入口分流启动本机 Web 模式；它与 Electron 桌面启动链路不同。

### 5.4 远程连接

Desktop/CLI 通过 Server、SSH/WSL 及远程协议访问工作区。共享协议承载 workspace identity、握手、远程目标和流/快照相关类型；远程服务负责连接/转发/部署适配。桌面连续流与移动 Web 远控可恢复/重放链路语义不同，修改相关模块时要分别核对。

## 6. 架构约束与开发导航

- 新增或改变 App 行为前先维护对应 spec，并定义可观察验收和回归路径。
- 代码改动前后按仓库约定运行 `pnpm architecture:check --changed`；跨模块或所有权不清时读取模块 context。
- 依赖方向遵循公开契约：低层共享契约不反向依赖 UI/平台入口；跨包使用公开入口，避免导入另一模块实现细节。
- 领域逻辑保持纯；涉及 IO、数据库、MessagePort、timer 等具体运行设施的实现归入 adapters/平台服务边界。
- Electron Main 不承载 task/session 业务状态；UI 通过 services/platform service 工作；不要另造与既有 Host、队列或远程连接并行的状态所有者。
- `workspaceIdentity` 用于隔离身份，`workspacePath` 用于本地文件操作。远程链路须保留 identity 与 remote session 关联。
- App 业务单测已退役；不要新增 App 业务单测。按行为选择工程测试、CLI/CUA tests、E2E 或运行时验收。
- React 组件/hooks 变动需要按仓库规定执行 Oxlint 并复核 hooks 诊断；根级 `pnpm typecheck`、`pnpm lint` 是工程改动的必需门禁。

## 7. 目录速览

```text
YZCode/
├─ apps/
│  ├─ dev-docs/                 # 开发文档站点
│  └─ zcode-cli/                # CLI/TUI/Agent 子工作区与官方插件
├─ packages/
│  ├─ desktop/                  # Electron 应用
│  ├─ web/                      # 浏览器入口
│  ├─ server/                   # HTTP/WS/stdio/remote 服务
│  ├─ ui/                       # Desktop/Web 共享 UI
│  ├─ services/                 # 应用业务服务
│  ├─ shared/                   # 跨端协议、类型和契约
│  ├─ client/ rpc/              # 客户端与通信框架
│  ├─ provider/ provider-node/  # 模型 Provider 能力
│  ├─ session-control/          # 会话控制分层模块
│  ├─ plugin-api/               # 插件 API
│  └─ ...                       # CUA、Web Share、工具与专项包
├─ specs/                       # 产品行为规格
├─ docs/                        # 设计、测试、运行与专项文档
├─ scripts/                     # 开发、构建、检查和发行脚本
├─ config/                      # 产品配置
└─ third-party/                 # 第三方声明与材料
```

## 8. 阅读入口

- 仓库功能与启动：[`README.md`](../README.md)
- 贡献和架构规则：[`AGENTS.md`](../AGENTS.md)
- 架构依赖策略：[`architecture-policy.yaml`](../architecture-policy.yaml)
- 包依赖图：[`dependency-graph.mmd`](../dependency-graph.mmd)
- CLI 使用及能力边界：[`apps/zcode-cli/docs/usage/README.md`](../apps/zcode-cli/docs/usage/README.md)
- 桌面/Web UI 规范：[`DESIGN.md`](../DESIGN.md)
- Web 插件接口：[`UI_PLUGIN.md`](../UI_PLUGIN.md)

---

**维护建议**：包目录、公开入口和架构策略变化时更新本文件；涉及某个具体业务模块时，继续查看该模块的 `contract.ts`、spec、实现和调用方，避免只依据本总览作边界判断。
