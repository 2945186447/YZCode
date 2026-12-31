# ZCODE_ENV 环境收敛

## 背景

历史上桌面端同时使用 `ZCODE_ENV`、`ZCODE_API_ENV` 和
`ZCODE_DESKTOP_BUILD_ENV*` 表达构建形态、API 环境和发布产物环境，容易让测试
产物误带开发行为，也让 CI 默认值难以判断。

## 目标

`ZCODE_ENV` 是唯一产品环境变量，枚举只保留：

- `test`：测试环境，使用测试 API / OAuth endpoint，允许展示测试专用菜单。
- `production`：正式环境，使用正式 API / OAuth endpoint，隐藏测试专用菜单。

本地开发不是产品环境。通用构建器未显式设置 `ZCODE_ENV` 时默认按 `test` 运行；
桌面默认启动和远程初始化入口显式选择 production，具体规则见下文。本地调试能力
由运行形态判断，例如 Electron 是否 packaged、Vite dev mode 或专用 debug 开关。

## 桌面应用和安装包

根目录 `.env.app` 管理桌面应用信息。开发和打包共用，按环境调整时在下文的
企业配置文件中覆盖同名项，构建进程变量优先。执行 `pnpm bundle:desktop` 和
生成生产元数据时始终选用生产配置，与后端测试标记 `_TEST` 无关。

| 配置                            | 作用                                                                                      |
| ------------------------------- | ----------------------------------------------------------------------------------------- |
| `APP_NAME`                      | 安装包、应用名称、运行时默认名称及数据目录名。重命名不会迁移原用户数据                    |
| `APP_ID`                        | Electron Builder 和 Windows 任务栏标识。已发布应用应保持稳定                              |
| `APP_VERSION`                   | 三段数字版本号。留空跟随根 package.json，覆盖只影响桌面构建，不修改仓库版本和发布标签     |
| `APP_AUTHOR`、`APP_DESCRIPTION` | 安装包作者、描述及关于窗口的版权信息                                                      |
| `APP_ICON`                      | Windows 可执行文件、窗口、托盘和渲染页 favicon 共用的 ICO 文件，路径相对 packages/desktop |
| `APP_INSTALLER_ICON`            | Windows 安装和卸载程序的 ICO 文件，路径相对 packages/desktop                              |
| `APP_DIST_DIR`                  | 安装包输出目录，相对 packages/desktop。兼容已有 CI 变量 `ZCODE_DESKTOP_DIST_DIR`          |

修改后重新启动开发命令或完整打包。生产编译成功才记录应用配置、图标内容和企业配置的摘要。
打包前核对摘要，缺失或不符时拒绝复用旧产物，包括 `--skip-build`。
仅调整输出目录不影响已编译的应用。
验收时核对主进程、渲染进程、关于窗口和安装包版本一致，重用旧缓存不会覆盖新值，
打包后不再读取本机 APP 配置。未编译的身份模块从 `.env.app` 读取默认值，macOS 发布检查未传路径时按生产应用名查找安装目录。后端切换不改变应用身份。Linux 包名、协议和平台签名保持原规则。

应用名也用于企业登录、欢迎页、工作区标题、各语言的界面文案、托盘、系统右键菜单、
重启与升级提示和 Windows 安装界面。主进程与渲染进程接收同一构建值。
翻译只处理应用自带的模板，保留用户输入和服务端数据。验收时用含空格和 & 的名称检查
窗口标题、翻译、原生菜单、安装包名称及升级提示，确认不会改写占位参数。
协议头、URL scheme、凭据库、已有存储目录、系统注册项的归属标记以及独立组件的
签名身份保持稳定，不用显示名替换。演示更新允许独立的模拟版本。
验收时检查 Windows 各窗口与托盘解析到同一份随包 ICO，页面图标取自同一文件。
macOS 和 Linux 的系统图标仍使用平台专用的 ICNS 和 PNG，应用内插画和 SVG 独立维护。

## YZCode 企业桌面配置

桌面主进程构建时读取仓库根目录的四项企业配置。所有 `pnpm dev:desktop*`
启动命令使用 `.env.development`，生产构建（`NODE_ENV=production`）使用
`.env.production`。`ZCODE_ENV` 仍由脚本选择，不决定企业服务地址。

| 变量                          | 用途                                                                      | 开发默认值              |
| ----------------------------- | ------------------------------------------------------------------------- | ----------------------- |
| `ENTERPRISE_API_BASE_URL`     | 登录、企业目录、模型和桌面更新共用的 HTTP(S) 源，只含协议、主机和可选端口 | `http://127.0.0.1:8787` |
| `ENTERPRISE_API_TIMEOUT_MS`   | 每次企业 API 请求和登出请求的超时，不影响模型流和 MCP                     | 10000                   |
| `ENTERPRISE_SYNC_INTERVAL_MS` | 会话同步成功后的轮询间隔                                                  | 300000                  |
| `ENTERPRISE_SYNC_RETRY_MS`    | 会话同步失败后的重试间隔                                                  | 30000                   |

低到高依次为模式文件、共用的 `.env`、仅开发时的 `.env.local`、对应的
`.env.development.local` 或 `.env.production.local`、构建进程环境变量。
建议将 `.env.example` 复制为对应的模式本地文件，只填写需要覆盖的项。
共用的 `.env` 也影响生产构建。生产地址必须显式提供，推荐 HTTPS。
修改后重启开发命令或重新打包，安装后不能通过环境变量替换更新源。
开发态读取本地文件时，不向 Host 和工具进程转发这四项构建配置，避免子进程打包时误用开发地址。

验收时检查开发默认值、本地覆盖与 CI 优先级、生产环境隔离、主进程注入和
E2E 构建缓存失效。缺失地址、非法源、非正整数或超出计时器范围的毫秒数须在构建时拒绝。
E2E 供应商凭据仍单独使用 `.env.e2e.local`。

## 共享模块的兼容配置

旧 ZCode 和 ZAI 链接已由 shared 提供默认值，根目录模板不再重复声明。
如需单独覆盖，以下变量仅影响相应的兼容功能：

- `ZCODE_TEST_BASE_URL`
- `ZCODE_PRODUCTION_BASE_URL`
- `ZAI_TEST_OAUTH_ORIGIN`
- `ZAI_PRODUCTION_OAUTH_ORIGIN`
- `ZAI_TEST_BUSINESS_BASE_URL`
- `ZAI_PRODUCTION_BUSINESS_BASE_URL`
- `ZAI_TEST_OAUTH_CLIENT_ID`
- `ZAI_PRODUCTION_OAUTH_CLIENT_ID`

构建配置根据 `ZCODE_ENV` 选择对应链接，并向 renderer 注入公开的 `VITE_*` 值。
renderer、host/service 和 agent 里的 ZCode API、远控链接、zcode-plan OpenAI/Anthropic
入口都通过 `@zcode/shared` 的 endpoint resolver 派生，业务代码不要再手写
`zcode.z.ai` / `zcode.z.ai` 的 zcode-plan URL。

## Endpoint resolver

`packages/shared/src/zcodeEndpoint.ts` 是产品环境域名的唯一事实源。运行时调用方必须把
当前 `env` 显式传入 resolver，不能在 service/provider 内部读取编译期全局 `ZCODE_ENV`。

默认域名矩阵：

| 产品环境     | ZCode API            | ZAI OAuth           | ZAI Business API   | BigModel API          |
| ------------ | -------------------- | ------------------- | ------------------ | --------------------- |
| `test`       | `https://zcode.z.ai` | `https://chat.z.ai` | `https://api.z.ai` | `https://bigmodel.cn` |
| `production` | `https://zcode.z.ai` | `https://chat.z.ai` | `https://api.z.ai` | `https://bigmodel.cn` |

覆盖优先级：

1. 完整 URL 覆盖优先，例如 `ZAI_OAUTH_AUTHORIZE_URL`、`BIGMODEL_OAUTH_AUTHORIZE_URL`。
2. 不带环境前缀的 origin/base 覆盖其次，例如 `ZCODE_BASE_URL`、`ZAI_OAUTH_ORIGIN`、`ZAI_BUSINESS_BASE_URL`、`BIGMODEL_API_BASE_URL`。
3. 环境 scoped 覆盖再次，例如 `ZCODE_TEST_BASE_URL`、`ZAI_PRODUCTION_OAUTH_ORIGIN`、`BIGMODEL_TEST_API_BASE_URL`。
4. 最后使用 shared resolver 内置默认域名。

`.env.development` 本身不选择产品环境。
桌面启动脚本按所选命令显式注入 `ZCODE_ENV`；默认 `pnpm dev:desktop` 当前指向正式环境，
测试环境必须显式使用 `pnpm dev:desktop:test`。

## 启动与 CI

- `pnpm dev:desktop` 默认等同于 `pnpm dev:desktop:prod`。
- `pnpm dev:desktop:test` 显式注入 `ZCODE_ENV=test`。
- `pnpm dev:desktop:prod` 显式注入 `ZCODE_ENV=production`。
- `pnpm bootstrap:with-remote` 在 `ZCODE_ENV` 未设置或空白时向全部构建子进程注入
  `production`；显式 `test|production` 保留，非法值在任何初始化动作前拒绝。
  测试环境产物应搭配 `pnpm dev:desktop:test`，详见 [Bootstrap 命令](bootstrap.md)。
- CI 未传 `ZCODE_ENV` 时默认 `production`。
- CI 只接受 `ZCODE_ENV=test|production`，不再读取
  `ZCODE_DESKTOP_BUILD_ENV*` 或 `ZCODE_API_ENV`。
- `ZCODE_ENV=test` 只允许构建、收集、上传测试产物；`publish-release.sh`
  会拒绝测试环境调用正式 release API。

## 安装包命名

正式环境安装包保持原有文件名，例如 `ZCode-3.0.0-mac-x64.dmg`。
测试环境安装包在架构后追加 `_TEST`，例如 `ZCode-3.0.0-mac-x64_TEST.dmg`。
同一规则适用于 macOS、Windows、Linux 产物，避免测试包与正式包在下载、上传或人工验收时混淆。
构建产物飞书通知会显示“测试环境/正式环境”标识；release 发布通知只用于正式发布。
