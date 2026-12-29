# YZCode 开发与安装版图标

开发版与安装版统一使用 YZCode 标识，不叠加 DEV/Preview 角标。

唯一源为 `public/logo/mark.svg`；尺寸、平台资源、生成命令和验证范围见 `doc/yzcode-brand-icons.md`。

Windows 窗口和任务栏读取 `build/icon_windows.png`；打包 exe/安装器读取新 ICO。macOS 开发副本在签名前写入 `yzcode.icns` 和 `CFBundleIconFile`，图标摘要参与缓存指纹；安装包使用 `build/icon.icns`。

不修改当前安装应用或清理系统图标缓存。安装版需要重新打包安装后更新。
