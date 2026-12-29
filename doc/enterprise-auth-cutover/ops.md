# 运维 & 上线文档

## 1. 环境要求

按仓库 `.nvmrc`、`mise.toml`、package scripts 与 lockfile 的 Node/pnpm 版本。企业 API 经 TLS 访问；企业 base URL 从签名企业构建配置注入。

## 2. 配置说明（附配置示例）

最新策略：本地 API Key/Provider 入口已下线，Desktop Host 固定企业管理策略。历史配置停止读取和写入，也不再向远端分发；Agent 使用独立的空配置。首次切换后需重启 Desktop 使 Host 策略生效。当前模型代理契约未接入，因此不能调用模型；仅展示企业目录，不用本地 Key 兜底。下文有关 Key 保留的早期说明仅指文件未被物理删除，不代表可继续使用。

```text
ENTERPRISE_API_BASE_URL=https://enterprise.example.invalid
```

该值由企业版构建/发行配置设置，普通员工界面不可改。登录请求另带设备名称、平台、Desktop 版本。禁止将账号密码或 Token 放入环境文件、普通设置文件或日志。

## 3. 部署、发布步骤

本需求先完成代码与本地验收，不发布部署。实际企业服务需先提供认证与 bootstrap endpoint。清理官方 OAuth 凭据的代码不得在文档确认前运行；实施时须核对白名单并验证 API Key 保留。

## 4. 日志查看方式

沿用 Desktop Main/Renderer 诊断日志。只记录 endpoint 分类、HTTP 状态、configRevision、重试阶段与非敏感员工 ID；禁止记录 authorization header、token、密码或完整响应体。

## 5. 监控 & 告警配置

客户端记录登录成功/失败类型、bootstrap 同步状态、版本差异、离线 cache 年龄和 auth 401 事件，不记录凭据。服务端按其运维策略监控登录失败率、401、bootstrap 5xx 和 config version 可用性。

## 6. 故障排查清单

- 登录失败：检查企业 base URL/TLS、HTTP 状态和字段校验；勿复制密码或 token 到日志。
- 启动停留登录页：确认是否已有可用 bootstrap cache；检查 `/auth/me` 返回类别。
- 主界面旧配置：检查 configRevision 与最近成功同步时间。
- 模型不可发送：当前企业代理尚未接入，预期禁止调用；补充代理契约并完成接入前不得恢复本地 Key。缓存仅显示，不授予调用权限。
- 旧客户端显示官方登录：确认构建版本；官方 OAuth 入口只在企业接入切换完成后移除。
- API Key 消失：检查清理白名单是否误包含用户 provider credential namespace，先停止迁移并恢复保留数据。

## 7. 回滚方案

优先回滚到旧构建版本。官方 token/账号 cache 已按要求无备份清除，因此回滚后用户需要重新执行官方登录；用户自填 API Key 不应受影响。企业 Token/bootstrap cache 与官方数据使用独立 key namespace，回滚不得把企业 Token 解释为官方 OAuth token。
