# YZCode 4.3.0 企业模型接入

## 已确认范围

默认 Responses，可手动切 Chat；单协议仅选其支持项。MCP 本轮仅解析、展示目录。先固定本地 2.0.0 契约 tarball，正式发布切 registry 同版；首个正式支持版本 4.3.0。个人 Provider/API Key 保持禁用，历史数据不读取。独立 CLI/Server 不自动获得 Desktop 凭据。

用户后续修正：企业 MCP 必须放入现有“MCP 服务器”栏目，不在模型设置展示。HTTP MCP（含财务 MCP）接通企业后端网关，Main 在请求时注入当前员工 Bearer Token；不把 Token 放进 bootstrap、Renderer/store、普通 MCP JSON。后端负责向上游签发短期 MCP JWT。stdio 的单项授权、运行配置、元数据注入另按其独立契约接入，不伪装 HTTP 或自动执行管理员命令。

企业 MCP 栏目使用现有 SettingsResourceGroupHeader/List 和图标角落状态点；分组标题“企业 MCP”，显示数量，逐项显示名称、后端介绍与真实运行状态。“已安装”及新建/导入/刷新操作保持在所有 MCP 分组最上方。无运行状态时展示待连接；下发成功或后台隔离验收通过都不等于当前 Agent 已连接。

构建约束：Desktop 源码目录不得存在与 TypeScript 源文件同名的编译 JavaScript；显式 `.js` 导入会优先解析该残留，使实际 bundle 与类型检查/tsx 验证的源码不同。tsup 配置加载时检查并明确拒绝这种同名产物；编译输出仅进入各自 outDir。验收须核对真实 Main bundle 包含 MCP 请求实现，并覆盖实际 Desktop Host 的连接链路。

## 所有者与执行链

Main 唯一拥有企业 Token、模型 Key、确认的目录/凭据快照与授权 generation。Renderer 只消费脱敏状态；Host/Agent 消费只读企业目录与执行引用，SDK 和工具循环仍属于 Agent。

```mermaid
sequenceDiagram
  participant A as Agent SDK
  participant H as Window Host
  participant M as Main
  participant E as Enterprise API
  participant P as CLIProxyAPI
  M->>E: bootstrap + model-credentials (version header)
  E-->>M: same configRevision candidates
  M->>M: schema + epoch validation, keyring, atomic install
  M-->>H: secret-free generation/catalog
  H-->>A: managed execution bindings
  A->>H: model request / pull / cancel
  H->>M: authenticated attachment request
  M->>P: fixed endpoint + Main-owned Bearer Key
  P-->>M: HTTP status / streaming bytes
  M-->>H: bounded chunks
  H-->>A: Response stream
```

身份与模型状态分离。没有 Key、pending、空目录不会导致企业登出。企业 401 撤销身份与模型授权；模型 401 只合并刷新一次凭据，尚未交付响应且可重放时原 HTTP 请求重试一次，不重跑 turn。换账号/登出撤销 generation 并取消请求；迟到结果不得安装。离线可展示缓存目录但禁止新调用。revision 不匹配有界重拉，未确认快照不开放执行。

模型请求绑定目录 ID+apiType+generation；Main 验证实际宿主归属、model、协议与版本，不接受任意上游 URL/Authorization。Key 不出 Main，不写普通配置、日志或错误体。桥采用按需读取、有界块，取消传递到上游，拒绝重定向。Chat/Responses 使用现有 SDK 与映射；不在失败后自动换协议。

## 验收和进度

- [ ] 固定契约包、v2/MCP/旧格式展示兼容、版本 Header、稳定错误与 426
- [ ] Main 模型状态、独立 keyring、配对 revision、generation 与重试
- [ ] 受管 Provider/只读目录/协议与能力绑定
- [ ] 本地 Agent—Host—Main 请求、流式、取消、401
- [ ] 模型选择器与协议切换，真实执行准入
- [ ] SSH/WSL 与多窗口隔离、清洁安装、4.3.0 构建
- [ ] 工程/CLI/浏览器集成回归、lint、typecheck、架构差异与构建

真实企业服务与模型代理联调、macOS 实机测试若不可用需如实标注，不以 fixture 代替上线验收。

### 2026-12-29 MCP 重启后仍失败的修复记录

- 真实 Desktop Host 复现 `protocol_negotiation_failed / Enterprise model transport unavailable`。隔离 Agent 能发现 12 个工具，因此不能把失败归因于后台未启动。
- Main bundle 实际加载源码旁旧 `session.js`，缺少 `openMcpRequest`；tsx 直接引用 `.ts` 的验证未覆盖打包解析差异。清理 enterprise-auth 内 12 个已核对的编译副产物，保留 TS 源码、用户配置与后端数据。
- tsup 加入企业认证目录同名 JS/TS 检查，残留存在时明确阻止构建；新增工程回归覆盖旧 JS、TSX 与独立 JS 模块。
- 验证：20 项构建工程测试通过；Desktop tsup 构建、根 typecheck 通过；Main sourcemap 指向 `session.ts`，产物包含 `openMcpRequest`；按 `.js` 导入的 Electron 验证返回 MCP HTTP 200。
- Lint 0 errors，4 条既有 work/enterprise-auth 临时脚本 warning；架构检查仍有 37 项既有发现，前后清单无变化。
- 未关闭用户应用；已运行的 Main 仍持有旧代码，需用户完整退出并启动后，再验收界面真实连接状态。HTTP 200 和隔离 12 工具发现不能代替该项最终验收。
