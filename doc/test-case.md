# 测试用例文档

## 1. 测试范围

Desktop 主流程、SSH/WSL、CLI/TUI/Agent、Server HTTP/stdio、构建入口、远控和分享残留清理。

## 2. 正常流程用例

- Desktop 启动、登录、打开工作区、创建/恢复会话、发送任务、流式输出、文件、终端、Git、插件、设置与重启。
- CLI/TUI 与 Agent 非交互调用；Server HTTP/stdio；SSH/WSL 工作区连接。
- BrowserView/Browser Use 保持可用。

## 3. 边界场景用例

- 本地存在旧分享记录和设备配置文件时，Desktop 正常启动且不读取/展示这些数据。
- 普通会话 Markdown、附件、代码块和只读内容继续渲染。
- `zcode --web` 返回非零并打印下线提示。

## 4. 异常场景用例

- 旧 Web/远控/分享链接无法建立新版本连接。
- 删除专用包后 workspace 构建、测试清单和架构策略没有悬空引用。

## 5. 预期结果 + 验证方式

执行架构检查、类型检查、Lint、受影响工程测试和 Desktop/CLI/Server 验收。环境阻塞必须标记未验证，不得宣称通过。
