# YZCode 模型配置后台改造与 Desktop 返回契约

状态：供后端与管理端评审的方案；本轮未修改业务代码、接口或数据库。

## 1. 建议结论

后台沿用 Desktop 现有手动模型编辑器的字段分组，但把“管理员填写的配置”和“Desktop 执行所需的完整配置”分成两层：

1. 管理端：基础信息 + Token 限制 + 折叠的高级能力 + 协议差异。
2. 后端：使用固定版本、经过确认的模型/协议模板，叠加管理员明确覆盖的字段，生成完整配置并验证。
3. Desktop：继续接收现有模型目录 v2 的 `modelCapabilities`，不接收半成品草稿，不负责猜测缺失能力。

本次不需要为了简化后台表单再改 Desktop 模型目录格式，也不恢复 Desktop 本地 API Key 编辑入口。模型服务地址、员工 Key 留在现有中转管理和 Main 专用凭据接口。

截图中字段并非都无用；问题是把完整运行时 schema 直接当成了管理表单，每个布尔值都显示“待确认”，普通管理员还要处理通用配置与完整协议覆盖两套大对象。

## 2. 本地代码核对依据

| 代码                                                                              | 已确认的行为                                                                                                    |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `packages/ui/src/settings/model-provider-section/ProviderModelMetadataDialog.tsx` | 基础区为模型 ID、上下文窗口、最大输出；高级区为输入能力、三个功能开关、推理档位与映射                           |
| 同目录 `ProviderModelMetadata.ts`                                                 | ID 非空；手动模式上下文/最大输出必填正整数；文本输入必需；推理档位非空无重复；映射必须可编译                    |
| `packages/provider/src/config/manual-model-config.ts`                             | 用户可编辑叶子：contextWindow、image/video/pdf、JSON Schema/原生搜索/中途系统消息、reasoningLevel、最大输出 max |
| 同目录 `ProviderModelModalityOptions.tsx`                                         | 文本输入固定开启；Audio 未开放设置页附件入口，不能把类型存在等同于界面可用                                      |
| `packages/provider/src/config/schema.ts`                                          | 每个目录模型按协议生成企业 Provider；有效配置为完整协议覆盖或通用完整配置，非稀疏合并                           |
| `apps/zcode-cli/packages/adapters/src/model/model-option-map-fetch.ts`            | Option Map 对最终请求 JSON 生效；不是展示字段                                                                   |
| Desktop 当前安装的 `@2945186447/enterprise-contracts@2.0.0`                       | 共享模型 schema 的当前消费版本                                                                                  |
| 后端 `packages/enterprise-contracts`                                              | 本次读取到包版本 3.0.0；模型目录仍标记 v2，另有资源拆分字段；包版本不能与目录版本混为一谈                       |
| 后端 `src/application/models/model-catalog.service.ts`                            | 已有草稿、发布、完整校验、协议冲突检查和目录修订链路，可在其上增加表单适配层                                    |

历史手动 Provider 支持的协议比企业模型契约多。本期企业返回只接受 Responses 与 Chat Completions，不能因本地表单曾有 Anthropic/Google 选项，就直接下发这些新协议。

## 3. 管理页面怎么改

### 3.1 默认展开的基础区

| 页面字段       | 必填与默认                       | 含义                                                                                              |
| -------------- | -------------------------------- | ------------------------------------------------------------------------------------------------- |
| 模型 ID        | 必填                             | 请求 body.model 使用的精确 ID；建议把“上游模型 ID”改成“调用模型 ID”，它也可能是中转代理暴露的别名 |
| 显示名称       | 可先自动填模型 ID，允许修改      | 不影响调用；API 最终须是非空字符串                                                                |
| 所属供应商     | 有序选择/可新增标签，初值 custom | 对应 provider，属于分类信息，不是连接配置，也不决定协议                                           |
| 支持协议       | 至少一项，默认 Responses         | Responses / Chat Completions；只有真实支持才勾选；双协议默认 Responses，员工可手动切 Chat         |
| 能力模板       | 每个协议选择固定版本模板         | 模板只做预填与补全，必须显示模板名称、版本、匹配依据，未知模型不得伪装成已确认                    |
| 上下文窗口     | 必填正整数，单位 tokens          | 对应 contextWindow，例如 128000；不使用“128K”作为接口值                                           |
| 最大输出 Token | 必填正整数                       | 对应 maxOutputTokens.max，是模型硬上限，不是当前会话默认输出预算                                  |

底部操作：“保存草稿”“校验并启用”。排序号放列表排序或高级信息中，不占核心表单首屏。名称/供应商/排序不会决定推理能力。

### 3.2 高级配置，默认折叠

| 组       | 控件与字段                                                      | 默认/来源                                                                                  |
| -------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| 输入能力 | 多选：文本、图片、视频、PDF                                     | 文本固定开启；其余使用已确认模板值，未配置的新草稿可显示关闭并标明待审阅                   |
| 功能能力 | 开关：结构化输出（JSON Schema）、模型原生搜索、会话中途系统指令 | 显示模板有效值，可明确覆盖 true/false；不要全屏三态下拉                                    |
| 推理设置 | 不支持 / 支持；支持时编辑有序档位                               | 不支持生成 values=[disabled]；支持时按真实可用档位填写，不能统一给所有模型 low/medium/high |
| 协议差异 | 按协议切换的小面板，“继承公共设置 / 单独设置”                   | 只展示差异，不要求复制整份 JSON                                                            |
| 其他     | 排序号、只读配置来源、发布校验结果                              | 排序默认 0；显示错误所对应的控件                                                           |

“原生搜索”不等于通过 MCP/网页工具搜索。“中途系统指令”不是系统提示词文本框。能力开关只描述模型与所用协议/代理实际支持的能力，不能借勾选创造能力。

### 3.3 从普通表单移走的内部项

| 截图或旧配置项                     | 处理建议                                                                                 |
| ---------------------------------- | ---------------------------------------------------------------------------------------- |
| MFJS 工具格式                      | 移入只读模板详情/专家覆盖；普通表单不显示，不能对全部模型一概填 false                    |
| 文本输入                           | 对本期文字对话模型固定 true；不支持文字的模型不能发布到这个目录                          |
| 文本输出                           | 固定 true；其他输出模态不在当前完整 schema 中                                            |
| Audio 输入                         | 本期普通表单不开放；保留旧已确认值，新增值由模板提供，不能误报 Desktop 已有音频附件入口  |
| 工具调用                           | 从模板继承；未知模型允许专家明确确认 true/false。为智能体/MCP 使用发布时必须提示是否支持 |
| enabled                            | 用模型启停操作管理；不在多层表单反复出现启用开关                                         |
| Option Map 表达式                  | 默认由模板生成，只在专家模式开放受限表达式编辑、预览和校验                               |
| Base URL / API Key / Authorization | 属于中转连接与员工 Key 绑定，不能加入单个模型能力表单                                    |
| 协议完整 JSON 覆盖                 | 后端生成，只读查看最终结果；普通操作只填差异                                             |

工具调用为 false 可以发布普通聊天模型，但必须明确不能用于需要工具的任务；不能把所有模型静默标成支持工具。

## 4. 管理表单新 DTO（建议新增，不直接替换现有接口）

字段名带有“建议新增”的接口与配置均需后端实现。现有 `/api/admin/models` 仍是原来的 `modelDraftSchema`；不要把下列 JSON 直接发给旧接口。

建议新增 `POST /api/admin/models/form` 创建，`PUT /api/admin/models/{id}/form` 保存。现有启停接口继续复用。

| 字段              | 类型             | 规则                                               |
| ----------------- | ---------------- | -------------------------------------------------- |
| formSchemaVersion | 1                | 表单编辑契约版本，和模型目录 v2 分开               |
| provider          | string           | 1–50，首尾去空格；无分类时 custom                  |
| model             | string           | 1–150，首尾去空格，保留大小写，不从显示名猜测      |
| displayName       | string           | 1–150；管理端默认模型 ID，提交时必须非空           |
| sortOrder         | int32            | 默认 0                                             |
| commonOverrides   | object           | 公共手动配置；只接收下表允许的字段                 |
| protocols         | object[]         | 草稿可空，发布必须非空；apiType 唯一               |
| expectedVersion   | positive integer | 仅更新必填；建议新增乐观锁，防多人覆盖；创建不提交 |

`commonOverrides` 是稀疏的编辑意图，不是完整运行配置：

| 字段                          | 类型             | 生效条件                                                                                                      |
| ----------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------- |
| contextWindow                 | positive integer | 发布后的有效值必须存在                                                                                        |
| maxOutputTokens               | positive integer | 发布后的有效值必须存在                                                                                        |
| inputModalities               | string[]         | text/image/video/pdf，非空无重复，必须包含 text；显式数组整体覆盖这四项，未勾选的三项生成 false；不修改 Audio |
| supportsJsonSchemaOutput      | boolean          | false 也是明确覆盖，不可被真值判断丢弃                                                                        |
| supportsNativeWebSearch       | boolean          | 只描述模型原生能力                                                                                            |
| supportsMidConversationSystem | boolean          | 依协议实际能力设置                                                                                            |
| reasoning                     | object           | mode=none，或 mode=levels 且 levels 为非空、唯一、有序字符串数组                                              |

`protocols[]`：

| 字段            | 类型                                       | 规则                                                                     |
| --------------- | ------------------------------------------ | ------------------------------------------------------------------------ |
| apiType         | openai-responses / openai-chat-completions | 仅这两种                                                                 |
| templateRef     | {id:string, version:positive integer}      | 模板必须绑定该协议；未知模型可用“自定义”模板，但必须补齐系统事实才能发布 |
| overrides       | 与 commonOverrides 同结构                  | 可省略；只覆盖该协议                                                     |
| expertOverrides | 受控对象，可省略                           | 仅专家权限可写完整 schema 内的内部字段或映射；禁止任意 JSON 透传         |

首版 `expertOverrides` 只开放 `properties.requiresMfjsToolSchema`、`properties.supportsToolCall`、`properties.inputFormat.supportsAudio`、`optionSpecs.reasoningLevel.map`、`optionSpecs.maxOutputTokens.map`。结构沿用完整配置的嵌套路径，但每个叶子可省略。其它字段由普通表单提供，避免同一个数值有两个编辑入口。除本期固定的文本输入/输出外，系统必需事实必须来自明确模板或上述专家确认。

**编辑语义：**缺失表示继承；false/[]（若该字段允许空）表示明确值；该 DTO 不接收 null 作为继承。整份 PUT 回传当前编辑意图，删除某 override 键即恢复继承。现有 sparse modelConfig 的 null 语义继续只用于原接口，不能跨两套 DTO 混用。

```json
{
  "formSchemaVersion": 1,
  "provider": "custom",
  "model": "example-review-model",
  "displayName": "代码审查模型",
  "sortOrder": 0,
  "commonOverrides": {
    "contextWindow": 64000,
    "maxOutputTokens": 4096,
    "inputModalities": ["text"],
    "supportsJsonSchemaOutput": false,
    "supportsNativeWebSearch": false,
    "supportsMidConversationSystem": true,
    "reasoning": { "mode": "none" }
  },
  "protocols": [
    {
      "apiType": "openai-responses",
      "templateRef": { "id": "reviewed-example-responses", "version": 1 }
    }
  ]
}
```

这是字段示例，模板 ID 是拟议示例，并非已安装模板；数字与能力也不是对截图中具体模型的实测结论。

## 5. 服务端补全规则与接口

建议能力模板由后端维护单一权威目录，包含协议、固定版本、完整默认配置、受限映射和证据说明。不能由管理前端与 Desktop 分别维护不同默认值，也不依赖实时从员工本地读取推荐规则。

每个协议的确定顺序：

`固定版本模板完整配置 → 公共手动覆盖 → 该协议覆盖 → 已授权专家覆盖 → 完整校验`

```mermaid
flowchart LR
    UI[管理端简洁表单] --> Preview[后端预览与字段校验]
    Templates[后端固定版本模板] --> Preview
    Preview --> Save[保存编辑意图与完整合成结果]
    Save --> Publish[事务内验证并发布 revision]
    Publish --> Main[Desktop Main 解析完整 v2 目录]
    Main --> Runtime[Host/Agent 绑定模型和协议]
```

管理员点击“恢复模板”删除覆盖意图；模板版本更新不自动改写已经发布的模型，先预览差异再重新发布。未知系统字段只允许保存草稿，发布时报出缺失项；没有证据不能默认支持工具、MFJS 或其他能力。

| 建议接口                               | 返回/用途                                                                                                    |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| GET `/api/admin/models/form-templates` | 模板 id/version/name/apiType、完整默认配置和只读来源；可按 model/provider 过滤候选，不保证仅凭名称就匹配正确 |
| POST `/api/admin/models/preview`       | 接收表单 DTO；返回字段错误、每协议完整有效配置、覆盖来源、可发布性；不保存、不调用真实模型                   |
| POST `/api/admin/models/form`          | 保存停用草稿，返回 id、version、editorConfig 与校验结果                                                      |
| GET `/api/admin/models/{id}/form`      | 返回持久化编辑意图与有效配置；不能只返回合成结果，否则无法恢复“继承/覆盖”区别                                |
| PUT `/api/admin/models/{id}/form`      | 带 expectedVersion；冲突返回 409；原子保存编辑意图、生成的 v2 配置及审计                                     |
| PATCH `/api/admin/models/{id}/status`  | 沿用 `{enabled:true/false}`；启用时重新进行完整校验和协议冲突检查                                            |

沿用统一 `{code,msg,data}` 响应。预览建议 `data` 字段：`publishable:boolean`、`issues:[{path,code,message}]`、`fieldSources:{字段路径:template/common/protocol/expert}`、`resolvedByApiType:{协议:完整配置}`。若不完整，不生成虚假的完整对象；该协议结果为 null 并列出缺失项。保存草稿成功与发布成功使用不同文案。

现有数据库列可继续保存生成后的 modelConfig/modelConfigByApiType；新增 editorConfig、editorSchemaVersion、version 保存编辑意图和乐观锁。不要把“新增一套编辑 DTO”等同于重新建立一套模型目录服务。

## 6. Desktop 必须收到的字段与格式

保持现有接口和模型目录 v2：`GET /api/desktop/bootstrap` 返回统一 envelope，模型部分放在 `data` 中：

| 字段                           | 类型             | 要求                                                         |
| ------------------------------ | ---------------- | ------------------------------------------------------------ |
| modelCatalogSchemaVersion      | 2                | 不是契约 npm 包版本                                          |
| configRevision                 | 非负安全整数     | 与凭据配对、目录原子更新                                     |
| modelCapabilities              | 完整模型数组     | 仅启用且通过校验的模型；成功空数组表示无可用模型             |
| 每项 id                        | UUID             | 稳定目录身份，改名不变                                       |
| provider / model / displayName | 非空字符串       | 分类标签 / 请求模型 ID / 展示名称                            |
| apiTypes                       | 非空唯一枚举数组 | 两种 OpenAI 协议之一或两者                                   |
| sortOrder                      | integer          | 排序                                                         |
| modelConfig                    | 完整对象         | 必须存在，enabled=true                                       |
| modelConfigByApiType           | 可选对象         | 键属于 apiTypes，每个值完整且 enabled=true；不能下发稀疏覆盖 |
| updatedAt                      | ISO UTC          | 更新时间                                                     |

完整 modelConfig：

| 路径                                     | 类型              | 说明                                                   |
| ---------------------------------------- | ----------------- | ------------------------------------------------------ |
| enabled                                  | true              | 发布目录只发启用项                                     |
| properties.contextWindow                 | positive integer  | Token 上下文上限                                       |
| properties.requiresMfjsToolSchema        | boolean           | 模板/专家确认                                          |
| properties.inputFormat                   | object            | supportsText/Image/Video/Audio/Pdf 五个 boolean 均存在 |
| properties.outputFormat.supportsText     | boolean           | 本期为 true                                            |
| properties.supportsToolCall              | boolean           | 工具循环能力，必须真实                                 |
| properties.supportsJsonSchemaOutput      | boolean           | 结构化输出                                             |
| properties.supportsNativeWebSearch       | boolean           | 原生搜索                                               |
| properties.supportsMidConversationSystem | boolean           | 会话中途系统指令                                       |
| optionSpecs.reasoningLevel.values        | 非空唯一 string[] | 按语义强度从低到高；不支持推理也不能是 []              |
| optionSpecs.reasoningLevel.map           | 非空可编译 string | 受限表达式，返回请求 JSON Patch 对象                   |
| optionSpecs.maxOutputTokens.max          | positive integer  | 模型输出硬上限                                         |
| optionSpecs.maxOutputTokens.map          | 非空可编译 string | 将本轮预算写到该协议真实参数                           |

Desktop 使用 `modelConfigByApiType[apiType] ?? modelConfig`，不会替后端合并半份覆盖。建议后端公共合成结果使用 Responses 优先作为 modelConfig；对另一个协议只在结果不同的时候输出完整覆盖。两个协议映射通常不同，因此经常需要完整覆盖。

不要新增返回 `temperature`、`topP`、自定义默认推理档位等当前 schema 未提供的配置，除非另行更新共享契约与 Desktop。`maxOutputTokens.max` 不能被解释成每次强制生成这么多 Token。

### 单协议完整返回示例

下面是从 bootstrap 中截出的**模型目录部分**，不是完整 bootstrap。实际响应还须保留员工、MCP/智能体、更新等既有字段，不能用此片段替换整个接口。

```json
{
  "code": 0,
  "msg": "ok",
  "data": {
    "modelCatalogSchemaVersion": 2,
    "configRevision": 43,
    "modelCapabilities": [
      {
        "id": "33333333-3333-4333-8333-333333333333",
        "provider": "custom",
        "model": "example-review-model",
        "displayName": "代码审查模型",
        "apiTypes": ["openai-responses"],
        "sortOrder": 0,
        "modelConfig": {
          "enabled": true,
          "properties": {
            "requiresMfjsToolSchema": false,
            "contextWindow": 64000,
            "inputFormat": {
              "supportsText": true,
              "supportsImage": false,
              "supportsVideo": false,
              "supportsAudio": false,
              "supportsPdf": false
            },
            "outputFormat": { "supportsText": true },
            "supportsToolCall": true,
            "supportsJsonSchemaOutput": false,
            "supportsNativeWebSearch": false,
            "supportsMidConversationSystem": true
          },
          "optionSpecs": {
            "reasoningLevel": { "values": ["disabled"], "map": "{}" },
            "maxOutputTokens": { "max": 4096, "map": "{\"max_output_tokens\": maxOutputTokens}" }
          }
        },
        "updatedAt": "2026-12-29T00:00:00Z"
      }
    ]
  }
}
```

示例值只是解释合同；为真实模型启用上述工具和系统消息能力前，应按对应模型、协议及中转兼容性确认。

## 7. 映射怎么生成，为什么必须按协议处理

| 情况                      | reasoningLevel.values            | reasoningLevel.map                        | maxOutputTokens.map                                             |
| ------------------------- | -------------------------------- | ----------------------------------------- | --------------------------------------------------------------- |
| 不支持可调推理，Responses | [disabled]                       | `{}`                                      | `{"max_output_tokens": maxOutputTokens}`                        |
| 支持推理的 Responses 模板 | 真实有序档位，如 low/medium/high | `{"reasoning":{"effort":reasoningLevel}}` | `{"max_output_tokens": maxOutputTokens}`                        |
| 支持推理的 Chat 模板      | 真实有序档位                     | `{"reasoning_effort":reasoningLevel}`     | 使用模型支持的 max_completion_tokens，或旧模型支持的 max_tokens |

以上只列模板形态，不意味着所有供应商兼容这些参数。供应商标签不是模板选择的充分条件。关闭推理也不一定向上游发送 disabled：需要 none、关闭 thinking 或完全省略字段时，由对应模板明确转换。

- 表达式是**字符串**，不是直接提交一个含变量的 JSON 对象；用共享受限编译器，禁止 eval 或执行 JavaScript。
- “不支持推理”用 `["disabled"]` 与空对象映射；`[]`、null、空字符串均不是完整有效配置。
- 最大输出映射 `{}` 只能在模板确实决定不写参数时使用；一般会使所配置预算不进入请求，不能只为通过 schema 而填它。
- 发布校验不止编译：遍历所有推理档位，结合代表性输出预算求值；检验两份映射不冲突、输出字段符合协议，不修改 model/messages/input/stream 等非参数字段。后者为建议新增发布规则，当前编译成功不代表已有这种字段限制。
- 参数映射不负责存 Key、改端点或改变协议。失败后不会自动从 Responses 切 Chat。

## 8. 凭据和模型目录继续分离

`GET /api/desktop/model-credentials` 继续独立返回 configRevision、baseUrl、当前员工 apiKey，仅 Main 消费。模型能力目录不包含 Token、Key、Authorization、每模型 Base URL 或本地 providerId。

Main 获取与目录一致 revision 的凭据，负责企业模型授权 generation；Host/Agent 按目录 ID、协议和当前授权绑定调用。服务端的模型 UUID 不能用显示名替代；Desktop 生成的 `enterprise:{id}:{apiType}` 不需要后端保存或下发。

目录启用不等于员工已绑定 Key，也不等于上游 Key 有权调用该模型。后端必须分别报告目录、员工 Key 分配与真实可调用状态；未分配 Key 不导致企业登出。

## 9. 保存、校验、发布、旧数据的处理

1. 保存草稿允许不完整；待确认放在校验摘要里，不给每个 boolean 做一整页“待确认”下拉。无证据的模板事实也不能被默认开关掩盖。
2. 发布验证每个所选协议的完整配置、映射与 `(model, apiType)` 冲突；禁止未知字段。建议增加正安全整数检查和 `maxOutputTokens <= contextWindow` 的一致性检查；这两项属于新增发布策略，不声称现有 schema 已检查跨字段关系。
3. 修改模型 ID/协议沿用当前自动停用规则；显示名/排序修改无需强制停用。完整能力更新只在保存成功且重新验证后生效，不让员工看到中间草稿。
4. 协议改变重新选择/确认对应模板，不能盲目复用原映射；保留其它未变协议的配置。
5. 旧完整配置导入表单时，保存为显式覆盖并标明“历史自定义”；不拿新模板默认值覆盖旧设置。无法无损展示的高级字段保留专家配置，不能保存一次就消失。
6. 模板生成配置、编辑意图、发布索引和全局 revision 在同一事务里提交。更新冲突返回 409；草稿无效返回控件级 path，不能只显示通用错误。
7. 上线先双读旧/新编辑记录，发布输出保持 v2；新增数据库迁移，不修改历史迁移 checksum。回滚可以继续读取已生成的完整 v2 配置。
8. 后端当前已存在 3.0.0 契约包与资源拆分，Desktop 当前消费 2.0.0。对本次方案只校验模型目录部分兼容；不在本轮顺带宣称整个新 bootstrap 已兼容。

## 10. 分阶段改造计划

| 阶段          | 后端                                                | 管理端                                | Desktop 验收                                             |
| ------------- | --------------------------------------------------- | ------------------------------------- | -------------------------------------------------------- |
| P0 定稿       | 固定编辑字段、模板归属、映射规则                    | 确认首屏与高级区                      | 按当前 v2 schema 校验样例                                |
| P1 模板与解析 | 新增固定版本模板、预览与字段来源，保存 editorConfig | 先接只读预览                          | 单/双协议配置都完整可解析                                |
| P2 表单改造   | 新增 form DTO 适配，复用已有模型目录发布服务        | 基础/高级分组，移走内部字段，差异编辑 | 不恢复本地 Key/端点设置                                  |
| P3 迁移与发布 | 历史配置无损导入、乐观锁、冲突/校验                 | 恢复继承、明确启停和缺失提示          | 刷新目录、选择模型/协议、推理档位正常                    |
| P4 联调       | 发布正确权限和员工 Key                              | 错误定位、空目录和不可用状态          | 用真实 SDK 检查最终 raw JSON 的预算/推理参数、流式与取消 |

本轮交付的是方案与已校验格式样例，不是已实现上述新接口或模板。真实模型调用联调仍需单独具备模型发布与员工 Key 授权条件。

## 11. 验收要点

- 不懂 MFJS/表达式的管理员，使用已审阅模板只需填写模型身份、协议与 Token 上限即可完成配置。
- 未知模型允许保存草稿，但在工具/系统事实未确认时不能伪装成可发布。
- 明确 false、继承和未配置可区分；恢复模板后旧覆盖消失，历史自定义保存不丢字段。
- 双协议公共能力可以共用，协议差异最终输出完整覆盖；不能把 sparse overlay 下发 Desktop。
- 无推理档位、错误映射、预算错误、非法协议、重复模型协议返回对应字段错误。
- 同一目录样例同时通过 Desktop 所安装契约与后端当前模型目录 schema；不以 npm 主版本号推断兼容。
- 最终 SDK 请求包含正确的 reasoning/max-output 字段；不会误改 model，不重复注入 Key，不请求错误协议端点。
- 目录更新、Key 未分配、401、426、空目录不白屏，模型状态与企业登录状态独立。

附件 `enterprise-model-contract-examples.json` 提供管理表单请求、单协议与双协议目录片段；可直接供后端作为契约 fixture 使用。

## 12. 本轮格式验证结果

- 文档中的 2 段 JSON 可正常解析。
- 附件包含 2 个模型目录样例、3 个模型/协议绑定，均通过 Desktop 当前安装的 2.0.0 与后端当前 3.0.0 包中的 `modelCatalogSchema`。
- 使用实际受限 Option Map 编译器执行 5 组推理/预算组合，验证预算写入正确的协议字段，且保留原 model ID。
- 以上验证只覆盖模型目录格式和表达式结果，不代表新 form 接口、模板解析、整个 bootstrap 或真实模型调用已实现/验收。
