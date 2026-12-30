import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const exec = promisify(execFile);
const check = resolve("scripts/check-document-libreoffice.mjs");
describe("document LibreOffice distribution gate", () => {
  it("stages every required Office seed asset from each document plugin", async () => {
    const preparation = await readFile(
      "packages/desktop/scripts/prepare-agent-node-bundle.mjs",
      "utf8",
    );
    const declaration = preparation.match(/const officeInvocationPaths = (\[[\s\S]*?\]);/);
    expect(declaration, "Desktop must declare the Office launcher seed assets").not.toBeNull();
    const paths: string[] = JSON.parse(declaration![1]!.replace(/,\s*\]$/, "]"));
    const root = await mkdtemp(join(tmpdir(), "document-seed-assets-"));
    try {
      for (const name of ["documents", "pdf", "presentations", "spreadsheets"]) {
        const source = resolve(`apps/zcode-cli/packages/${name}-plugin/scripts`);
        const staged = join(root, `${name}-plugin`, "scripts");
        await cp(source, staged, { recursive: true });
        for (const path of paths) {
          const relative = path.slice("scripts/".length);
          expect(await readFile(join(staged, relative))).toEqual(
            await readFile(join(source, relative)),
          );
        }
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("accepts identical launchers and rejects a changed profile", async () => {
    const root = await mkdtemp(join(tmpdir(), "document-launcher-gate-"));
    try {
      for (const name of ["documents", "pdf", "presentations", "spreadsheets"]) {
        await cp(
          `apps/zcode-cli/packages/${name}-plugin/scripts`,
          join(root, `${name}-plugin`, "scripts"),
          { recursive: true },
        );
      }
      await expect(exec(process.execPath, [check, root])).resolves.toMatchObject({ stderr: "" });
      await writeFile(
        join(root, "pdf-plugin/scripts/libreoffice-profile/user/registrymodifications.xcu"),
        "changed",
      );
      await expect(exec(process.execPath, [check, root])).rejects.toMatchObject({ code: 1 });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
