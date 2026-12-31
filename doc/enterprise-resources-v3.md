# 企业资源目录接入规格

依据：enterprise-server/docs/需求/MCP与智能体拆分及Desktop字段对接/Desktop端对接文档与接口.md。仅修改 Desktop 仓库。模型目录仍为 v2。

## 所有者与时序

```mermaid
sequenceDiagram
  participant UI as Renderer 投影
  participant Main as EnterpriseSession 唯一认证所有者
  participant API as 企业 API
  participant Host as Host / Agent 执行边界
  participant MCP as 本机 stdio 进程
  Main->>API: bootstrap (产品版本, Token)
  API-->>Main: 同 revision 的模型、MCP、智能体
  Main->>Main: 严格校验、按企业/员工缓存
  Main-->>UI: 无秘密目录与状态
  opt 在线目录中启用的 stdio 服务且未手动暂停
    Main->>API: 自动申请短期授权，下载或复用缓存包
    Main->>API: 校验包后复核授权与指纹
    Main-->>UI: authorized
    Host->>Main: initialize
    Main->>API: 解包后再次复核授权
    Main->>MCP: 启动子进程并握手
    MCP-->>Main: 初始化成功
    Main-->>UI: connected
  end
  Host->>Main: 读取当前目录 / MCP 请求
  Main->>Main: 当前员工、generation、资源授权检查
  alt HTTP
    Main->>API: 网关请求（仅 Main 注入员工 Token）
  else stdio
    Main->>MCP: 会话请求（注入服务短期凭据）
  end
  Main-->>Host: 无秘密响应
```

成功空目录替换旧投影；失败保留展示缓存并停止执行。401 清理身份；403 保留员工会话并标记资源不可用；404/409 刷新目录或重新授权；503 退避重试。auth/me 与 login 使用员工摘要。缓存只接受当前契约。迟到响应受 epoch/generation 检查，退出和换账号取消请求。

## MCP 与智能体

- mcpServices 仅 MCP；agentProfiles 仅 Desktop 配置。企业来源只读，以 UUID 定位，runtimeName 调用，不写 Markdown 或伪造 path。
- HTTP MCP 复用受控 Main 传输桥。可信 API 基址及 UUID 派生地址，校验下发 gatewayUrl；GET 405 为预期。
- 在线目录就绪或修订号变化时，Main 自动为已启用的 stdio 服务申请短期授权。手动断开后暂停自动连接，手动连接可恢复。程序包大小、摘要和授权校验通过后进入 `authorized`，此时还没有启动进程。收到 `initialize` 后才在独立目录解包，复核授权，再以 `shell=false` 启动子进程。每次 JSON-RPC 请求由 Main 注入短期凭据。续签时校验信任指纹、服务版本、执行配置修订号和包信息，不弹出本地信任确认框。
- 企业智能体最终工具权限为父会话权限与声明交集，denied 优先。none 显式禁用；MCP UUID 引用与原始工具名 allowlist 独立于内置工具。冲突、依赖撤销、固定模型不可用时禁止启动。运行提示词保留快照，后续请求仍须当前授权。设置页与企业 MCP 一样使用独立分组，标题为“企业子智能体”；“已安装”保持在最上方。

## 可重复验收

Main 的 stdio adapter 拥有真实 ChildProcess 句柄与独立 POSIX 进程组，关闭前捕获带身份的进程树并复用 services 的终止器；不访问 SDK 私有字段。Windows 只执行原生程序（可用 node.exe + 脚本参数），拒绝需要 cmd.exe 的 .cmd/.bat 配置。单会话失败只清理本会话；整体撤权关闭全部会话。请求注入短 JWT 后及完整响应均检查 10 MiB。并发建会话预占名额，异步创建目录后再次检查连接代际与取消状态。

各协议会话使用独立进程。握手完成后 Main 在本机发布 `connected`，连接状态仅在本机维护。单会话关闭不撤销其他会话。手动断开、换包或撤权会使旧连接及仍在等待的旧授权失效。Host 本地配置读取失败保留 built-in-fallback 语义，并可附带独立校验的企业 profiles。企业 profile 同时绑定员工身份，切换账号后不能复用旧实例。

本地模拟 API 验证当前目录解析/空目录/缓存拒绝、401 撤权、网络保留展示、HTTP MCP 地址绑定；隔离 MCP 进程只验证 initialize/listTools，禁止执行业务工具。企业智能体验证 none/allowlist/inherit、父权限交集、MCP 原名限制、命名冲突和撤权。stdio 验证平台、依赖、信任、续期、到期、退出和本机连接状态变化，确认无设备状态上报请求。Windows 实测与 macOS 待验分开记录；真实模型暂不联调。

## 实施记录

- [x] 当前 Desktop 契约同步/错误/缓存
- [x] HTTP MCP 目录与受控传输
- [x] 企业智能体只读展示与运行时权限
- [x] Windows stdio 自动授权、指纹复核、进程启动、续期和本机状态
- [x] 类型、Lint、架构差异与运行场景验收

在 YZCode 根目录运行 `pnpm --filter @zcode/desktop exec tsx scripts/enterprise-resources-smoke.mjs`，检查指纹变化拒绝、授权续期和进程回收。在同级 enterprise-server 根目录运行 `pnpm mcp:verify-desktop`，用隔离 PostgreSQL schema、回环 HTTP 服务和真实测试子进程验证两种传输、手动断开与恢复、换包、回滚和撤权。
