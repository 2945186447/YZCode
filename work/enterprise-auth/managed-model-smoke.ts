import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ProviderConfigRuntime } from "../../packages/services/src/model-provider/providerConfigRuntime.js";
import { ProviderRuntime } from "../../packages/services/src/model-provider/providerRuntime.js";
import { NodeProviderConfigRuntime } from "../../packages/provider-node/src/provider-config-runtime.js";
import { projectEnterpriseModelView, assertEnterpriseModelAccess } from "../../packages/ui/src/enterprise-auth/modelAccess.js";
const dir = await mkdtemp(join(tmpdir(), "yzcode-managed-models-"));
const file = join(dir, "historical.json");
const historical = '{"synthetic-old-key":"do-not-load","malformedConfig":true}';
await writeFile(file, historical);
let imported = 0;
let accountReads = 0;
const configRuntime = new ProviderConfigRuntime({
  enterpriseManagedModels: true,
  zcodeBuiltinFilePath: join(dir, "missing-builtins.json"),
  personalFilePath: file,
  readLegacyProviders: async () => { imported++; throw new Error("Must not import legacy configuration"); },
});
const runtime = new ProviderRuntime({configRuntime,accountSource:{read:async()=>{accountReads++;throw new Error("Must not restore official account models")},onDidChange:()=>()=>{}}});
try {
 await runtime.start();
 const settings = await runtime.providerSettings.getView();
 assert.equal(settings.providers.length, 0);
 assert.equal((await runtime.modelSelection.getView()).providers.length,0);
 await assert.rejects(runtime.providerSettings.createPersonalProvider({providerName:"blocked"}));
 await assert.rejects(runtime.providerSettings.savePersonalProviderOverlay("old-local",{}));
 await assert.rejects(configRuntime.personalRepository.update(current=>current),/企业模式/);
 assert.equal(runtime.registryService.validateSelection({providerId:"old-local",modelId:"same-model"}).ok,false);
 assert.equal(accountReads,0); assert.equal(imported,0);
 assert.equal(await readFile(file,"utf8"),historical);
 assert.deepEqual(await readdir(dir),["historical.json"]);
 const paths=await configRuntime.resolveAgentRuntimePaths();
 assert.notEqual(paths.personalFilePath,file);
 const agentConfig=new NodeProviderConfigRuntime({...paths,watch:false,personalPollingIntervalMs:false});
 try{await agentConfig.start();const agentSnapshot=await agentConfig.configService.read();assert.equal(agentSnapshot.personalProviders.keys().length,0);assert.equal(agentSnapshot.zcodeBuiltinProviders.keys().length,0);}finally{agentConfig.dispose()}
 assert.equal(await readFile(file,"utf8"),historical);
 const state={revision:7,status:"ready" as const,bootstrap:{employee:{id:"test",username:"test",realName:"test",status:"active" as const},configRevision:1,modelCapabilities:[{id:"cap",provider:"old-local",model:"same-model",displayName:"企业目录",capabilities:[],updatedAt:"2026-12-25T00:00:00Z"}],mcpAgents:[],featureFlags:{},desktopUpdate:{latestVersion:null}},error:null,syncedAt:null};
 const oldView={revision:3,providers:[{providerId:"old-local",config:{},models:[{modelId:"same-model",config:{}}]}],preferredSelection:{providerId:"old-local",modelId:"same-model"},effectiveSelection:{providerId:"old-local",modelId:"same-model"}};
 const projected=projectEnterpriseModelView(oldView,state);
 assert.deepEqual(projected.providers,[]);assert.equal(projected.preferredSelection,undefined);assert.equal(projected.effectiveSelection,null);
 assert.throws(()=>assertEnterpriseModelAccess(state,oldView.effectiveSelection),/企业模型调用尚未接入/);
 assert.throws(()=>assertEnterpriseModelAccess({...state,status:"offline"},oldView.effectiveSelection),/授权暂不可验证/);
 process.stdout.write("PASS: enterprise runtime ignores historical files/import/account source, registry empty, provider and repository writes denied, matching legacy IDs cannot be selected or executed; synthetic files unchanged.\n");
} finally {runtime.dispose()}
