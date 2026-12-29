import {join} from 'node:path';
import {createEnterpriseStorage} from '../../packages/desktop/src/enterprise-auth/storage.ts';
import {enterpriseBootstrapSchema} from '../../packages/shared/src/enterprise-auth/contract.ts';
const origin='http://127.0.0.1:8787';
const storage=createEnterpriseStorage(origin,join(process.env.APPDATA,'YZCode'));
const session=await storage.readSession();
if(!session){console.log(JSON.stringify({storedSession:false}));process.exit(0)}
for(const version of ['4.2.0','4.3.0']){
 const r=await fetch(origin+'/api/desktop/bootstrap',{headers:{Authorization:`Bearer ${session.token}`,'X-YZCode-Desktop-Version':version},redirect:'error',signal:AbortSignal.timeout(10000)});
 const payload=await r.json().catch(()=>null);const parsed=enterpriseBootstrapSchema.safeParse(payload?.data);
 console.log(JSON.stringify({version,status:r.status,code:payload?.code??null,errorCode:payload?.data?.errorCode??null,schemaValid:parsed.success,modelCatalogSchemaVersion:payload?.data?.modelCatalogSchemaVersion??null,issues:parsed.success?[]:parsed.error.issues.map(i=>({path:i.path,code:i.code}))}));
}
