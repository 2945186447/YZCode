import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,mkdir,copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const require=createRequire(new URL('../../packages/desktop/package.json',import.meta.url));
const {_electron}=require('playwright-core');
const home=await mkdtemp(join(tmpdir(),'yzcode-post-login-'));
const roaming=join(home,'AppData','Roaming');const config=join(home,'.yzcode','v2');await mkdir(config,{recursive:true});await mkdir(roaming,{recursive:true});
await copyFile(resolve('work/startup-failure/tasks-index.sqlite'),join(config,'tasks-index.sqlite'));
const env={...process.env,HOME:home,USERPROFILE:home,APPDATA:roaming,LOCALAPPDATA:join(home,'AppData','Local'),ZCODE_DATA_BASE_DIR:home,ZCODE_DESKTOP_HOME_DIR:home,ZCODE_SESSION_DB_PATH:join(home,'.yzcode','cli','db','db.sqlite'),ZCODE_STORAGE_DIR:join(home,'.yzcode'),ZCODE_DISABLE_FIXED_REMOTE_DEBUGGING_PORT:'1',ZCODE_E2E_RUN_ID:'synthetic-post-login'};
for(const key of ['ELECTRON_RUN_AS_NODE','ELECTRON_RENDERER_URL','ZCODE_CREDENTIALS_FILE','ZCODE_DESKTOP_USER_DATA_DIR','ZCODE_DESKTOP_SESSION_DATA_DIR','ZCODE_DESKTOP_APPLICATION_NAME'])delete env[key];
let app;try{
 app=await _electron.launch({executablePath:require('electron'),args:[resolve('packages/desktop')],env,timeout:60000});
 const page=await app.firstWindow({timeout:60000});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await app.evaluate(({ipcMain})=>{
  // 仅此隔离测试进程注入合成员工状态，生产认证实现和真实凭据均不参与。
  ipcMain.removeHandler('enterprise-auth:state');
  ipcMain.handle('enterprise-auth:state',()=>({revision:10,status:'ready',bootstrap:{employee:{id:'synthetic',username:'synthetic',realName:'Synthetic',status:'active'},configRevision:1,mcpAgents:[],modelCapabilities:[],featureFlags:{},desktopUpdate:{latestVersion:null}},error:null,syncedAt:new Date().toISOString()}));
 });
 await page.reload();
 const result=await Promise.race([
  page.waitForFunction(()=>document.querySelector('[data-testid="task-composer-input"]')||document.querySelector('[contenteditable="true"]')||document.querySelector('[data-testid="workspace-sidebar"]'),{timeout:60000}).then(()=>({ready:true})),
  new Promise(r=>setTimeout(()=>r({ready:false}),25000)),
 ]);
 const state=await page.evaluate(()=>({bodyLength:document.body.innerText.length,testIds:[...document.querySelectorAll('[data-testid]')].slice(0,22).map(e=>e.getAttribute('data-testid')),startupPhase:document.querySelector('[data-testid="database-startup-status"]')?.getAttribute('data-database-phase'),text:document.body.innerText.length<150?document.body.innerText:undefined}));
 process.stdout.write(JSON.stringify({result,state,pageErrors:errors})+'\n');
 assert.equal(result.ready,true,'post-login business shell did not appear');assert.deepEqual(errors,[]);
}finally{if(app)await app.close()}
