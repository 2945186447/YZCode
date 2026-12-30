import { createRequire } from "node:module";
const require = createRequire(process.cwd() + "/packages/desktop/package.json");
const { chromium } = require("playwright-core");
const b = await chromium.connectOverCDP("http://127.0.0.1:9229");
try {
  const p = b
    .contexts()
    .flatMap((c) => c.pages())
    .find((p) => p.url().startsWith("http://localhost:5174"));
  const data = await p.evaluate(async (storeUrl) => {
    const auth = await window.zcode.enterpriseAuth.getState();
    const { useMcpStore } = await import(storeUrl);
    const s = useMcpStore.getState();
    return {
      authStatus: auth.status,
      hasNewMain: !!auth.models,
      modelStatus: auth.models?.status,
      enterpriseServers: s.enterpriseServers?.map((v) => ({ name: v.name, type: v.type })),
      statuses: Object.entries(s.statusSnapshots)
        .filter(([key]) => key.startsWith("enterprise:"))
        .map(([, v]) => ({
          status: v.status,
          failureKind: v.failureKind,
          error:
            typeof v.error === "string"
              ? v.error.replace(/Bearer\s+[^\s]+/gi, "Bearer [redacted]").slice(0, 300)
              : null,
          toolCount: v.toolCount,
        })),
      workspaceBound: !!s.currentProjectPath,
    };
  }, `/@fs/${process.cwd().replaceAll("\\", "/")}/packages/ui/src/store/mcpStore.ts`);
  console.log(JSON.stringify(data));
} finally {
  await b.close();
}
