import {app,BrowserWindow,ipcMain} from 'electron';
import {createServer} from 'node:http';
import {registerEnterpriseAuth} from '../../packages/desktop/src/enterprise-auth/index.ts';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdirSync} from 'node:fs';
const dir=fileURLToPath(new URL('./runtime',import.meta.url));
mkdirSync(dir,{recursive:true});app.setPath('userData',dir);
app.whenReady().then(async()=>{
const employee={id:'verification-user',username:'employee',realName:'验收员工',status:'active',departmentName:'测试部门',departmentId:null,positionName:'测试岗位',positionId:null};
let mode='online';let revision=1;
const fixture=createServer(async(req,res)=>{
res.setHeader('content-type','application/json');
const send=data=>res.end(JSON.stringify({code:0,msg:'ok',data}));
if(mode==='offline'){res.writeHead(500);return res.end(JSON.stringify({code:500,data:null}));}
if(mode==='expired'&&req.url!='/api/desktop/auth/login'){res.writeHead(401);return res.end('expired');}
if(req.url==='/api/desktop/auth/login'){
 let text='';for await(const chunk of req)text+=chunk;const input=JSON.parse(text);
 if(input.username!=='employee'||input.password!=='fixture-password'){res.writeHead(401);return res.end(JSON.stringify({code:401,data:null}));}
 mode='online';return send({tokenType:'Bearer',accessToken:'synthetic-electron-verification-token',employee});
}
if(req.url==='/api/desktop/auth/me')return send({employee});
if(req.url==='/api/desktop/config/version')return send({configRevision:revision});
if(req.url==='/api/desktop/bootstrap')return send({employee,configRevision:revision,mcpAgents:[],modelCapabilities:[],featureFlags:{},desktopUpdate:{latestVersion:null}});
if(req.url==='/api/desktop/auth/logout')return send(null);
res.writeHead(404).end();});
await new Promise(resolve=>fixture.listen(18787,'127.0.0.1',resolve));
registerEnterpriseAuth();
ipcMain.handle('fixture:mode',(_e,value)=>{mode=value==='revision'?'online':value;if(value==='revision')revision++;return true});
const win=new BrowserWindow({title:'YZCode Enterprise Auth Verification',width:960,height:760,webPreferences:{preload:join(fileURLToPath(new URL('.',import.meta.url)),'preload.cjs'),contextIsolation:true,nodeIntegration:false}});
win.webContents.on('console-message',(_event,level,message)=>{if(level>=2)process.stdout.write('renderer: '+message+'\n')});
win.webContents.on('render-process-gone',()=>process.stdout.write('renderer crashed\n'));
await win.loadURL('http://127.0.0.1:5176');
app.on('window-all-closed',()=>{fixture.close();app.quit()});
process.stdout.write('Enterprise Electron verification ready\n');

}).catch(error=>{process.stderr.write(error.stack+"\n");app.exit(1)});
