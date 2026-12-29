# Enterprise contracts

Canonical schemas for the current enterprise Desktop and backend APIs. The shared package version tracks package releases; wire requests do not negotiate schema generations. Desktop bootstrap always returns the current resource catalog with separate MCP services and agent profiles.

- Source owner: enterprise-server/packages/enterprise-contracts.
- Build: pnpm --filter @2945186447/enterprise-contracts build
- Both consumers pin the same published package version.
- Desktop re-exports these schemas through its existing shared model-config entry point.
- Model credentials and MCP secrets never belong in the package.
- Future contract changes are source controlled and delivered with the client build.
