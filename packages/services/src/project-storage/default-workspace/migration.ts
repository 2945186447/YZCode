import type { DatabaseSync } from "node:sqlite";
import type { ProjectMigrationContext } from "#src/project-storage/contract.js";

// 原因：旧 settings 的 purpose 缺失/误标会把系统任务目录迁成项目。
// 限定首次迁移创建且未编辑的单 root 自动项目，不能按名称隐藏用户项目或任务。
export const DEFAULT_WORKSPACE_CANDIDATES_SQL = `
SELECT p.project_id FROM projects p JOIN project_roots r USING(project_id)
WHERE p.host_id=? AND p.deleted=0 AND p.name_overridden=0
  AND p.updated_at=p.created_at
  AND p.created_at<=(SELECT applied_at FROM schema_migration WHERE id='0005_projects')
  AND (SELECT count(*) FROM project_roots other WHERE other.project_id=p.project_id)=1
  AND replace(r.root_path, char(92), '/') GLOB '*/.zcode/workspace/default'
`;

// 0006 已发布 SQL 不可随产品目录更名；新目录只通过独立迁移升级，不改旧账本。
export const YZCODE_DEFAULT_WORKSPACE_CANDIDATES_SQL = DEFAULT_WORKSPACE_CANDIDATES_SQL.replace(
  "*/.zcode/workspace/default",
  "*/.yzcode/workspace/default",
);

export function migrateDefaultWorkspaceTasks(db: DatabaseSync, context: ProjectMigrationContext) {
  clearDefaultWorkspaceOwnership(db, context, DEFAULT_WORKSPACE_CANDIDATES_SQL);
}

export function migrateYzcodeDefaultWorkspaceTasks(
  db: DatabaseSync,
  context: ProjectMigrationContext,
) {
  clearDefaultWorkspaceOwnership(db, context, YZCODE_DEFAULT_WORKSPACE_CANDIDATES_SQL);
}

function clearDefaultWorkspaceOwnership(
  db: DatabaseSync,
  context: ProjectMigrationContext,
  candidatesSql: string,
) {
  const ids = db.prepare(candidatesSql).all(context.hostId ?? "local");
  const now = (context.now ?? Date.now)();
  for (const { project_id } of ids) {
    // 只交接组织归属；保留归档、置顶、未读、CLI 镜像及已固化的执行目录。
    db.prepare("UPDATE tasks SET project_id=NULL WHERE project_id=? AND host_id=?").run(
      String(project_id),
      context.hostId ?? "local",
    );
    db.prepare("UPDATE projects SET deleted=1,deleted_at=?,updated_at=? WHERE project_id=?").run(
      now,
      now,
      String(project_id),
    );
  }
}
