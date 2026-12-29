# 测试用例文档

## 1. 测试范围

最新增补：企业模式有历史 Key/模型文件时，设置仅展示企业目录，不挂载本地表单或读取本地配置服务；本地 runtime 读取为空、Personal 更新失败、Facade 写入与配置分发拒绝。即使企业目录中同名模型命中旧 providerId/modelId，也不能选择或调用本地模型；代理未接入时发送明确失败。空目录、离线目录只读可见，普通设置和登录保留。历史文件内容保持原状，测试只使用合成数据。

覆盖企业登录与启动恢复、凭据安全存储、bootstrap/version 同步、账号切换、登出、官方凭据清理、模型目录授权门、官方页面下线、普通 API Key 和 Desktop 核心流程。企业模型代理联调不在本期。

## 2. 正常流程用例

- 管理员预创建的有效员工账号登录成功；Token 只出现在 OS 安全凭据存储；员工资料与 bootstrap 内容显示正确。
- 延迟登录响应：点击登录或按 Enter 后，响应返回前已显示整页启动加载，表单和密码框不再可见，窗控保留；重复提交只产生一次登录请求。成功进入工作区；认证失败或 IPC 异常返回表单，用户名保留、密码清空、错误可见，并可重新输入重试。输入框和按钮保持 40px。
- 重启后 `/auth/me` 成功，读取 bootstrap 后进入主界面；configRevision 未变化不重复拉全量配置。
- 5 分钟版本检查发现 revision 变化后刷新员工配置、MCP/Agent 与模型目录。
- 企业设置展示 `modelCapabilities`；旧 provider/API Key 不再展示、不参与执行，企业代理未接入前无可执行候选。
- 登出时本地 Token 立即清除；退出后普通设置与 provider API Key 仍在。
- 官方 OAuth token、refresh token 与账号/套餐缓存清理；API Key key 未命中清理白名单。
- CLI 不再尝试官方 OAuth 浏览器初始化/轮询；普通 CLI provider 配置和 Agent 运行不回归。

## 3. 边界场景用例

- 登录视觉：Zai Light / Zai Dark 的 390×600、960×760、1280×800 和矮窗口下表单无横向溢出；用户名/密码/登录按钮均为 40px，可通过键盘访问，错误与重试操作可滚动到达。登录前、失败、立即整页加载与成功分支保留既有交互；不新增按钮尾部快捷键提示。
- 新安装且企业后端可达：登录后进入主界面。
- 已有有效 bootstrap cache、认证服务不可达：允许离线进入；模型目录只读可见但模型调用被拒绝。
- 没有有效 cache 且服务不可达：停留登录/加载页并允许重试。
- configRevision 相同、递增、异常回退或 cache schema 版本过旧时行为明确；不以空响应覆盖有效快照。
- 多员工切换时不能展示上一员工 bootstrap；登出清除当前员工私有 cache。

## 4. 异常场景用例

- 登录 400 显示错误且不写 token；登录 500/network error 提示重试。
- `/auth/me` 401 删除 Token 并回登录；500/network error 保留 Token 和 cache。
- bootstrap/config version 401 触发同一失效流程；500/network error 保留最近有效配置并后台重试。
- logout 服务端失败时本地仍退出；诊断日志不包含 token/password。
- 模型授权状态无法验证时拒绝发送；不会回落到官方 OAuth 或本地猜测权限。
- 清理脚本/迁移只删除 Z.ai/BigModel OAuth token、refresh token、官方身份/套餐 cache，不匹配 user provider API Key。
- OAuth deep link 回调、CLI login polling、官方个人套餐 UI 移除后没有悬空 IPC、route、IPC channel 或 dead import。

## 5. 预期结果 + 验证方式

- 对 auth adapter、bootstrap mapper、缓存与清理白名单运行单元测试及安全存储 contract tests。
- 运行受影响 package typecheck、lint、architecture checks 与桌面登录/启动/登出 E2E。
- 通过 UI 运行时检查登录、冷启动、离线启动、401、模型 selector、发送门和企业只读目录，不以 lint 通过代替运行验证。
- 未完成的服务端联调（模型代理、撤销重试、MCP/Agent 认证）记录为明确阻塞，不标成通过。
