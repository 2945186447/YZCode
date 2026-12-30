import { createRequire } from "node:module";
const require = createRequire(process.cwd() + "/packages/desktop/package.json");
const { chromium } = require("playwright-core");
const b = await chromium.connectOverCDP("http://127.0.0.1:9229");
try {
  const p = b
    .contexts()
    .flatMap((c) => c.pages())
    .find((p) => p.url().startsWith("http://localhost:5174"));
  console.log(
    JSON.stringify(
      await p.evaluate(async () => {
        const urls = performance
          .getEntriesByType("resource")
          .map((v) => v.name)
          .filter((v) => v.includes("/store/mcpStore.ts"));
        const url = urls.at(-1);
        if (!url) return { storeResourceFound: false };
        const mod = await import(url);
        const s = mod.useMcpStore.getState();
        return {
          storeResourceFound: true,
          moduleSuffix: new URL(url).search,
          enterpriseCount: s.enterpriseServers?.length,
          statuses: Object.entries(s.statusSnapshots)
            .filter(([k]) => k.startsWith("enterprise:"))
            .map(([, v]) => ({
              status: v.status,
              failureKind: v.failureKind,
              error: typeof v.error === "string" ? v.error.slice(0, 240) : null,
            })),
          currentWorkspace: !!s.currentProjectPath,
        };
      }),
    ),
  );
} finally {
  await b.close();
}
