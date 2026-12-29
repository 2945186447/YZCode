import assert from 'node:assert/strict';
import {mkdtemp,mkdir,copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {Worker} from 'node:worker_threads';
import {DatabaseSync} from 'node:sqlite';
import {createInterface} from 'node:readline';
const root=await mkdtemp(join(tmpdir(),'yzcode-host-storage-'));
const config=join(root,'.yzcode','v2');await mkdir(config,{recursive:true});
const dbPath=join(config,'tasks-index.sqlite');
await copyFile(resolve('work/startup-failure/tasks-index.sqlite'),dbPath);
const snapshot=()=>{const db=new DatabaseSync(dbPath,{readOnly:true});try{return {tasks:db.prepare('SELECT * FROM tasks ORDER BY workspace_key,task_id').all(),ledger:db.prepare('SELECT * FROM schema_migration ORDER BY id').all()}}finally{db.close()}};
const before=snapshot();
const env={...process.env,HOME:root,USERPROFILE:root,APPDATA:join(root,'AppData','Roaming'),LOCALAPPDATA:join(root,'AppData','Local'),ZCODE_DATA_BASE_DIR:root,ZCODE_DESKTOP_HOME_DIR:root};
delete env.ZCODE_CREDENTIALS_FILE;
const run=(expectChecksumFailure=false)=>new Promise((done,reject)=>{
 const worker=new Worker(resolve('packages/desktop/out/host/tasksStorageWorker.js'),{workerData:{path:dbPath},env});
 let completed=false;let ready=false;let failure;
 worker.on('message',m=>{if(m.type==='done')completed=true;if(m.type==='progress'&&m.phase==='ready')ready=true;if(m.type==='failed')failure=m;});
 worker.once('error',reject);worker.once('exit',code=>{try{assert.equal(code,0);if(expectChecksumFailure){assert.equal(failure?.errorCode,'checksum_mismatch');assert.equal(failure?.migrationId,'0006_default_workspace_tasks');assert.equal(completed,false)}else{assert.equal(failure,undefined);assert.ok(completed&&ready)}done();}catch(e){reject(e)}});
});
await run();const after=snapshot();assert.deepEqual(after.tasks,before.tasks);
assert.deepEqual(after.ledger.filter(r=>r.id!=='0012_yzcode_default_workspace_tasks'),before.ledger);
await run();assert.deepEqual(snapshot(),after);
// 同时走 Host 后续使用的 CLI 存储协议，覆盖登录页之后的两个数据库准备步骤。
await new Promise((done,reject)=>{
 const worker=new Worker(resolve('apps/zcode-cli/packages/cli/dist/zcode.cjs'),{argv:['app-server','--stdio','--prepare-storage','--cwd',root],env:{...env,ZCODE_STORAGE_DIR:join(root,'.yzcode'),ZCODE_SESSION_DB_PATH:join(root,'.yzcode','cli','db','db.sqlite'),ZCODE_CLI_CONFIG_PATH:join(root,'.yzcode','cli','config.json')},stdin:true,stdout:true,stderr:true});
 const lines=createInterface({input:worker.stdout});let prepared=false;let pathReceived=false;let failure;
 const timer=setTimeout(()=>{failure=new Error('synthetic CLI storage preparation timed out');void worker.terminate()},30000);
 worker.stderr.resume();
 lines.on('line',line=>{try{const frame=JSON.parse(line);if(frame.method==='startup/storagePath'){if(!resolve(frame.params.path).startsWith(root))throw new Error('CLI storage path escaped isolated root: '+frame.params.path);pathReceived=true;worker.stdin.write(JSON.stringify({method:'startup/storagePathReady',reuse:false})+'\n')}else if(frame.method==='startup/storagePrepared'){prepared=true;worker.stdin.end()}else if(frame.params?.phase==='failed')throw new Error('CLI storage preparation failed: '+frame.params.errorCode)}catch(e){failure=e;void worker.terminate()}});
 worker.once('error',reject);worker.once('exit',code=>{clearTimeout(timer);lines.close();try{if(failure)throw failure;assert.equal(code,0);assert.ok(prepared&&pathReceived);done()}catch(e){reject(e)}});
});
const db=new DatabaseSync(dbPath);db.prepare("UPDATE schema_migration SET checksum='synthetic-invalid-checksum' WHERE id='0006_default_workspace_tasks'").run();db.close();
await run(true);
process.stdout.write('PASS: compiled Host worker completes twice on archived database copy, then CLI storage protocol completes; task facts and historical ledger unchanged, new migration recorded once; tampered synthetic copy reports checksum_mismatch with migration ID.\n');
