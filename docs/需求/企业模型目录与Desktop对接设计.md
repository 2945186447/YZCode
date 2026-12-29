# 企业模型目录与 Desktop 对接设计

本文只描述 YZCode Desktop 需要的模型目录和凭据契约。管理端继续沿用现有“新增自定义模型 / 编辑模型草稿 / 发布模型”的流程，不为 Desktop 另建一套模型表单。

## 1. 结论

模型配置分成两层业务对象和一个运行时凭据对象：

1. **模型目录项**：描述有哪些模型、显示什么名称、支持哪些协议以及模型能力。
2. **员工模型凭据**：描述 Desktop 请求模型 API 时使用的 `baseUrl` 和员工 Key。

供应商协议是模型目录的上层配置，不应复制到每个模型记录中。

模型目录不保存 `baseUrl` 或 `apiKey`。员工凭据也不承担模型展示和模型能力配置。

Desktop 只读取已发布的模型目录和当前员工凭据。用户不能在 Desktop 中新增模型、修改模型能力、修改 URL 或修改 Key。

## 2. 现有自定义模型流程

管理端按三层维护模型：

```text
供应商
  └─ 供应商协议配置（总协议、协议模板、默认能力）
       └─ 模型目录项（模型 ID、展示名、模型级覆盖）
```

协议属于供应商连接能力。供应商配置完成后，供应商下的模型继承该供应商已启用的协议；模型表单不重复添加协议。

模型草稿表单只保留以下模型自身字段：

| 字段 | 必填 | 用途 |
|---|---:|---|
| `displayName` | 是 | Desktop 展示名称 |
| `provider` | 是 | 目录归属，例如 `openai`、`cliproxy` |
| `model` | 是 | CLIProxyAPI 使用的上游模型 ID |
| `sortOrder` | 否 | Desktop 目录排序，默认 `0` |
| `modelConfigOverrides` | 否 | 只覆盖该模型与供应商默认能力不同的字段 |

供应商协议配置保留以下字段：

| 字段 | 必填 | 用途 |
|---|---:|---|
| `apiType` | 是 | `openai-responses` 或 `openai-chat-completions` |
| `templateRef` | 是 | 对应协议的能力模板和默认参数 |
| `protocolOverrides` | 否 | 覆盖供应商协议的默认能力 |

供应商协议可以配置 `commonOverrides` 和 `expertOverrides`，但不应要求管理员为每个模型手动填写所有布尔值和数值。协议模板必须先提供完整默认值，模型覆盖字段只用于修正特殊模型。

管理员的正常操作顺序：

1. 创建或选择供应商。
2. 为供应商配置一个或多个总协议，并选择协议模板。
3. 从 CLIProxyAPI 同步模型，或手动填写模型 `model` 和 `displayName`。
4. 需要时为单个模型修改少量能力覆盖项。
5. 预览供应商协议与模型覆盖合成后的完整配置。
6. 只有完整配置通过校验后，才允许发布和启用。

截图中的 `INCOMPLETE_CONFIG` 表示供应商协议已经选择，但模板没有生成完整的协议默认配置。后端应修正为“供应商协议模板先合成完整默认值，再应用供应商协议覆盖和模型级覆盖”，而不是要求管理员手动填写 `requiresMfjsToolSchema`、`contextWindow`、输入模态等全部字段。

## 3. Desktop 下发的模型目录

Desktop bootstrap 只返回已发布且启用的完整目录项：

```json
{
  "id": "模型目录 UUID",
  "provider": "cliproxy",
  "model": "glm-4.5",
  "displayName": "GLM 4.5",
  "apiTypes": ["openai-chat-completions"],
  "sortOrder": 0,
  "modelConfig": {
    "enabled": true,
    "properties": {
      "requiresMfjsToolSchema": false,
      "contextWindow": 128000,
      "inputFormat": {
        "supportsText": true,
        "supportsImage": false,
        "supportsVideo": false,
        "supportsAudio": false,
        "supportsPdf": false
      },
      "outputFormat": { "supportsText": true },
      "supportsToolCall": true,
      "supportsJsonSchemaOutput": true,
      "supportsNativeWebSearch": false,
      "supportsMidConversationSystem": true
    },
    "optionSpecs": {
      "reasoningLevel": { "values": ["disabled"], "map": "{}" },
      "maxOutputTokens": { "max": 8192, "map": "{}" }
    }
  },
  "updatedAt": "2026-12-29T00:00:00.000Z"
}
```

供应商启用了多个协议时，旗下模型可以同时返回多个 `apiTypes`。如果协议能力不同，发布投影使用 `modelConfigByApiType` 保存每个协议的最终配置；该字段是后端合成结果，不是模型表单要求管理员重复填写的协议配置。

Desktop 使用这些字段：

- `id`：模型目录身份和企业智能体固定模型引用。
- `provider`、`model`：构造模型调用和展示信息。
- `displayName`：模型选择器和模型设置页显示名称。
- `apiTypes`：决定 Responses 和 Chat 两个入口是否可用。
- `modelConfig`、`modelConfigByApiType`：校验工具、上下文、推理和输出能力。
- `sortOrder`：目录排序。
- `updatedAt`：目录变更信息。

以下管理端字段不应下发给 Desktop：草稿版本、模板来源、字段来源、管理员备注、未发布状态、审计字段和表单内部版本。

## 4. 员工模型凭据

模型凭据使用独立接口：

```http
GET /api/desktop/model-credentials
Authorization: Bearer <employee-token>
```

成功返回：

```json
{
  "configRevision": 42,
  "baseUrl": "http://cliproxy.example.internal:8090/v1",
  "apiKey": "员工专属 Key"
}
```

约束：

- `baseUrl` 是 Desktop 可访问的 CLIProxyAPI OpenAI 兼容 API 根地址。
- `baseUrl` 不包含 `/responses` 或 `/chat/completions`。
- `apiKey` 只在员工自己的凭据响应中出现。
- `apiKey` 不进入 bootstrap、模型目录、Renderer 状态、日志或导出文件。
- Desktop 将凭据写入操作系统安全凭据存储。
- 没有员工凭据返回 `404`，不能返回空字符串假装已配置。
- URL 或凭据配置无效返回 `503`。

Desktop 会根据协议拼接请求地址：

```text
{baseUrl}/responses
{baseUrl}/chat/completions
```

## 5. Revision 规则

模型目录和员工凭据共用 Desktop `configRevision`：

- 发布、停用、删除模型时递增。
- 修改模型能力或协议时递增。
- 修改员工模型 URL 或 Key 绑定时递增。
- Desktop 发现 revision 变化后重新获取 bootstrap 和 model credentials。
- Bootstrap 与 credentials 的 revision 不一致时，Desktop 不应用混合配置。

## 6. 后端实现边界

后端可以继续使用现有模块：

- 模型草稿和模板解析：`src/application/models/model-form.ts`
- 模型目录和发布：`src/application/models/model-catalog.service.ts`
- CLIProxyAPI 模型发现：`src/application/models/cliproxy-model-discovery.ts`
- 员工模型凭据：`src/application/models/employee-cliproxy-credential.service.ts`
- Desktop bootstrap：`src/application/desktop/desktop-bootstrap.service.ts`
- Desktop 凭据接口：`GET /api/desktop/model-credentials`

后端不应新增 Desktop 专用的“模型 URL 字段”或“模型 Key 字段”到模型目录表。URL 和 Key 属于凭据绑定；模型目录只描述模型身份、协议和能力。

## 7. 最小验收场景

1. 先为供应商配置总协议和协议模板，再新建模型；模型只填写基础信息和必要的模型级覆盖，发布投影能生成完整 `modelConfig`。
2. 模型只支持 Chat 时，Desktop 只出现 Chat 入口。
3. 模型同时支持 Responses 和 Chat 时，Desktop 生成两个协议绑定。
4. 未发布或停用模型不出现在 bootstrap。
5. 员工没有 Key 时，Desktop 显示“尚未分配模型 Key”，不把模型目录误判为空。
6. 模型目录和凭据 revision 不一致时，Desktop 重新同步，不应用旧目录和新凭据的混合结果。
7. Desktop 能使用 `baseUrl + apiKey` 调用 CLIProxyAPI，并完成非流式、SSE 流式、401 和取消请求。
