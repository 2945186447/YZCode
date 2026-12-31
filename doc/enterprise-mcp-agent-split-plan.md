# YZCode 企业 MCP 与智能体拆分及后端字段对接方案

状态：方案草案，待评审；本轮仅编写方案，未实施业务代码、数据库或接口变更。

已确认：智能体由 Desktop 执行；后端下发提示词、模型策略、工具权限与 MCP 引用。以下字段名、接口和限制凡标为“建议/新增”，均需前后端共同实现，不代表现有系统已支持。

## 1. 拆分结论与边界

| 对象     | 职责                                    | 后端管理入口           | Desktop 展示入口                  | 核心配置                      |
| -------- | --------------------------------------- | ---------------------- | --------------------------------- | ----------------------------- |
| MCP 服务 | 提供可调用工具及连接协议                | 服务目录 → MCP 服务    | MCP 服务器 → 企业 MCP             | HTTP 网关或 stdio、认证、超时 |
| 智能体   | 在 Desktop 中执行特定任务的子智能体配置 | 服务目录 → 智能体      | 子智能体 → 企业智能体（新增分组） | 提示词、模型、工具、MCP 引用  |
| 模型     | 提供模型能力与推理调用                  | 沿用模型目录与中转管理 | 沿用会话模型选择器                | 模型能力、协议、授权          |

关系为“智能体使用模型，可使用零到多个 MCP 服务”。一个 MCP 可被多个智能体引用，也可以供普通会话使用。它们应有独立管理页、类型契约、数据存储和状态含义；继续共用员工认证、部门发布规则和全局配置版本即可，无需拆成独立部署服务。

财务 MCP 保留为 MCP 服务，保留 ID、网关、部门发布和员工身份链路。不能为了显示在智能体列表而转换成智能体。如果未来要做“财务助手”，应另外创建智能体，填写财务提示词并引用财务 MCP。

远端通过 MCP 协议提供的“智能体工具”，在本方案中仍属于 MCP 服务。远程智能体执行协议不纳入本期。

## 2. 当前代码核对结果

| 核对点             | 当前事实                                                     | 本次方案要求                                           |
| ------------------ | ------------------------------------------------------------ | ------------------------------------------------------ |
| 后端存储           | `mcp_services.type` 同时允许 `mcp/agent`，共用连接与状态     | MCP 表最终只存 MCP；新增智能体配置表及关联表           |
| 后端下发           | bootstrap 使用混合 `mcpAgents` 数组，两类都带连接信息        | 拆为 `mcpServices` 和 `agentProfiles`                  |
| Desktop 添加智能体 | 名称、描述、提示词必填；支持模型、颜色、工具、项目指令注入   | 复用实际子智能体运行链路，增加企业配置来源与只读展示   |
| 智能体高级字段     | 类型中有权限模式、技能、MCP 名称引用、轮数等，表单未全部暴露 | 不能把“类型中存在”等同于“企业下发已接通”               |
| 运行时工具         | 空 allowlist 或 `*` 表示继承可用工具                         | 企业契约必须显式声明模式，不能把“禁用”映射成空数组     |
| 运行时 MCP 引用    | 使用运行时名称字符串，空集合可能走继承路径                   | 后端按 MCP UUID 引用；Desktop 解析名称并显式限制范围   |
| 企业智能体来源     | 严格 profile schema 仅有 built-in/project/user               | 新增企业来源元数据、加载与跨进程适配，不伪装成用户配置 |
| 企业 MCP           | 已有 HTTP 网关和 Main 员工 Token 注入链路                    | 保留；stdio 仍需完成执行授权与生命周期适配             |

源码依据：

- `packages/ui/src/settings/SubagentsSection.tsx`：当前表单和校验。
- `packages/services/src/subagents/subagentsService.ts`：创建校验与本地存储路径。
- `packages/shared/src/subagents-types.ts`、`subagent-profile.ts`：摘要与运行时配置。
- `apps/zcode-cli/packages/core/src/runtime/methods/subagent.ts`：工具、权限和 MCP 范围。
- `packages/ui/src/settings/McpServerForm.tsx`、`mcpSettingsShared.ts`：现有 MCP 表单。
- 后端 `migrations/010_mcp_catalog.sql`、`src/application/mcp/mcp-connection-config.ts`。
- 后端 `src/application/desktop/desktop-bootstrap.service.ts`、`packages/enterprise-contracts/src/index.ts`。

本方案基于静态源码核对，未进行本轮真实运行验收。

## 3. 两类对象共用的管理字段

下表适用于后台管理 DTO。Desktop 下发采用第 7 节精简契约，不把所有管理字段原样发给员工。

| 字段                  | 类型              | 必填/默认            | 用途与规则                                                        |
| --------------------- | ----------------- | -------------------- | ----------------------------------------------------------------- |
| id                    | UUID              | 服务端生成           | 稳定身份；改名不变                                                |
| code                  | string            | 可自动生成           | 业务编码，不可修改；MCP 沿用现有大写字母、数字、连字符，1–50 字符 |
| name                  | string            | 必填                 | 显示名称，支持中文；建议 1–100 字符                               |
| description           | string            | MCP 可空；智能体必填 | MCP 沿用最多 500 字符；智能体建议同上，说明适用任务               |
| status                | active / disabled | disabled             | 管理启停；启用前验证配置，不等于运行连接成功                      |
| sortOrder             | int32             | 0                    | 值升序，再用稳定 ID 排序                                          |
| departmentIds         | UUID[]            | []                   | 发布到指定部门；空表示不发布，绝不表示全员                        |
| remark                | string / null     | null                 | 仅管理端，沿用最多 200 字符                                       |
| version               | 正整数            | 新增，初始 1         | 单条对象版本，修改可执行配置、发布范围或启停时递增                |
| createdAt / updatedAt | ISO 8601 UTC      | 服务端生成           | 时间与审计                                                        |

部门授权继续沿用后端当前员工主部门规则。本次不顺带扩大到子部门、多部门或全员继承。员工身份、部门、授权范围均由后端查证，不信任 Desktop 传入的部门 ID。

## 4. MCP 服务字段

### 4.1 新增 MCP 的表单结构

分成“基本信息、连接方式、认证、发布范围”四部分。移除 `type=mcp/agent` 下拉；这个页面只创建 MCP。

| 字段                      | 类型                 | 必填/默认  | 当前基础与约定                                                            |
| ------------------------- | -------------------- | ---------- | ------------------------------------------------------------------------- |
| connectionType            | http / stdio         | 必填       | 已有；决定以下互斥配置                                                    |
| connection                | discriminated object | 必填       | 管理 API 可继续映射现有 connectionConfig；不得同时提交 HTTP 与 stdio 字段 |
| enterpriseJwtVerified     | boolean              | 现有门禁   | 保留现有企业 JWT 验证要求；展示为验证状态，不能仅勾选就声称实际握手成功   |
| secretHeaders / secretEnv | string map           | 按认证要求 | 单独写入秘密接口；查询只返回字段名和是否已配置                            |

### 4.2 HTTP：由后端网关连接上游

| connection 字段    | 类型                          | 必填/默认 | 规则                                                                                                |
| ------------------ | ----------------------------- | --------- | --------------------------------------------------------------------------------------------------- |
| url                | URL                           | 必填      | 上游 MCP 地址，仅后台维护；建议明确限定 http/https、禁用 URL 用户名密码；目的地址受部署访问策略约束 |
| transport          | streamable_http / sse         | 必填      | 表示后端到上游的协议；Desktop 到企业网关固定 Streamable HTTP                                        |
| authType           | none / bearer / custom_header | 必填      | 上游自己的认证方式，不是员工登录 Token                                                              |
| headers            | Record<string,string>         | {}        | 仅非敏感请求头；禁止覆盖企业认证及 MCP 会话/协议头                                                  |
| timeoutSeconds     | integer                       | 10        | 已有范围 1–60；明确作为连接/初始化阶段超时                                                          |
| toolTimeoutSeconds | integer                       | 120       | 已有范围 1–300；工具调用超时，与连接超时分开                                                        |

管理端另行配置 `secretHeaders`：bearer 模式使用服务自己的 Authorization 值；custom_header 按指定头名保存。明文不得通过详情接口回显，也不得进入 bootstrap。清空秘密必须显式操作，提交空表单不能误删已保存秘密。

Desktop 只需要 MCP 元信息、`connectionType=http`、`executionLocation=backend`、`gatewayUrl` 和可支持的客户端连接策略；不需要上游 URL 或服务密钥。Main 依据可信企业 API 基址及 MCP ID 校验/派生网关地址，拒绝把员工 Token 发往任意下发 URL。

客户端连接策略可新增 `clientOptions.connectTimeoutMs`（建议 10000，范围 1000–60000）。它与网关上游 `timeoutSeconds` 是两个边界，不混用。首版协议版本自动协商；不把本地 OAuth JSON 配置搬入企业下发。

### 4.3 stdio：在 Desktop 启动进程

当前后端已有 `command / args / env` 与执行授权接口，但不代表 Desktop 企业 stdio 执行已完整完成。建议作为独立阶段，HTTP 与智能体首批可以先上线。

| 字段                | 类型                    | 必填/默认              | 约定                                                                                |
| ------------------- | ----------------------- | ---------------------- | ----------------------------------------------------------------------------------- |
| command             | string                  | 必填                   | 已有；可执行程序，不作为任意 shell 脚本拼接                                         |
| args                | string[]                | []                     | 已有；结构化参数，不能传一整个字符串再按空格切割                                    |
| env                 | Record<string,string>   | {}                     | 已有；非敏感变量                                                                    |
| secretEnv           | Record<string,string>   | {}                     | 已有秘密写入通道；只在受控执行授权时提供必需项                                      |
| platformConfigs     | 平台配置数组            | 新增，跨平台必需       | 按 win32/darwin 和架构匹配 command/args/env；与旧单配置采用互斥模式，禁止不明确覆盖 |
| runtimeRequirements | 运行依赖声明            | 新增，按需             | 例如 Node/Python/可执行文件及最低版本，只检查，不自动安装                           |
| cwdPolicy           | workspace / app-managed | 新增，建议 app-managed | 不允许后台任意下发员工机器绝对路径；明确隔离和目录权限                              |
| isolation           | session                 | 首版固定               | 暂不启用跨会话共用进程；未来 workspace 复用需额外验证员工与工作区隔离               |

bootstrap 提供服务目录。Main 自动调用 `connection-authorization` 取得短期授权，校验程序包，收到 `initialize` 后重新核验授权并启动进程。服务版本或执行配置变化会淘汰旧连接。具体流程见[企业资源接入](./enterprise-resources-v3.md)。

短期 MCP JWT 按现有契约写入 MCP 请求 `_meta` 的授权元数据；处理过期和续取。员工长期 Token 不写入命令参数、环境变量或 Renderer。

## 5. 智能体字段：Desktop 执行

### 5.1 后台新增智能体表单

建议基础区先展示：名称、调用标识、介绍、系统提示词、模型策略、工具、引用 MCP、发布部门。高级区再展示颜色、轮数、后台执行和项目指令注入。

| 字段             | 类型                    | 必填/默认        | 与 Desktop 的映射及限制                                                                                |
| ---------------- | ----------------------- | ---------------- | ------------------------------------------------------------------------------------------------------ |
| executionType    | desktop-profile         | 服务端固定       | 新增；不需要 URL、HTTP 认证头或连接类型                                                                |
| runtimeName      | string                  | 必填，可自动生成 | 新增调用标识；3–50 个 ASCII 字母/数字/连字符，建议小写；租户内忽略大小写唯一、不可修改，禁止内置保留名 |
| systemPrompt     | string                  | 必填             | 映射运行时 systemPrompt；非空，保留正文换行；建议上限 100000 字符并限制整个响应体大小                  |
| modelPolicy      | object                  | 必填             | 新增显式模式，见下表                                                                                   |
| toolPolicy       | object                  | 必填             | 新增显式模式，见下表；默认 none，后台给出明确选项                                                      |
| mcpPolicy        | object                  | 必填             | 新增显式模式，默认 none；按稳定 MCP ID 引用                                                            |
| skillRefs        | string[]                | []               | 对应现有 skills 名称解析的前置引用；首版建议为空，未接入企业技能目录前不允许填写无法解析的 ID          |
| permissionPolicy | inherit / plan          | inherit          | 首版仅继承或收紧为计划模式；不得通过下发 bypassPermissions/dontAsk 提升权限                            |
| injectAgentsMd   | boolean                 | true             | 复用当前表单默认；控制项目 AGENTS.md 注入，不是更高权限来源                                            |
| maxTurns         | positive integer / null | null             | null 表示沿用运行时默认；建议配置上限 1000，不是模型输出 token 数                                      |
| background       | boolean                 | false            | 是否以后台子任务执行；必须走现有任务生命周期和取消机制                                                 |
| color            | 八色枚举                | 建议 blue        | red/blue/green/yellow/purple/orange/pink/cyan                                                          |

共用字段 `name` 在企业管理端作为中文显示名；`runtimeName` 映射当前 AgentProfile.name，不能直接把中文名称送入现有调用标识。该“显示名与调用名分离”需要 Desktop 摘要/UI 适配。运行时身份按企业 UUID 追踪，显示名更改不产生一个新智能体。

### 5.2 模型策略

```json
{ "mode": "inherit" }
```

或固定为企业目录里的一个模型：

```json
{
  "mode": "fixed",
  "modelCatalogId": "33333333-3333-4333-8333-333333333333",
  "apiType": "openai-responses",
  "options": { "reasoningLevel": "medium" }
}
```

- mode=inherit：继承父会话当前可用的企业模型及协议选择；不允许同时提交固定模型字段。
- mode=fixed：必须指定模型目录 UUID 和支持的协议；后台新选模型默认 Responses，支持手动选择 Chat Completions；请求失败不自动换协议。
- reasoningLevel 仅在该模型/协议支持时填写；需要档位时按目录规则补全并验证，不能硬编码所有模型都支持 medium。
- Desktop 按当前企业目录解析为内部 ModelSelection 的 providerId/modelId；后端不存临时生成的 providerId，不在智能体中再存一份 API Key。
- 员工未获得固定模型授权时，该智能体不可执行，不能自动切换到本地 Key、其他模型或其他协议。

### 5.3 工具与 MCP 策略

```json
{
  "toolPolicy": {
    "mode": "allowlist",
    "allowedBuiltInTools": ["Read", "Glob", "Grep"],
    "deniedBuiltInTools": []
  },
  "mcpPolicy": {
    "mode": "references",
    "references": [
      {
        "mcpServiceId": "11111111-1111-4111-8111-111111111111",
        "toolAccess": { "mode": "all" }
      }
    ]
  }
}
```

| 模式                      | 明确语义                                                                         |
| ------------------------- | -------------------------------------------------------------------------------- |
| toolPolicy.mode=inherit   | 继承父会话允许的内置业务工具，再应用拒绝清单；不隐含继承所有 MCP                 |
| toolPolicy.mode=allowlist | 仅指定内置工具，列表必须非空；拒绝优先，且仍受父会话/企业策略限制                |
| toolPolicy.mode=none      | 不提供内置业务工具；不能直接映射成旧运行时空 allowlist                           |
| mcpPolicy.mode=none       | 不开放 MCP；不得用省略 mcpServers 或空数组表达，否则可能继承                     |
| mcpPolicy.mode=references | 仅开放 references 指定 MCP，列表必须非空；首版这些均为必需依赖                   |
| toolAccess.mode=all       | 允许该服务当前授权范围内的工具，不等于授权其他 MCP                               |
| toolAccess.mode=allowlist | 必须另提供非空 toolNames 字符串数组；填写上游工具原始名称，不带 Desktop 临时前缀 |

新增管理接口应返回本版客户端支持的内置工具目录，避免后台手填错名。工具和 MCP 工具在契约中分开，Desktop 最后统一解析成真实运行时工具权限。Agent 内部向父任务返回结果的控制通道可保留，不算用户可调用的业务工具。

有效权限为：父会话权限、员工企业授权、智能体声明的交集，再减拒绝清单。智能体发布范围不能替 MCP 或模型新增授权。技能不能重新引入被禁止的工具或 MCP。

当前 runtime 的空列表与继承机制必须增加显式适配；工具限制不能只写在提示词中。未知工具名、缺少模型或缺少 MCP 依赖，应返回明确不可用原因，不能偷偷删掉限制后继续运行。

首版暂不开放 memory、任意嵌套 MCP 配置、权限提升模式、远程执行 URL。现有本地或插件智能体是否仍允许用户创建，沿用原政策，本次不擅自禁止或删除。

## 6. 数据与管理接口拆分

### 6.1 建议存储结构

- `mcp_services`：保留已有 MCP 数据和 ID；最终移除混合 type，或先约束只允许 mcp，兼容退场后再删列。
- 新增 `agent_profiles`：元信息、runtime_name、system_prompt、model_policy、tool_policy、permission_policy、运行选项和 version。
- 新增 `agent_profile_mcp_refs`：agent_profile_id、mcp_service_id、工具访问模式及工具名称；建立真实外键，禁止悬空引用。
- 新增 `agent_profile_departments`：智能体独立发布范围。
- 智能体审计与 MCP 审计分域记录，可复用底层审计组件；不记录秘密、完整业务输入或执行结果正文。

不另建持久化的“智能体 connected 状态表”。配置是否发布、设备是否满足依赖、具体任务是否在运行是三类状态。

### 6.2 建议接口

| 接口                                                                       | 用途                               | 处理方式                                                       |
| -------------------------------------------------------------------------- | ---------------------------------- | -------------------------------------------------------------- |
| `/api/admin/mcp-services` 及已有详情、启停、排序、部门发布、秘密、连接测试 | MCP 管理                           | 保留路径，仅接受 MCP；移除 type=agent 新增入口                 |
| `/api/admin/agent-profiles`                                                | 智能体列表、创建                   | 新增，支持名称、状态、部门过滤                                 |
| `/api/admin/agent-profiles/{id}`                                           | 详情、更新、删除                   | 新增；更新带 expectedVersion，冲突返回 409                     |
| `/api/admin/agent-profiles/{id}/status`、`/departments`                    | 启停、部门发布                     | 新增，保存时验证引用关系与配置                                 |
| `/api/admin/agent-profiles/{id}/validate`                                  | 发布前静态校验                     | 新增；返回字段错误、依赖和部门覆盖差异，不执行模型/业务工具    |
| `/api/admin/agent-profile-capabilities`                                    | 支持的字段、工具、枚举和客户端门槛 | 新增；来自维护的客户端能力清单，不宣称实时知道全部员工设备插件 |
| `/api/desktop/bootstrap`                                                   | 员工可见模型/MCP/智能体配置        | 版本化拆分数组，见第 7 节                                      |
| 现有 `/api/desktop/mcp-services/{id}/mcp`                                  | HTTP MCP 网关                      | 保持员工身份与上游授权链路                                     |
| `/connection-authorization`                                                | stdio 授权                         | 仅供 MCP 使用                                                  |

智能体没有 `test-connection`、`secrets` 或 `/{id}/mcp` 接口。需要效果预览时另设计受权限控制的测试会话，不把静态校验变成真实业务执行。

统一错误按当前 Desktop 对接文档处理：400 字段错误，401 员工登录失效，403 资源未授权，404 资源不存在，409 配置冲突，503 配置或依赖不可用。当前 Desktop 契约没有 bootstrap schema 协商或 426 schema 门禁。

## 7. Desktop bootstrap 当前契约

本节旧版建议已由后端当前唯一对接文档取代。Desktop bootstrap 不带 schema 版本字段，也不发送或读取 schema 协商 Header。`configRevision`、资源 `version` 和 `executionConfigRevision` 是配置数据版本，用于刷新和授权检查。字段以 `enterprise-server/docs/对接/YZCode-Desktop对接.md` 及其 OpenAPI 为准。

以下为资源部分示例；现有 employee、modelCapabilities、featureFlags 等字段保持既有契约，不在示例中展开：

```json
{
  "configRevision": 42,
  "mcpServices": [
    {
      "id": "11111111-1111-4111-8111-111111111111",
      "code": "FINANCE-MCP",
      "name": "财务 MCP",
      "description": "提供已授权的财务查询工具",
      "version": 1,
      "sortOrder": 0,
      "enabled": true,
      "connectionType": "http",
      "executionLocation": "backend",
      "gatewayUrl": "https://enterprise.example.com/api/desktop/mcp-services/11111111-1111-4111-8111-111111111111/mcp",
      "clientOptions": { "connectTimeoutMs": 10000 },
      "updatedAt": "2026-12-29T00:00:00Z"
    }
  ],
  "agentProfiles": [
    {
      "id": "22222222-2222-4222-8222-222222222222",
      "code": "FINANCE-ASSISTANT",
      "name": "财务助手",
      "runtimeName": "finance-assistant",
      "description": "使用企业授权工具协助财务分析",
      "executionType": "desktop-profile",
      "systemPrompt": "根据当前员工授权范围使用财务工具；结论应注明数据来源。",
      "modelPolicy": { "mode": "inherit" },
      "toolPolicy": { "mode": "none" },
      "mcpPolicy": {
        "mode": "references",
        "references": [
          {
            "mcpServiceId": "11111111-1111-4111-8111-111111111111",
            "toolAccess": { "mode": "all" }
          }
        ]
      },
      "skillRefs": [],
      "permissionPolicy": "inherit",
      "injectAgentsMd": true,
      "maxTurns": null,
      "background": false,
      "color": "blue",
      "version": 1,
      "sortOrder": 0,
      "enabled": true,
      "updatedAt": "2026-12-29T00:00:00Z"
    }
  ]
}
```

### 下发与授权规则

1. bootstrap 使用同一配置快照生成所有目录，`configRevision` 是全局快照版本；单对象 version 用于识别具体变更。不得把不同时点的模型/MCP/智能体随意拼接。
2. 各数组只含当前员工有发布权限的启用对象。成功收到空数组表示该类授权已清空，应移除旧投影；网络失败不等于空数组。
3. 智能体对员工可见，但其固定模型或 MCP 未授权时，Desktop 根据同一快照标记不可用并给出原因；不能通过智能体内容补回缺少的资源授权。管理端发布前展示这种部门覆盖差异。
4. 秘密不进 bootstrap。系统提示词会下发员工设备，不能把它当服务器秘密，也不能把 API Key 或密码嵌入提示词。
5. Desktop 缓存按企业服务、员工身份隔离；退出、切换员工清理内存投影和可执行授权。离线可按既有策略进入界面、查看缓存；不可凭缓存绕过模型或 MCP 的在线授权。
6. 企业智能体为只读投影，不写入用户 Markdown 文件，不伪造本地 scope/path。需新增独立 enterprise origin 到 UI、服务和协议适配，避免与本地、插件或内置重名时静默覆盖。
7. 首版 runtimeName 冲突采用明确阻止加载并显示冲突原因；不能依赖数组顺序覆盖。发布校验检查内置保留名，Desktop 补查本地/插件冲突。

### 员工 Token 的正确位置

```mermaid
sequenceDiagram
    participant UI as Desktop Renderer
    participant Main as Desktop Main/凭据存储
    participant API as 企业 API
    participant Host as Host/Agent runtime
    participant MCP as 上游 MCP
    Main->>API: 员工 Token 请求 bootstrap
    API-->>Main: 同一 revision 的模型/MCP/智能体目录，无秘密
    Main-->>UI: 可展示配置与状态
    Main-->>Host: 受控配置与传输能力
    UI->>Host: 启动指定智能体
    Host->>Host: 解析企业模型、工具权限、MCP 依赖
    Host->>Main: 经企业传输调用 MCP 网关
    Main->>API: Authorization Bearer 员工 Token
    API->>API: 校验员工、会话、部门、服务状态
    API->>MCP: 上游服务认证及短期企业授权
    MCP-->>API: MCP 响应
    API-->>Main: MCP 响应
    Main-->>Host: 受控响应
```

“带上账号个人 Token”由 Main 在请求企业网关时完成，不是在每条下发 JSON 中增加 token 字段。上游短期授权沿用 `X-YZCode-Authorization`。后端持有上游服务凭据；Renderer 和提示词均不接触员工 Token。

## 8. 状态与撤销语义

| 对象       | 管理状态                    | Desktop 派生状态                                                        | 不能混用                             |
| ---------- | --------------------------- | ----------------------------------------------------------------------- | ------------------------------------ |
| MCP        | active / disabled、发布范围 | connecting / connected / failed / disconnected / unsupported            | 后台已启用不等于设备已连接           |
| 智能体     | active / disabled、发布范围 | ready / unavailable，附 reasonCode 和 dependencyIds                     | 不显示“连接成功”，也不做 MCP 握手    |
| 智能体任务 | 不属于资源发布状态          | queued / running / completed / failed / cancelled，沿用实际任务状态映射 | 一个任务结束不等于目录里的智能体停用 |

MCP 连接状态由 Desktop Main 在本机维护，随握手、关闭、失败和撤权更新。

新目录原子替换后：新增任务采用最新配置；运行中任务的提示词保持启动快照，避免半途替换。权限撤销、员工退出或资源禁用则立即阻止后续受影响的工具/模型请求，并取消依赖任务。MCP 后端每次请求校验，Desktop 同步更新也要通知 Host；已提交给上游的调用不能承诺撤回，只能尽力取消并记录结果。

## 9. 存量迁移

### 9.1 数据分类

- 现有 type=mcp：保留 ID、连接、秘密、部门发布、审计，财务 MCP 属于这一类。
- 现有 type=agent 且只有 URL/command：不能自动变成 Desktop 智能体，因为没有真实提示词和模型策略。先生成只含 ID、名称、连接类型的待确认清单，逐项分类。
- 如果该项实际提供 MCP 协议，确认后归为 MCP；如果确实要做 Desktop 智能体，由管理员补齐智能体配置，必要时另建/引用原 MCP。
- 不能根据名称猜系统提示词，不能复制旧 URL 到 agentProfiles，不能未分类就删除旧记录和秘密。

### 9.2 顺序

1. 先发布当前契约包和单一 bootstrap 投影；迁移脚本必须新增编号，绝不修改已有迁移文件及 checksum。
2. Desktop 使用当前 MCP 与 agentProfiles 独立数组；不发送 schema 协商 Header，也不解析旧混合格式。
3. 对旧 agent 存量按实际用途确认 MCP 或智能体配置，缺少提示词、模型与工具策略时不得自动猜测。
4. 当前部署不要求保留旧客户端兼容输出或双写路径；存量分类完成后删除无效格式和入口。

回滚采用兼容投影和功能开关关闭企业智能体，新表和数据保留，既有 MCP 继续可用。数据库删除步骤独立安排；恢复旧二进制不等于恢复已删除的数据。

## 10. 分阶段计划与交付

下表是待开发计划，当前未开始实施。

| 阶段            | 后端工作                                              | Desktop 工作                                                       | 完成标准                                         |
| --------------- | ----------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------ |
| P0 契约定稿     | 确认字段、版本协商、发布规则；盘点旧 agent            | 核对字段映射、工具语义、只读来源                                   | 契约示例、失败示例和存量分类表双方认可           |
| P1 后端拆分     | 新增智能体表/接口；MCP 管理去混合类型；更新审计和权限 | 准备新 bootstrap 解析与兼容边界                                    | HTTP MCP 原有行为不变，新旧响应可独立验证        |
| P2 MCP 目录适配 | 输出独立 mcpServices，保留员工网关                    | 企业 MCP 分组只收 MCP，保持真实连接状态                            | 财务 MCP 展示/连接正常，不进入智能体或模型列表   |
| P3 企业智能体   | 输出 agentProfiles，校验模型/MCP 引用                 | 新增企业分组、只读详情、模型映射、权限解析、配置注入及任务生命周期 | Desktop 可选择并执行指定智能体；不落个人配置文件 |
| P4 权限与回归   | 撤销/变更/旧版兼容；按需完成 stdio 授权               | 更新时序、撤销传播、错误状态；stdio 独立门禁                       | 核心失败场景和 Desktop 主流程通过                |
| P5 兼容退场     | 观察旧客户端后清理混合接口/字段                       | 删除旧混合解析分支                                                 | 无旧调用方，保留可回滚数据与变更记录             |

工作量判断：后端拆菜单只是小部分，真正的中等规模改造在“企业智能体加载、模型映射、工具与 MCP 权限边界、撤销同步”。建议先完成 HTTP MCP 与 Desktop 智能体，stdio 跨平台执行单独排期，减少同时改动的链路。

## 11. 验收清单

- 后台创建 MCP 只要求元信息、连接与认证、发布范围；创建智能体不出现 URL、command、secretHeaders 等字段。
- 财务 MCP 保留身份和员工授权链路；普通会话和引用它的财务助手均按实际授权调用。
- 同一个 MCP 可被多个智能体引用；修改显示名不破坏引用；被引用资源删除返回明确冲突，停用会使依赖智能体不可用。
- 中文显示名与英文 runtimeName 正确分离；内置/本地/插件重名时不覆盖、不丢用户配置。
- inherit/fixed 模型正确；固定模型被撤销、目录为空、服务离线、协议不支持时明确阻止调用，不回退本地 Key。
- toolPolicy.none 不获得业务工具，MCP none 不继承父会话 MCP；allowlist 只开放指定项；拒绝清单和父权限不会被提示词、技能或企业配置绕过。
- 新目录里空数组清理旧目录；请求失败不伪装成功；退出/换员工/换企业无配置串用或 Token 泄漏。
- 后端部门发布生效；只授权智能体但未授权其 MCP/模型时不可调用，管理端能看到依赖缺口。
- MCP 显示真实连接结果；智能体显示可用性与原因，任务状态独立；断开后及时更新本机连接状态。
- 更新 snapshot 与运行中任务配置顺序明确；撤销后后续请求受阻；取消可传播到模型和 MCP。
- 当前 bootstrap 严格校验、配置冲突、401/403/404/409/503 均有可重复验证场景，不能白屏。
- stdio 若进入本期：Windows/macOS 平台选择、依赖缺失、启动信任、短期授权续取、进程退出/取消、秘密隔离全部单独验收。
- 实施阶段运行类型、Lint、架构门禁，并使用真实 Desktop 入口/E2E 或可重复运行场景验证；构建成功不能替代运行验收。真实模型与业务 MCP 调用另按当时联调授权执行。

## 12. 评审时仍需定稿的技术参数

无需再决定“智能体在哪里运行”，已确定在 Desktop。开发前还需前后端对齐：新契约包版本和客户端门槛、响应体/提示词上限、工具目录维护方式、存量 agent 分类清单，以及 stdio 是否进入首批。这些不妨碍后端按上述字段设计独立表单与接口。

最小首批字段：

- MCP：共用元信息 + connectionType + HTTP connection + 秘密配置 + 部门发布。
- 智能体：共用元信息 + runtimeName + systemPrompt + modelPolicy + toolPolicy + mcpPolicy；其余运行字段使用明确默认值。
- Desktop：独立 mcpServices/agentProfiles 目录 + schema/revision + 只读企业来源 + 明确权限解析。
