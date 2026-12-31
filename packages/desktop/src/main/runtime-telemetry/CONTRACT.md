# runtime-telemetry

`desktopRemoteUsageArmsTelemetry.ts` 汇总远程连接结果、活跃会话数量和断开事件，由桌面主进程调用。

进程资源汇总、磁盘统计和远程设备标识使用各自进程的采集入口。事件发送前删除敏感文本，设备标识初始化失败不阻断启动。
