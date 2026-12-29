import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const require=createRequire(new URL('../../packages/desktop/package.json',import.meta.url));
const {_electron}=require('playwright-core');
const home=await mkdtemp(join(tmpdir(),'yzcode-desktop-new-root-'));
const appData=join(home,'AppData','Roaming');
await mkdir(join(home,'.zcode','v2'),{recursive:true});
await mkdir(appData,{recursive:true});
const marker=join(home,'.zcode','v2','setting.json');
await writeFile(marker,'{"synthetic":"legacy","dataBaseDir":"must-not-use"}');
const env={...process.env,HOME:home,USERPROFILE:home,APPDATA:appData,LOCALAPPDATA:join(home,'AppData','Local'),ZCODE_DISABLE_FIXED_REMOTE_DEBUGGING_PORT:'1',ZCODE_E2E:'1'};
for(const key of ['ELECTRON_RUN_AS_NODE','ELECTRON_RENDERER_URL','ZCODE_DATA_BASE_DIR','ZCODE_CREDENTIALS_FILE','ZCODE_DESKTOP_APPLICATION_NAME','ZCODE_DESKTOP_HOME_DIR','ZCODE_DESKTOP_USER_DATA_DIR','ZCODE_DESKTOP_SESSION_DATA_DIR','ZCODE_DESKTOP_USE_ELECTRON_DEFAULT_USER_DATA'])delete env[key];
// Electron Windows home 不跟随 HOME，沿用项目已有的显式测试隔离入口。
env.ZCODE_DESKTOP_HOME_DIR=home;
env.ELECTRON_RENDERER_URL='http://localhost:5174';
let app;
try{
 app=await _electron.launch({executablePath:require('electron'),args:[resolve('packages/desktop')],env,timeout:60000});
 const paths=await app.evaluate(({app})=>({name:app.getName(),userData:app.getPath('userData'),home:app.getPath('home')}));
 assert.equal(paths.name,'YZCode');
 assert.equal(paths.userData,join(appData,'YZCode'));
 assert.equal(paths.home,home);
 const page=await app.firstWindow({timeout:60000});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.getByRole('heading',{name:'欢迎使用 YZCode'}).waitFor({timeout:60000});
 await page.getByLabel('用户名',{exact:true}).fill('synthetic-no-submit');
 assert.equal(await page.getByLabel('用户名',{exact:true}).inputValue(),'synthetic-no-submit');
 const state=await page.evaluate(()=>window.zcode.enterpriseAuth.getState());
 assert.equal(state.status,'signed-out');
 assert.deepEqual(errors,[]);
 assert.equal(await readFile(marker,'utf8'),'{"synthetic":"legacy","dataBaseDir":"must-not-use"}');
 process.stdout.write('PASS: real Electron startup uses YZCode and fresh userData, reaches usable enterprise login, stays signed out, old data unchanged, no renderer page errors.\n');
}finally{if(app)await app.close();}
