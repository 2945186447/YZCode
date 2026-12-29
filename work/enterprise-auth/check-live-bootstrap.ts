// 只读取指定应用的系统凭据，Token 仅供本进程请求使用；输出只含状态与校验字段路径。
import {createEnterpriseStorage} from '../../packages/desktop/src/enterprise-auth/storage.js';
import {enterpriseBootstrapSchema,enterpriseEmployeeSchema} from '../../packages/shared/src/enterprise-auth/contract.js';
const origin='http://127.0.0.1:8787';
for(const app of ['ZCode Dev','YZCode','ZCode Preview','ZCode']) {
 const storage=createEnterpriseStorage(origin,`C:\\Users\\24531\\AppData\\Roaming\\${app}`);
 let session;
 try{session=await storage.readSession()}catch{process.stdout.write(JSON.stringify({app,sessionReadable:false})+'\n');continue}
 if(!session){process.stdout.write(JSON.stringify({app,hasSession:false})+'\n');continue}
 for(const path of ['auth/me','bootstrap']){
  try{
   const response=await fetch(`${origin}/api/desktop/${path}`,{headers:{Authorization:`Bearer ${session.token}`},signal:AbortSignal.timeout(8000)});
   const payload=await response.json();
   const checked=path==='bootstrap'?enterpriseBootstrapSchema.safeParse(payload.data):enterpriseEmployeeSchema.safeParse(payload.data?.employee);
   process.stdout.write(JSON.stringify({app,path,httpStatus:response.status,code:typeof payload.code==='number'?payload.code:null,valid:checked.success,issues:checked.success?[]:checked.error.issues.map(issue=>({path:issue.path.join('.'),code:issue.code})),...(path==='bootstrap'?{agentCount:Array.isArray(payload.data?.mcpAgents)?payload.data.mcpAgents.length:null}: {})})+'\n');
  }catch(error){process.stdout.write(JSON.stringify({app,path,failure:error instanceof Error?error.name:'unknown'})+'\n')}
 }
 break;
}
