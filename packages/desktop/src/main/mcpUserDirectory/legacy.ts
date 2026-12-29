import type { MigrateLegacyCommonMcpRequest, MigrateLegacyCommonMcpResult } from "@zcode/shared";

export async function migrateLegacyCommonMcp(
  _request?: MigrateLegacyCommonMcpRequest,
): Promise<MigrateLegacyCommonMcpResult> {
  // YZCode 使用全新目录；兼容旧 IPC，但不扫描或读取历史产品数据。
  return { servers: {}, totalCount: 0, importedCount: 0, skippedCount: 0 };
}
