import type { ModelSelectionView } from "./contract.js";
import type { EnterpriseAuthState } from "@zcode/shared/enterprise-auth";

/** 使用 Host 的真实 Registry 投影；只允许当前企业目录绑定。 */
export function projectEnterpriseModelView(
  view: ModelSelectionView,
  state: EnterpriseAuthState,
): ModelSelectionView {
  const providers = view.providers.filter((provider) => {
    const access = provider.config.access;
    return (
      access?.type === "enterprise-managed" &&
      state.bootstrap?.modelCapabilities.some(
        (model) =>
          model.id === access.modelId &&
          model.apiTypes.includes(
            provider.config.api?.type as "openai-responses" | "openai-chat-completions",
          ),
      )
    );
  });
  if (state.status !== "ready" || state.models?.status !== "ready")
    return {
      ...view,
      revision: Math.max(view.revision, state.revision),
      providers: [],
      effectiveSelection: null,
      selectionIssue: "provider-not-found",
    };
  return { ...view, providers };
}
export function assertEnterpriseModelAccess(
  state: EnterpriseAuthState,
  selection: { providerId: string; modelId: string } | null | undefined,
): void {
  if (state.status !== "ready") throw new Error("企业授权暂不可验证，请恢复连接后重试。");
  if (state.models?.status !== "ready")
    throw new Error("企业模型尚未就绪，请检查模型配置状态或联系管理员。");
  if (
    !selection ||
    !state.bootstrap?.modelCapabilities.some(
      (model) =>
        model.model === selection.modelId &&
        (model as import("@zcode/shared/enterprise-auth").EnterprisePublishedModel).apiTypes.some(
          (apiType) => selection.providerId === `enterprise:${model.id}:${apiType}`,
        ),
    )
  )
    throw new Error("当前模型未在企业能力目录中授权，请联系管理员配置。");
}
