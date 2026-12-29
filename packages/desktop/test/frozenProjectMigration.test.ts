import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  MigrationChecksumError,
  SqliteSchemaMigrationChecksumError,
} from "@zcode/shared/sqlite-migrations";
import { classifyDatabaseStartupError, databaseStartupErrorDetails } from "@zcode/shared";
import { DEFAULT_WORKSPACE_CANDIDATES_SQL } from "../../services/src/project-storage/default-workspace/migration.js";

const OLD_CHECKSUM = "688bfe3cb7548ffb5ccbade2f5d71c05b14452a2aa32e5ace2e60f313680eaa4";
const sql = `${DEFAULT_WORKSPACE_CANDIDATES_SQL}\n-- v1 clear project ownership and soft-delete the unedited system container; preserve task facts`;

describe("冻结项目迁移与 YZCode 追加升级", () => {
  it("0006 校验值与已发布账本完全一致", () => {
    expect(createHash("sha256").update(sql.trim()).digest("hex")).toBe(OLD_CHECKSUM);
  });
  it("校验不匹配保留稳定错误类别与迁移 ID", () => {
    for (const error of [
      new MigrationChecksumError("0006_default_workspace_tasks"),
      new SqliteSchemaMigrationChecksumError("0006_default_workspace_tasks"),
    ]) {
      expect(classifyDatabaseStartupError(error)).toBe("checksum_mismatch");
      expect(databaseStartupErrorDetails(error)).toEqual({
        migrationId: "0006_default_workspace_tasks",
      });
    }
  });
});
