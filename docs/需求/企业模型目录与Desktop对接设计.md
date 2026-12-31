# 企业模型目录与 Desktop 对接设计

本文描述当前 YZCode Desktop 使用的模型目录和员工模型凭据契约。管理端继续使用现有模型草稿、模板、预览和发布接口，不为 Desktop 创建另一套模型表。

## 1. 业务对象

系统维护两个对象：模型目录项和员工模型凭据。模型目录项描述模型 ID、供应商标识、显示名称、支持协议和完整能力；员工模型凭据只提供 Desktop 调用模型 API 所需的 `baseUrl` 和员工专属 Key。

模型目录不保存 `baseUrl` 或 `apiKey`。当前阶段不新增供应商资源表，`provider` 是模型目录项的归属标识；协议模板、协议覆盖和专家覆盖由模型表单维护。

## 2. 模型表单与发布

管理员操作顺序：

1. 选择内置协议模板或已确认的自定义模板。
2. 从 CLIProxyAPI 同步模型，或手动填写 `provider`、`model`、`displayName`。
3. 需要时填写公共覆盖、协议覆盖和专家覆盖。
4. 调用预览接口，确认后端合成的每个协议完整配置。
5. 只有 `validation.publishable=true` 才发布并启用。

表单字段为 `formSchemaVersion`、`provider`、`model`、`displayName`、`commonOverrides` 和 `protocols[]`。协议项包含 `apiType`、`templateRef`、`overrides` 和 `expertOverrides`。

后端内置三个完整的保守默认模板：

- `custom-responses@1`
- `custom-chat-completion-tokens@1`
- `custom-chat-legacy-tokens@1`

模板已经提供文本输入/输出、默认上下文窗口、默认输出 Token 上限、关闭未确认能力以及 `disabled` 推理档位。管理员只需对已确认的特殊能力填写覆盖项。自定义模板必须提供完整 `modelConfig`。

合成顺序为：

```text
固定版本模板 → commonOverrides → protocols[].overrides → protocols[].expertOverrides → 完整校验
```

`resolvedByApiType` 是后端生成的完整配置，前端不应把它反推成编辑表单。

## 3. Desktop 下发的模型目录

Desktop 调用 `GET /api/desktop/bootstrap`，`data.modelCapabilities` 只包含已发布且启用的完整目录项：

```json
{
  "id": "模型目录 UUID",
  "provider": "cliproxy",
  "model": "glm-4.5",
  "displayName": "GLM 4.5",
  "apiTypes": ["openai-chat-completions"],
  "modelConfig": {
    "enabled": true,
    "properties": {
      "requiresMfjsToolSchema": false,
      "contextWindow": 32768,
      "inputFormat": {
        "supportsText": true,
        "supportsImage": false,
        "supportsVideo": false,
        "supportsAudio": false,
        "supportsPdf": false
      },
      "outputFormat": { "supportsText": true },
      "supportsToolCall": false,
      "supportsJsonSchemaOutput": false,
      "supportsNativeWebSearch": false,
      "supportsMidConversationSystem": false
    },
    "optionSpecs": {
      "reasoningLevel": { "values": ["disabled"], "map": "{}" },
      "maxOutputTokens": { "max": 4096, "map": "{\"max_completion_tokens\":maxOutputTokens}" }
    }
  },
  "modelConfigByApiType": {},
  "updatedAt": "2026-12-29T00:00:00.000Z"
}
```

当前契约没有人工排序字段。目录由后端按名称、创建时间和 ID 稳定返回。模板来源、草稿版本、字段来源、管理员备注、审计字段和未发布状态不会下发给 Desktop。

## 4. 员工模型凭据

```http
GET /api/desktop/model-credentials
Authorization: Bearer <employee-token>
```

响应 `data` 为 `{ configRevision, baseUrl, apiKey }`。`baseUrl` 不包含 `/responses` 或 `/chat/completions`，Desktop 根据协议拼接请求地址。`apiKey` 只在员工自己的凭据响应中出现，写入操作系统安全凭据存储，不进入 bootstrap、模型目录、日志或导出文件。没有员工 Key 返回 `404 MODEL_KEY_NOT_ASSIGNED`；URL 或凭据服务不可用返回 `503`。

## 5. Revision 规则

模型目录和员工模型凭据使用同一个 Desktop `configRevision`。发布、停用、删除模型、修改模型能力或协议、修改模型 API 地址、Key 绑定、Key 撤销或 Key 同步状态都会递增 revision。Desktop 发现变化后重新读取 bootstrap 和 credentials；两个接口 revision 不一致时，不应用混合配置。

当前 revision 是企业全局 revision，因此 MCP、智能体、部门或 Desktop 发布配置变化也会触发重新同步。

## 6. 后端实现边界

- `src/application/models/model-form.ts`：表单 schema、内置模板和配置合成。
- `src/application/models/model-catalog.service.ts`：模型目录 CRUD、草稿和发布。
- `src/application/models/cliproxy-model-discovery.ts`：CLIProxyAPI 模型发现。
- `src/application/models/employee-cliproxy-credential.service.ts`：员工 Key 和凭据响应。
- `src/application/desktop/desktop-bootstrap.service.ts`：Bootstrap 原子快照。
- `GET /api/desktop/model-credentials`：员工模型凭据接口。

后端不把 URL 或 Key 加到模型目录表，也不在 Desktop bootstrap 中返回模型调用凭据。

## 7. 验收场景

1. 只填写模型基础信息并选择内置模板时，预览可以生成完整配置并允许发布。
2. 通过覆盖项把模型标记为支持 Chat、Responses、图片或工具调用后，发布结果只包含已确认能力。
3. 只支持 Chat 的模型只返回 Chat 协议；同时支持两种协议的模型返回两个协议配置。
4. 未发布或停用模型不出现在 bootstrap。
5. 员工没有 Key 时返回明确的 `404 MODEL_KEY_NOT_ASSIGNED`，Desktop 不把它误判为模型目录为空。
6. bootstrap 和 model-credentials 的 revision 不一致时，Desktop 重新同步，不应用混合配置。
7. Desktop 运行时单独验证非流式、SSE、401、取消请求和模型 API 地址可达性。
