# 技术方案设计文档

## 1. 方案概述

### 最新企业专管策略

本节覆盖早期“保留本地 API Key 和现有调用”的阶段安排。Desktop Host 在装配 Local Services 时固定启用 enterpriseManagedModels；ProviderConfigRuntime 使用空的只读配置源与拒绝写入的 Personal Repository，不构造本地配置文件运行时，不导入、轮询或提供历史 Key。Provider Registry 不能出现旧模型，Facade 不装配用户写目标，配置分发源/目标同样拒绝旧配置同步。Server/独立 CLI 的默认装配不变。

UI 设置页仅投影 Main 的 bootstrap 模型/MCP 目录；移除 EnterpriseApiKeySettings 和本地编辑依赖。模型选择投影丢弃所有旧 Provider、effectiveSelection 与 preferredSelection；发送门在授权校验后明确提示企业代理尚未接入，不能按相同 providerId/modelId 复用本地 Key。Main 仍独占认证事实，Host 独占模型配置与写入策略，UI 只读投影。

```text
Desktop Host 固定企业策略 → 空只读配置源 → Registry 无本地模型 → 写入/配置分发拒绝
Main bootstrap → UI 企业目录只读展示 → 发送检查 → 代理契约未接入，拒绝调用
历史本地文件 → 不读取、不迁移、不删除正文、不参与执行
Host → 独立空配置文件 → Agent 保留桌面基础能力，不恢复旧模型
```

按依赖边界分阶段替换认证与配置来源，避免把模型 runtime 和 UI 页面一起删除：

1. **认证适配层**：新增企业 HTTP auth/bootstrap client、响应校验、Token 安全存储与会话恢复；桌面入口及 provider 注入切换到企业登录。
2. **配置投影层**：把企业 employee、MCP/Agent、modelCapabilities、featureFlags 投影为 UI 现有契约；维护 configRevision 与最近一次有效 bootstrap 快照。
3. **页面剥离层**：移除官方 profile、usage、Coding Plan、entitlement、权益和营销入口；保留普通设置、用户自填 API Key 和会话模型 selector。
4. **官方认证拆除层**：企业认证完整可用后，移除 Z.ai/BigModel OAuth provider、浏览器回调、官方账号同步和 CLI OAuth 初始化/轮询。
5. **数据清理层**：从 OS credential store 删除官方 OAuth access/refresh token；清除官方账号和套餐缓存，不触碰 provider API Key 与普通设置。

先做引用图盘点及 adapter seam，再逐层修改。不能通过全局替换或删掉认证类型来绕过仍依赖它的 updater、provider 或启动代码。

## 2. 技术选型

- 沿用 TypeScript、Electron IPC、现有 Service/Platform adapter、Zod schema、pnpm 与 fetch/HTTP 基础设施。
- 企业 Token 使用 Desktop Main 进程管理的 OS 安全凭据能力；Renderer、localStorage 和普通 settings 文件不持有 Token。
- 企业后端 base URL 由企业构建配置注入，不在登录页提供编辑入口。
- 不新增网络或认证依赖，先复用仓库已有 HTTP、secret storage 和版本检查封装。

## 3. 模块划分

- **Desktop Main / preload / platform**：安全凭据写入、读取、删除；认证 IPC；登录、退出和 deep-link 旧 OAuth 路由移除。
- **UI auth/session**：登录表单、启动恢复、401/离线状态和员工资料投影；清理官方头像、账号、个人套餐视图。
- **bootstrap/config**：`mcpAgents`、`modelCapabilities`、`featureFlags` 与配置版本；最近有效快照持久化及失效策略。
- **CLI/bootstrap**：移除官方浏览器 OAuth 初始化与轮询；保留 CLI provider API Key 和普通模型配置能力，后续由企业运行模式适配 bootstrap。
- **官方套餐/营销域**：移除官方用量、subscription、entitlement、benefit、Coding Plan 页面/入口及专用事件追踪，不删除通用 token usage 统计（它用于上下文管理和会话呈现）。
- **模型 runtime**：第一阶段保持现有 provider/API 请求实现；selector 数据源改接企业目录并加授权可调用状态门。企业模型代理待独立契约。

## 4. 数据流 / 接口协议说明

企业接口来自前端对接文档：

| 路径                              | 请求                                                     | 处理                                                                 |
| --------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------- |
| `POST /api/desktop/auth/login`    | username、password、deviceName、platform、desktopVersion | 200 `data.accessToken` 与 employee；Token 写 OS credential store     |
| `GET /api/desktop/auth/me`        | Bearer Token                                             | 200 校验会话；401 清 Token 并回登录                                  |
| `POST /api/desktop/auth/logout`   | Bearer Token                                             | 本地先清 Token；撤销失败进入安全重试队列                             |
| `GET /api/desktop/bootstrap`      | Bearer Token                                             | employee、configRevision、mcpAgents、modelCapabilities、featureFlags |
| `GET /api/desktop/config/version` | Bearer Token                                             | 返回 configRevision；每 5 分钟轮询，变化后拉 bootstrap               |

响应统一为 `{code,msg,data}`。成功 `code=0`；失败码与 HTTP 状态码一致。401 视为会话无效；500/网络失败保留 Token 与上次有效配置并重试。模型目录不含 provider 凭据，API Key 不由企业 bootstrap 下发。

持久配置区分 enterprise bootstrap cache 与 user provider API Key。企业目录缓存仅供展示，不代表当前授权；无可验证授权时请求前拒绝调用。

## 5. 主流程 + 异常流程、重试策略

- 提交交互由 Gate 的既有 `busy` 状态控制，不新增认证状态；Main 仍是认证事实的唯一所有者。`requestPending` 同步拒绝重复命令，revision 拒绝迟到快照。时序如下：

  ```text
  点击登录/Enter → Gate 校验与请求锁 → busy=true，整页加载（隐藏表单）
                                  → Main login/me/bootstrap → revision 快照
                                      ├─ ready/offline + 配置 → 工作区
                                      └─ 失败/异常 → busy=false → 表单与错误
  ```

- 登录请求失败：400 展示字段或认证错误；500 提示重试，不写 Token。
- `/auth/me` 401：清除企业 Token，进入登录页；500/网络故障保留 Token 和企业配置缓存，允许已有有效配置离线进入并重试。
- bootstrap/version 请求失败：保留上次有效快照，不覆盖成空数据；退避重试，恢复后按 revision 同步。
- logout：立即从安全凭据存储删 Token 并切回未登录态；撤销请求失败写受限的非敏感重试记录，不保存 Token 到普通文件。
- 用户切换/禁用：401 后清理本地企业 Token 和仅属于当前用户的企业身份缓存；不得清理 provider API Key。
- 模型授权过期或企业服务不可达：模型目录可只读显示；发送前拒绝新请求，不回落到官方 OAuth 或绕过企业授权。

## 6. 外部依赖清单

- 企业服务：上述 5 个 endpoint；TLS 与固定企业 base URL。
- OS 凭据存储：复用现有 Electron secure credential adapter。
- 暂缺：企业模型调用 proxy endpoint、流式响应格式、MCP/Agent `entryUrl` 的访问认证方式、桌面更新包签名/下载信任契约。这些不应由前端猜测。

## 7. 安全、权限、性能方案

- Token 只由 Main/安全 adapter 存取；不打日志、不写普通 JSON/settings/localStorage、不通过普通 UI state 导出。
- 登录密码只用于登录 POST，不持久化、不打印、不加入异常上下文。
- 企业模型授权服务不可达时 fail-closed：目录展示不等于调用许可。
- 清理仅命中官方 OAuth token/refresh token 与官方账号/套餐 cache key；保留用户自建 provider credential key。清理按明确白名单执行并验证目标 key 集合。
- 配置轮询 5 分钟；revision 不变时不拉全量 bootstrap；失败保留快照。
