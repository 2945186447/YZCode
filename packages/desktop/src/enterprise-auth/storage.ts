import { AsyncEntry } from "@napi-rs/keyring";
import { createHash } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { atomicWritePrivateTextFile } from "@zcode/shared/node";
import { enterpriseBootstrapSchema } from "@zcode/shared/enterprise-auth";
import type { EnterpriseSessionStorage } from "./session.js";

const sessionSchema = z
  .object({ token: z.string().min(1), employeeId: z.string().min(1) })
  .strict();
const cacheSchema = z.object({
  origin: z.string(),
  syncedAt: z.string().datetime(),
  bootstrap: enterpriseBootstrapSchema,
});
export function createEnterpriseStorage(
  baseUrl: string,
  directory: string,
): EnterpriseSessionStorage {
  const scope = createHash("sha256").update(`${baseUrl}\n${directory}`).digest("hex");
  let entry: AsyncEntry | undefined;
  const keyring = () =>
    (entry ??= new AsyncEntry("YZCode Enterprise Desktop", scope, {
      linux: { store: "secret-service" },
    }));
  const cachePath = join(directory, `enterprise-bootstrap-${scope.slice(0, 16)}.json`);
  const modelEntry = (employeeId: string) =>
    new AsyncEntry("YZCode Enterprise Models", `${scope}:${employeeId}`, {
      linux: { store: "secret-service" },
    });
  return {
    async saveModelCredential(employeeId, credential) {
      await modelEntry(employeeId).setPassword(JSON.stringify(credential));
    },
    async clearModelCredential(employeeId) {
      await modelEntry(employeeId).deletePassword();
    },
    async readSession() {
      const value = await keyring().getPassword();
      return value === null ? null : sessionSchema.parse(JSON.parse(value));
    },
    async saveSession(value) {
      await keyring().setPassword(JSON.stringify(sessionSchema.parse(value)));
    },
    async clearSession() {
      await keyring().deletePassword();
    },
    async readCache(employeeId) {
      const text = await readFile(cachePath, "utf8").catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return null;
        throw error;
      });
      if (text === null) return null;
      try {
        const value = cacheSchema.parse(JSON.parse(text));
        if (value.origin !== baseUrl || value.bootstrap.employee.id !== employeeId) return null;
        return value;
      } catch {
        return null;
      }
    },
    async saveCache(bootstrap, syncedAt) {
      await atomicWritePrivateTextFile(
        cachePath,
        JSON.stringify(
          cacheSchema.parse({
            origin: baseUrl,
            bootstrap,
            syncedAt,
          }),
        ),
      );
    },
    async clearCache() {
      await rm(cachePath, { force: true });
    },
  };
}
