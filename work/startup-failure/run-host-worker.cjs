const {spawnSync}=require('node:child_process');
const fs=require('node:fs');const path=require('node:path');
const result=spawnSync(path.resolve('node_modules/electron/dist/electron.exe'),[path.resolve('work/startup-failure/host-worker-smoke.mjs')],{env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},encoding:'utf8',windowsHide:true,timeout:60000});
fs.writeFileSync('work/startup-failure/host-worker.log',(result.stdout||'')+(result.stderr||'')+(result.error?String(result.error):''));
process.stdout.write(JSON.stringify({status:result.status,signal:result.signal,error:result.error?.code})+'\n');
process.exitCode=result.status??1;
