import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import type { EnterpriseAuthPort, EnterpriseAuthState } from "@zcode/shared/enterprise-auth";
import { ZCODE_APP_NAME, DesktopCommandIds } from "@zcode/shared";
import { usePlatform } from "@/hooks/usePlatform.js";
import { useZCodeStore } from "@/store/StoreProvider.js";
import { DesktopOverlayWindowControls } from "@/DesktopOverlayWindowControls.js";
import { Input } from "@/components/ui/input.js";
import { Button } from "@/components/ui/button.js";
import { Label } from "@/components/ui/label.js";
import { RootStartupLoading, ZCodeStartupLogo } from "@/root/RootStartupLoading.js";
import { logger } from "@/logger.js";

const EnterpriseSessionContext = createContext<EnterpriseAuthState | null>(null);
export function useEnterpriseSession(): EnterpriseAuthState | null {
  return useContext(EnterpriseSessionContext);
}
const initialState: EnterpriseAuthState = {
  revision: -1,
  status: "loading",
  bootstrap: null,
  error: null,
  syncedAt: null,
};
export function EnterpriseAuthGate({ children }: { children: ReactNode }) {
  const port = usePlatform().enterpriseAuth;
  return port ? <ActiveEnterpriseGate port={port}>{children}</ActiveEnterpriseGate> : children;
}
function ActiveEnterpriseGate({
  port,
  children,
}: {
  port: EnterpriseAuthPort;
  children: ReactNode;
}) {
  const platform = usePlatform();
  const setUser = useZCodeStore((state) => state.setUser);
  const setRestoring = useZCodeStore((state) => state.setIsRestoringOAuthSession);
  const [state, setState] = useState(initialState);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [serviceReady, setServiceReady] = useState(false);
  const [initializing, setInitializing] = useState(false);
  const [restartRequired, setRestartRequired] = useState(false);
  const mounted = useRef(false);
  const requestPending = useRef(false);
  const accept = useCallback((next: EnterpriseAuthState) => {
    if (mounted.current)
      setState((previous) => (next.revision >= previous.revision ? next : previous));
  }, []);
  const initialize = useCallback(async () => {
    if (requestPending.current) return;
    requestPending.current = true;
    setInitializing(true);
    setLocalError(null);
    setRestartRequired(false);
    try {
      // 企业登录只依赖 Main 认证服务。旧 Host 凭据库恢复失败不能阻断员工输入/登录。
      const next = await port.getState();
      if (!mounted.current) return;
      setServiceReady(true);
      accept(next);
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      const reason =
        message.includes("not allowed") || message.includes("denied")
          ? "permission-denied"
          : message.includes("not found") ||
              message.includes("No handler") ||
              message.includes("not a function")
            ? "bridge-missing"
            : message.includes("Invalid") || message.includes("invalid")
              ? "invalid-input"
              : message.includes("lock") || message.includes("LOCK")
                ? "storage-lock"
                : message.includes("credential") || message.includes("Credential")
                  ? "credential-store"
                  : "unclassified";
      logger.warn("[enterprise-auth] 初始化失败", {
        reason,
        name: error instanceof Error ? error.name : "unknown",
      });
      if (mounted.current) {
        setRestartRequired(reason === "bridge-missing");
        setLocalError("无法连接桌面认证服务，请重试；如刚更新了应用代码，请重启应用。");
        setState((previous) => ({ ...previous, status: "unavailable" }));
      }
    } finally {
      requestPending.current = false;
      if (mounted.current) setInitializing(false);
    }
  }, [accept, port]);
  useEffect(() => {
    mounted.current = true;
    const dispose = port.onStateChanged(accept);
    void initialize();
    return () => {
      mounted.current = false;
      dispose();
    };
  }, [accept, initialize, port]);
  const employee = state.bootstrap?.employee;
  const setEnterpriseServers = useMcpStore((store) => store.setEnterpriseServers);
  useEffect(() => {
    setEnterpriseServers(
      state.status === "ready"
        ? (state.bootstrap?.mcpServices ?? [])
            .filter(
              (item) =>
                item.enabled &&
                (item.connectionType === "http" ||
                  ["authorized", "connected"].includes(
                    state.mcpConnections?.[item.id]?.status ?? "",
                  )),
            )
            .map((item) => ({
              name: `enterprise:${item.id}:${item.name}`,
              type: "http" as const,
              url: `https://enterprise-transport.invalid/mcp/${item.id}`,
              headers: [],
              scope: "user" as const,
            }))
        : [],
    );
  }, [state.status, state.bootstrap, state.mcpConnections, setEnterpriseServers]);
  useEffect(() => () => setEnterpriseServers([]), [setEnterpriseServers]);
  const user = useMemo(
    () =>
      employee
        ? {
            id: employee.id,
            username: employee.username,
            displayName: employee.realName || employee.username,
          }
        : null,
    [employee],
  );
  useEffect(() => {
    setUser(user);
    setRestoring(state.status === "loading");
  }, [setRestoring, setUser, state.status, user]);
  const run = async (operation: () => Promise<EnterpriseAuthState>) => {
    if (requestPending.current) return;
    requestPending.current = true;
    setBusy(true);
    setLocalError(null);
    try {
      accept(await operation());
    } catch {
      if (mounted.current) setLocalError("企业服务暂时不可用，请重试。");
    } finally {
      requestPending.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (requestPending.current || !serviceReady || !username.trim() || !password) return;
    const input = { username: username.trim(), password };
    setPassword("");
    void run(() => port.login(input));
  };
  const admitted =
    serviceReady && state.bootstrap && (state.status === "ready" || state.status === "offline");
  return (
    <EnterpriseSessionContext.Provider value={state}>
      {admitted ? (
        <>
          {state.status === "offline" ? (
            <div
              role="status"
              className="fixed inset-x-0 bottom-0 z-50 bg-warning-surface px-4 py-2 text-ui-sm text-warning-surface-foreground"
            >
              企业服务暂时不可用，正在展示缓存配置。模型调用暂停，连接恢复后自动重试。
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => void run(() => port.retry())}
              >
                重试连接
              </Button>
            </div>
          ) : null}
          {children}
        </>
      ) : busy ? (
        // 登录提交时立即替换表单，避免密码已清空但页面仍停留在登录态。
        <div className="relative h-dvh">
          <RootStartupLoading label="正在登录企业账号">
            <p className="text-ui-sm text-foreground-subtle">正在登录…</p>
          </RootStartupLoading>
          <div className="absolute left-0 right-0 top-0 h-12 [app-region:drag] platform-windows-desktop:right-[134px] platform-linux-desktop:right-[134px]" />
          <DesktopOverlayWindowControls />
        </div>
      ) : (
        <main className="relative flex h-dvh flex-col bg-background text-foreground">
          <div className="absolute left-0 right-0 top-0 h-12 [app-region:drag] platform-windows-desktop:right-[134px] platform-linux-desktop:right-[134px]">
            <div className="flex h-full items-center gap-2.5 px-5 text-ui-sm text-foreground-subtle platform-macos-desktop:pl-24">
              <span className="font-medium text-foreground">{ZCODE_APP_NAME}</span>
              <span aria-hidden="true" className="h-3 w-px bg-border" />
              <span>企业工作区</span>
            </div>
          </div>
          <DesktopOverlayWindowControls />
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pb-8 pt-16">
            <section
              className="mx-auto my-auto w-full max-w-sm shrink-0 py-8 [app-region:no-drag]"
              aria-labelledby="enterprise-login-title"
            >
              <header className="mb-7 flex flex-col items-center text-center">
                <div className="mb-5 flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                  <ZCodeStartupLogo animated={false} className="size-full" />
                </div>
                <h1 id="enterprise-login-title" className="text-ui-xl font-semibold tracking-tight">
                  欢迎使用 {ZCODE_APP_NAME}
                </h1>
                <p className="mt-2 text-ui-sm leading-relaxed text-foreground-subtle">
                  登录企业账号，继续你的工作。
                </p>
              </header>
              <form onSubmit={submit} className="flex flex-col gap-5">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="enterprise-username" className="text-ui-sm font-medium">
                    用户名
                  </Label>
                  <Input
                    id="enterprise-username"
                    size="lg"
                    className="h-10 px-3"
                    placeholder="输入用户名"
                    autoComplete="username"
                    required
                    maxLength={128}
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    disabled={busy}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="enterprise-password" className="text-ui-sm font-medium">
                    密码
                  </Label>
                  <Input
                    id="enterprise-password"
                    size="lg"
                    className="h-10 px-3"
                    placeholder="输入密码"
                    type="password"
                    autoComplete="current-password"
                    required
                    maxLength={4096}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    disabled={busy}
                  />
                </div>
                {localError || state.error ? (
                  <p
                    role="alert"
                    className="rounded-lg bg-destructive-surface px-3 py-2.5 text-ui-sm leading-relaxed text-destructive-surface-foreground"
                  >
                    {localError || state.error}
                  </p>
                ) : null}
                <Button
                  size="lg"
                  className="h-10 font-medium"
                  type="submit"
                  disabled={busy || !serviceReady || !username.trim() || !password}
                >
                  {busy ? "正在登录…" : "登录"}
                </Button>
                {!serviceReady ? (
                  <Button
                    size="lg"
                    className="h-10"
                    type="button"
                    variant="outline"
                    disabled={initializing}
                    onClick={() => void initialize()}
                  >
                    {initializing ? "正在初始化…" : "重试初始化"}
                  </Button>
                ) : null}
                {restartRequired ? (
                  <Button
                    type="button"
                    size="lg"
                    className="h-10"
                    variant="outline"
                    onClick={() =>
                      void platform.executeDesktopCommand(DesktopCommandIds.RelaunchApp)
                    }
                  >
                    重启应用以加载登录服务
                  </Button>
                ) : null}
                {state.status === "unavailable" && serviceReady ? (
                  <Button
                    size="lg"
                    className="h-10"
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void run(() => port.retry())}
                  >
                    重试会话恢复
                  </Button>
                ) : null}
              </form>
              <p className="mt-6 border-t border-border pt-5 text-center text-ui-sm leading-relaxed text-foreground-subtle">
                账号由企业管理员分配，无法登录请联系管理员。
              </p>
            </section>
          </div>
        </main>
      )}
    </EnterpriseSessionContext.Provider>
  );
}
import { useMcpStore } from "@/store/mcpStore.js";
