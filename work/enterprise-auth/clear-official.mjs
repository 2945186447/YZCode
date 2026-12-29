import { createCredentialService } from '../../packages/services/src/credential/credentialService.ts';
import { OFFICIAL_OAUTH_CREDENTIAL_KEYS } from '../../packages/shared/src/enterprise-auth/contract.ts';
const service = createCredentialService();
await service.updateMany(Object.fromEntries(OFFICIAL_OAUTH_CREDENTIAL_KEYS.map(key => [key, null])));
process.stdout.write(`Official OAuth allowlist cleaned (${OFFICIAL_OAUTH_CREDENTIAL_KEYS.length} keys). Provider API Key namespace untouched.\n`);
