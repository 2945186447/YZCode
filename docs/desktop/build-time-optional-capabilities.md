# 桌面构建期可选能力

## 目标

三项能力由构建期配置决定是否启用。正式包默认开启自动更新，普通开发模式默认关闭。

| 能力             | 配置项                                           | 关闭时的行为                                                      |
| ---------------- | ------------------------------------------------ | ----------------------------------------------------------------- |
| ARMS RUM 上报    | `ZCODE_ARMS_RUM_ENDPOINT`                        | 主进程与渲染进程的 ARMS SDK 以 `enable: false` 初始化，不产生上报 |
| 事件上报（数仓） | `ZCODE_TELEMETRY_REPORT_ENDPOINT`                | 遥测事件在发送前直接返回                                          |
| 自动更新         | `ZCODE_AUTO_UPDATE`（`1`、`true`、`yes` 为启用） | 不检查、不下载更新，启动时不强制更新                              |

## 配置来源与优先级

自动更新复用根目录桌面环境配置，优先级从高到低为构建进程变量、模式本地文件、开发专用 `.env.local`、`.env`、模式默认文件。正式包读取 `.env.production.local` 和 `.env.production`，不读取开发专用文件。将 `ZCODE_AUTO_UPDATE=0` 写入 `.env.production.local` 即可关闭本机正式构建的自动更新，空值也表示关闭。修改后重新构建，打包时会校验开关是否与编译结果一致。

两项上报能力按以下顺序解析。

1. 构建进程的环境变量。显式设置为空字符串表示关闭。
2. `config/private/build-defaults.json`。只存在于内部仓库，开源导出不包含。
3. 以上都没有时关闭。

## 所有者与数据流

```
环境变量 / 桌面 .env 文件 / 上报私有默认配置
        │ scripts/build-time-config.mjs（唯一解析入口）
        ▼
desktop tsup（main、host、preload）与 desktop vite（renderer）的 define
        │ __ZCODE_ARMS_RUM_ENDPOINT__ / __ZCODE_TELEMETRY_REPORT_ENDPOINT__ / __ZCODE_AUTO_UPDATE_ENABLED__
        ▼
@zcode/shared env 常量 ── 运行时代码只读这些常量
```

- 未注入 define 的环境（测试、其他 bundle）得到关闭值；vitest 为测试注入固定的事件上报端点，以便验证上报链路。
- 正式包自动更新在 Desktop Main 启动时判定 `ZCODE_PRODUCT_FLAVOR === "production" && ZCODE_AUTO_UPDATE_ENABLED`。未打包时由开发态显式开关启用，详见[开发验证](dev-auto-update-test.md)。
- Agent 的 OTLP 遥测沿用既有机制，由打包环境的 `ZCODE_PACKAGED_AGENT_OTEL_*` 注入，不在本文件范围内。

## 验收

1. 正式包自动更新默认开启，常规开发默认关闭，私有 JSON 不控制更新开关。
2. 没有私有默认配置、也没有环境变量时，两项上报均关闭。
3. 构建进程变量优先，显式空字符串可以关闭单项能力。
4. 类型检查、Lint 与相关单测通过。
