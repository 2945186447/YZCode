# 数据设计文档

## 1. 存储说明

- 企业 opaque access token：仅 OS 安全凭据存储。
- 企业 bootstrap 快照：在 Desktop 本地设置/缓存存储里保存最近一次成功配置，用于离线启动与展示；需包含 `configRevision`、更新时间和结构版本。此快照不能作为模型调用授权凭据。
- 历史用户 provider API Key/Provider 文件：停止读取、迁移、编辑与使用；本次不读取密钥正文，不物理擦除旧文件。企业模型仅由企业服务管理。
- 官方 OAuth access token、refresh token、账号身份/套餐缓存：本次实施按用户要求立即删除，不备份、不恢复。

## 2. 数据表 / 数据结构定义

企业 token 数据由凭据 adapter 管理，不定义 SQLite 表：`enterprise-desktop-auth/access-token`（具体 key 需与当前 credential adapter 命名规则一致）。bootstrap cache 建议结构：

```ts
interface EnterpriseBootstrapCache {
  schemaVersion: 1;
  configRevision: number;
  syncedAt: string;
  employee: EmployeeProfile;
  mcpAgents: McpAgent[];
  modelCapabilities: ModelCapability[];
  featureFlags: Record<string, boolean>;
  desktopUpdate: DesktopUpdate;
}
```

不在 cache 中保存 access token、密码、provider 密钥或未脱敏的服务错误响应。

## 3. 索引、关联关系说明

不新增数据库索引。模型目录项以企业 `id` 为稳定身份；员工资料通过 token 会话关联。缓存需要按 employee id 与企业 base URL 隔离，用户登出/切换时避免向另一员工展示旧 bootstrap。

## 4. 数据保留、备份、脱敏策略

- 官方 OAuth token、refresh token、官方账号资料缓存和官方套餐/权益缓存：无备份删除。
- 历史用户 provider API Key 文件仅留存且不生效；普通设置、会话和工作区数据保留。Agent 使用独立空配置文件，避免从旧路径恢复 Key。
- 企业 Token：logout、401、账号失效时删除；不写日志。
- bootstrap cache：保留最近一次有效版本以支持离线启动；更新采用完整成功响应原子替换；不把缓存目录当作授权来源。
- 登出失败重试记录仅含请求时间/结果/非敏感员工标识；Token 已本地删除后不保存在重试文件。服务端撤销重试机制需要服务端契约补充，若无可安全重试 token，客户端只能记录失败并在下次登录时由服务端会话策略过期清理。
