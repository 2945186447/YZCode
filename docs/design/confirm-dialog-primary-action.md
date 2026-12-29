# 二次确认弹窗主按钮规范

## 背景

二次确认弹窗用于保护用户即将执行的操作。此前不同业务会把确认按钮渲染成 primary、warning 或 destructive，导致同样是“确认继续”的按钮在不同弹窗里颜色跳变。

## 规范

- 二次确认弹窗的确认按钮统一使用主按钮样式。
- 取消按钮继续使用次级按钮样式，保持操作层级清晰。
- 删除、停止、离开、刷新失效链接等风险语义通过标题、描述和按钮文案表达，不再通过确认按钮颜色区分。
- `ConfirmDialogRequest` 不提供按钮颜色或 variant 配置，调用方不得通过弹窗请求覆盖确认按钮样式。
- 独立使用 `AlertDialogAction` 的确认弹窗也应保持确认按钮为主按钮，除非后续设计规范明确引入新的确认按钮语义层级。

## 当前影响面

- 全局 `ConfirmDialogHost` 的确认按钮。
- 各业务自带确认弹窗使用的独立 `AlertDialogAction`。

## 操作按钮文字

- 全项目确认、删除、取消及告知弹窗的操作按钮仅显示动作名称，不在文字后附加 `esc`、`Esc`、`⏎` 等快捷键提示。
- 全局 `ConfirmDialogHost` 与 `AlertDialogHost` 统一执行此规则；移除 `showKeyboardHints` 请求选项及业务调用处的冗余配置，按钮不再为提示预留宽度。
- 代码预览评论编辑器中的取消、提交按钮同样只显示动作名称，删除用于拼接后缀的格式化函数；保留评论键盘事件处理。
- 仅移除按钮内的提示展示。既有 Escape、Enter、焦点管理、危险操作限制和确认结果语义保持不变。
- 验收：默认确认、删除确认、更新确认、单按钮告知弹窗在深浅主题和中英文下只显示动作名称；点击取消/确认仍返回对应结果，Escape 关闭与 Enter 确认仍按原规则执行。

## 本次验证

- `pnpm typecheck`、`pnpm lint` 与受影响组件格式检查通过；Lint 为 0 告警、0 错误。
- 浏览器回归 `update-confirmation.test.mjs`：390/512/1200 宽度 × 深浅主题 × 中英文，共 12 个场景全部通过；覆盖默认确认、删除、更新、告知按钮文字，以及取消、Escape、Enter 和点击确认结果。使用本地 fixture 与 headless Edge，未调用真实删除服务。
- 仓库根目录运行 `node work/enterprise-auth/build-confirmation.mjs` 后，可复用本地 UI fixture 服务：设置 `UI_CONFIRMATION_FIXTURE_URL=http://127.0.0.1:5176/confirmation.html` 和 `CHROME_EXECUTABLE_PATH`，执行 `pnpm --dir packages/desktop exec node --test ../../packages/ui/test/browser/manual-review/pending/update-confirmation.test.mjs`。不设置 fixture URL 时沿用测试自带 Vite 服务。
- 架构检查前后同为 9 项既有问题，本次未新增。
