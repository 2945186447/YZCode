import { useEnterpriseSession } from "./EnterpriseAuthGate.js";
import { useMcpStore } from "@/store/mcpStore.js";
import {
  SettingsResourceGroupHeader,
  SettingsResourceList,
} from "@/settings/SettingsResourceGroup.js";
import { McpStatusDot } from "@/settings/McpServerList.js";
import { Cable } from "lucide-react";

/** 只展示 Main 下发的目录，不读取 Provider Settings 或挂载本地密钥编辑器。 */
export function EnterpriseModelSettings() {
  const state = useEnterpriseSession();
  const models = state?.bootstrap?.modelCapabilities ?? [];
  return (
    <div className="space-y-6 text-ui-base">
      <header className="space-y-2">
        <h2 className="text-ui-lg font-semibold">企业模型</h2>
        <p className="text-ui-sm leading-relaxed text-foreground-subtle">
          配置由企业管理员统一发布，本地不支持新增或修改 API Key、服务地址和模型。
        </p>
      </header>
      <p
        role="status"
        className="rounded-lg border border-border bg-surface px-4 py-3 text-ui-sm leading-relaxed text-foreground-subtle"
      >
        {state?.status === "offline"
          ? "当前展示缓存目录，企业服务恢复后重新校验。"
          : "模型目录已由企业统一管理。"}
        {state?.models?.status === "ready"
          ? "企业模型已就绪。双协议模型默认主要协议，可在会话模型选择器切换其他协议。"
          : state?.models?.status === "not-configured"
            ? "尚未分配模型 Key，请联系管理员。"
            : state?.models?.status === "syncing"
              ? "模型配置正在同步，完成后可使用。"
              : state?.models?.status === "empty-catalog"
                ? "管理员尚未发布模型。"
                : "模型服务暂不可用，调用已暂停。"}
      </p>
      <section className="space-y-3">
        <h3 className="font-medium">模型目录</h3>
        {models.length ? (
          <div className="space-y-4">
            {[...new Set(models.map((model) => model.provider))].map((provider) => (
              <section key={provider} className="overflow-hidden rounded-xl border border-border">
                <h4 className="border-b border-border bg-surface px-4 py-2 text-ui-sm font-medium">
                  {provider}
                </h4>
                <ul className="divide-y divide-border">
                  {models
                    .filter((model) => model.provider === provider)
                    .map((model) => (
                      <li key={model.id} className="min-w-0 space-y-1 px-4 py-3">
                        <p className="break-words font-medium">{model.displayName}</p>
                        <p className="break-all text-ui-sm text-foreground-subtle">{model.model}</p>
                      </li>
                    ))}
                </ul>
              </section>
            ))}
          </div>
        ) : (
          <p className="text-ui-sm text-foreground-subtle">管理员尚未发布模型能力。</p>
        )}
      </section>
    </div>
  );
}
/** 企业 MCP 由主进程自动连接，设置页只展示目录和状态。 */
export function EnterpriseMcpSettings({ query = "" }: { query?: string }) {
  const state = useEnterpriseSession();
  const snapshots = useMcpStore((store) => store.statusSnapshots);
  const items =
    state?.bootstrap?.mcpServices.filter((item) =>
      `${item.name} ${item.description}`.toLowerCase().includes(query.trim().toLowerCase()),
    ) ?? [];
  if (!items.length) return null;
  return (
    <section className="space-y-4" data-enterprise-mcp="true">
      <SettingsResourceGroupHeader title="企业 MCP" count={items.length} />
      <SettingsResourceList
        items={items}
        getKey={(item) => item.id}
        renderItem={(item) => {
          const runtime = snapshots[`enterprise:${item.id}:${item.name}`];
          const isStdio = item.connectionType === "stdio";
          const local = state?.mcpConnections?.[item.id];
          const connectionStatus =
            local?.status === "authorized" ? runtime?.status : (local?.status ?? runtime?.status);
          const status =
            state?.status !== "ready"
              ? "disconnected"
              : connectionStatus === "failed"
                ? "error"
                : connectionStatus === "disabled"
                  ? "unknown"
                  : (connectionStatus ?? "unknown");
          const label =
            state?.status !== "ready"
              ? "等待企业连接"
              : status === "connected"
                ? "已连接"
                : status === "connecting"
                  ? "连接中"
                  : status === "error"
                    ? "连接失败"
                    : status === "disconnected"
                      ? "已断开"
                      : local?.status === "authorized"
                        ? "已授权，等待连接"
                        : isStdio
                          ? "自动连接中"
                          : "待连接";
          return (
            <div
              className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 transition-colors hover:bg-hover"
              data-enterprise-mcp-id={item.id}
              data-mcp-status={status}
            >
              <div className="relative flex size-9 shrink-0 items-center justify-center rounded-xl bg-background text-foreground-subtle">
                <Cable className="size-4" aria-hidden="true" />
                <span className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-background">
                  <McpStatusDot status={status} reason={label} />
                </span>
              </div>
              <div className="min-w-0">
                <p className="truncate text-ui-base font-medium text-foreground">{item.name}</p>
                <p className="mt-0.5 break-words text-ui-sm text-foreground-subtle">
                  {item.description || "由企业管理员发布"}
                </p>
                {local?.message ? (
                  <p className="mt-1 text-ui-sm text-destructive">{local.message}</p>
                ) : null}
              </div>
              <span className="text-ui-sm text-foreground-subtle">{label}</span>
            </div>
          );
        }}
      />
    </section>
  );
}
