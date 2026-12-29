import { enterpriseAgentUnavailableReason } from "@zcode/shared/enterprise-auth";
import { useEnterpriseSession } from "./EnterpriseAuthGate.js";
import {
  SettingsResourceGroupHeader,
  SettingsResourceList,
} from "@/settings/SettingsResourceGroup.js";
import { useZCodeIntl } from "@/i18n/IntlProvider.js";
import { WorkflowAgentFace } from "@/components/workflow-timeline/WorkflowAgentFace.js";
import { SUBAGENT_WORKFLOW_COLOR, resolveSubagentColorFromName } from "@/lib/subagentColors.js";
import type { AgentColor } from "@zcode/shared";

function EnterpriseAgentBadge({ children }: { children: string }) {
  return (
    <span className="inline-flex min-h-5 items-center rounded-md bg-surface px-1.5 py-0.5 text-ui-sm text-foreground-subtle ring-1 ring-border">
      {children}
    </span>
  );
}

/** 企业目录只读，不借用本地 Markdown 路径或个人编辑表单。 */
export function EnterpriseAgentSettings({
  query = "",
  reservedNames = [],
}: {
  query?: string;
  reservedNames?: string[];
}) {
  const { intl } = useZCodeIntl();
  const state = useEnterpriseSession();
  const resources = state?.bootstrap;
  const items =
    resources?.agentProfiles.filter((agent) =>
      (agent.name + " " + agent.description + " " + agent.runtimeName)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    ) ?? [];
  if (!items.length) return null;
  const snapshot =
    resources && state?.models
      ? {
          employeeId: resources.employee.id,
          models: resources.modelCapabilities,
          resources,
          resourcesReady: state.status === "ready",
          state: state.models,
        }
      : null;
  return (
    <section className="space-y-4" data-enterprise-agents="true">
      <SettingsResourceGroupHeader
        title={intl.formatMessage({ id: "settings.subagents.group.enterprise" })}
        count={items.length}
      />
      <SettingsResourceList
        items={items}
        getKey={(agent) => agent.id}
        renderItem={(agent) => {
          const reason = enterpriseAgentUnavailableReason(agent, snapshot, [
            "Explore",
            "general-purpose",
            ...reservedNames,
          ]);
          const color =
            (agent.color as AgentColor | undefined) ??
            resolveSubagentColorFromName(agent.runtimeName);
          const toolsLabel =
            agent.toolPolicy.mode === "none"
              ? intl.formatMessage({ id: "settings.subagents.tools.none" })
              : agent.toolPolicy.mode === "allowlist"
                ? intl.formatMessage(
                    { id: "settings.subagents.toolsCount" },
                    { count: String(agent.toolPolicy.allowedBuiltInTools.length) },
                  )
                : intl.formatMessage({ id: "settings.subagents.tools.all" });
          const modelLabel =
            agent.modelPolicy.mode === "fixed"
              ? agent.modelPolicy.apiType === "openai-responses"
                ? "Responses"
                : "Chat"
              : intl.formatMessage({ id: "settings.subagents.model.defaultMain" });
          return (
            <div
              className="grid cursor-default grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3"
              data-enterprise-agent-id={agent.id}
            >
              <div
                className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-background text-foreground-subtle"
                aria-hidden="true"
              >
                <WorkflowAgentFace
                  avatarIndex={undefined}
                  name={agent.runtimeName}
                  color={SUBAGENT_WORKFLOW_COLOR[color]}
                  idle
                  status={undefined}
                  className="size-5"
                />
              </div>
              <div className="min-w-0">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="truncate text-ui-base font-medium text-foreground">
                    {agent.name}
                  </span>
                  <EnterpriseAgentBadge>{modelLabel}</EnterpriseAgentBadge>
                  <EnterpriseAgentBadge>{toolsLabel}</EnterpriseAgentBadge>
                </div>
                <p className="mt-0.5 line-clamp-2 text-ui-sm text-foreground-subtle">
                  {agent.description ||
                    intl.formatMessage({ id: "settings.subagents.noDescription" })}
                </p>
              </div>
              <span role="status" className="shrink-0 text-ui-sm text-foreground-subtle">
                {reason ?? "可用"}
              </span>
            </div>
          );
        }}
      />
    </section>
  );
}
