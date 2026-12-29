# 技术方案设计文档

## 1. 方案概述

按调用链由外向内下线：产品入口和构建 → UI 与 Desktop IPC → Services/Client/Shared 契约 → Server/relay → 测试、资源与文档。删除各层专用实现，不保留空壳兼容服务。

## 2. 技术选型

沿用仓库 TypeScript、Electron、pnpm workspace、RPC/MessagePort 与现有构建工具；不引入新依赖。

## 3. 模块划分

- 删除 `packages/web`、`packages/web-share`、Android 远控壳和 `share-ui`。
- 从 Desktop/UI 移除 Web 远控、分享入口和专用状态。
- 从 Services/Client/Shared/Server 清理分享服务、远控 relay 协议和对应端点。
- 保留 Desktop Host、普通 RPC、SSH/WSL/Source Server、BrowserView、Agent 与普通会话组件。

## 4. 数据流 / 接口协议说明

删除分享服务 RPC、分享 deep link/IPC 和 Web 远控配对、relay、状态同步 IPC。旧用户数据不迁移、不删除，新代码不再读取或展示专用数据。

## 5. 主流程 + 异常流程、重试策略

桌面和 CLI 主流程按既有实现工作。`zcode --web` 输出明确下线提示并返回非零；旧 Web/远控/分享客户端连接失败。

## 6. 外部依赖清单

移除 Web 构建、分享 API 客户端、远控 relay 客户端及其专用发布依赖；保留核心 API、CLI、SSH/WSL 和 Desktop 依赖。

## 7. 安全、权限、性能方案

分享和远控端点、IPC、凭据读取停止注册；保留普通 Host/Renderer IPC allowlist 与 SSH/WSL 鉴权边界。
