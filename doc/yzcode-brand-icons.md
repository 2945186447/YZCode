# YZCode 品牌图标统一

用户提供的 120×120 SVG 是唯一几何源：保留 path、evenodd 填充规则和 `translate(60 60) scale(0.78) translate(-60 -60)`。界面按容器尺寸等比缩放并继承 currentColor；系统图标沿用现有深色圆角底座，Windows 使用全画布底座，macOS 使用带透明安全边距的底座。开发与安装版使用相同品牌，不叠加 DEV/Preview 图形。

占比规则：SVG 视口填满方形底座，内部只使用源文件的 0.78 缩放，不再通过调用方宽度二次缩小。标识最长边约占底座 75%（按用户要求的约 80%视觉占比）；保持原图宽高比例，不强行把高宽都拉到 80%。macOS 的透明安全边距属于系统图标画布，标识相对其可见底座的占比与 Windows 相同。标题栏、启动页、登录页、关于窗口及旧品牌图片入口统一遵循此规则。

源文件 `public/logo/mark.svg`。生成脚本 `scripts/generate-brand-icons.mjs` 从源生成：React 品牌图形、HTML 启动壳/关于窗口、首页装饰 SVG、PNG 多尺寸、Windows ICO、macOS ICNS、安装器/托盘/Chrome 连接器图标。第三方 Provider、文件类型与功能图标不作品牌替换。

React 图形由现有 ZCodeAboutLogo 公开组件承载；内部旧符号名保留供调用者兼容，实际几何一致。RootStartupLoading 复用该组件。静态 HTML 和普通 SVG 由同一脚本生成，避免下一次只改某一份内联路径。

Windows ICO 包含 16/20/24/32/40/48/64/128/256 尺寸；macOS ICNS 包含标准 16 至 1024 的 PNG representations，包括 Retina。PNG 同时覆盖既有文件与常用 DPI 尺寸。macOS 开发 .app 副本写入新 ICNS/CFBundleIconFile，缓存指纹包含图标摘要；不修改 node_modules 或已安装应用。

验收：源路径一致；PNG 透明度/尺寸正确；ICO、ICNS 目录及帧尺寸可解析；打包资源和开发 bundle 图标指向新资源；亮/暗主题和 20/40/96 px 品牌显示无拉伸。运行工程门禁、Lint、类型与受影响构建。Windows 可做本地 Electron 读取验证；macOS 安装/Dock/Finder 的系统缓存实际表现需 macOS 实机确认，不以容器文件有效代替实机验收。

只修改项目源码与资源，不替换当前安装版本、不自动重启或清理系统图标缓存。现有已安装 exe/.app 的图标需重新打包安装才更新。

## 维护命令

从仓库根目录执行 `node scripts/generate-brand-icons.mjs`，一次生成 55 份相关资源；`node scripts/generate-brand-icons.mjs --check` 核对是否与源一致。脚本使用已有 Playwright，Windows 默认 Edge、macOS 默认 Chrome，也可用 `--browser=<浏览器可执行文件>` 指定本地浏览器；不新增依赖。生成后对 React 文件执行仓库格式化命令。

## 本次验证

- 图标/开发 bundle/打包目标的工程检查：22 项通过、1 项因 Windows 符号链接权限按现有规则跳过。
- 浏览器组件预览覆盖亮暗主题、20/40/48/96 px 以及 390/1280 px 视口；未捕获页面异常。底座中的 SVG 视口与底座同尺寸，无二次缩小。
- Electron 原生读取 Windows ICO、安装器 ICO、Windows/macOS PNG 成功。ICO 含 9 帧，ICNS 含 11 个常规/Retina representations。
- 资源一致性检查通过。完整 Lint/类型与构建结果记录在本地 `work/enterprise-auth/icon-*.log`，不将本地工程检查等同于安装包或 macOS 实机验收。
- 完整 Lint 为 0 warnings / 0 errors；完整类型检查、桌面 Main/Host/preload 构建和 Renderer 生产构建通过。Renderer 有构建性能/体积提示；CLI 的 Node 精确版本提示仍存在（当前 24.24.0，声明 24.14.0）。
- 架构检查前后均为原有 37 项问题，本次未新增；不将该门禁报告为全部通过。

## 产品名称与运行标识

Windows 安装版保留 APP_ID 和原有用户目录，开发进程以 APP_ID.dev 分组，Electron 默认 userData 目录使用应用名加空格和 Dev。开发与安装版共用品牌图形，显式测试目录优先。后端环境不改变安装身份。两者分开保存窗口会话及单实例锁，不迁移工作区和业务数据。

项目和用户配置目录使用 `.yzcode`。内置技能、工作流监听、诊断和测试夹具应与运行时一致。保留 `.zcode-plugin` 清单目录、`ZCODE_*` 环境变量、`zcode://` 协议、`window.zcode`、已发布请求头、LibreOffice 模块名和历史数据保护规则。

验收时验证 Windows 的两个 AppID 及默认目录不同，安装版与快捷方式一致，项目工作流目录与 CLI 的保存路径一致，随包技能没有指导用户访问旧配置目录。
