import assert from "node:assert/strict";
import { copyFile,mkdtemp } from "node:fs/promises";
import { join,resolve } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
const root=await mkdtemp(join(tmpdir(),"yzcode-migration-verification-"));
process.env.HOME=root;process.env.USERPROFILE=root;process.env.ZCODE_DATA_BASE_DIR=root;
const {prepareTasksIndexStorage}=await import("../../packages/services/src/project-storage/startup.js");
const {projectStorage}=await import("../../packages/services/src/project-storage/index.js");
const migrationId="0012_yzcode_default_workspace_tasks";
const source=resolve("work/startup-failure/tasks-index.sqlite");
const snapshot=(path:string)=>{const d=new DatabaseSync(path,{readOnly:true});try{return {tasks:d.prepare("SELECT * FROM tasks ORDER BY workspace_key,task_id").all(),ledger:d.prepare("SELECT * FROM schema_migration ORDER BY id").all()};}finally{d.close()}};
const copy=join(root,"copy.sqlite");await copyFile(source,copy);
const before=snapshot(copy);
let ready=false;
await prepareTasksIndexStorage(copy,phase=>{if(phase==="ready")ready=true;});assert.ok(ready);
const after=snapshot(copy);assert.deepEqual(after.tasks,before.tasks);
assert.deepEqual(after.ledger.filter(r=>r.id!==migrationId),before.ledger);
assert.equal(after.ledger.filter(r=>r.id===migrationId).length,1);
await prepareTasksIndexStorage(copy,()=>{});assert.deepEqual(snapshot(copy),after);
assert.deepEqual(snapshot(source),before);

const fresh=join(root,"fresh.sqlite");await prepareTasksIndexStorage(fresh,()=>{});
const d=new DatabaseSync(fresh);const context={hostId:"local",backupDirectories:[join(root,"backup")],now:()=>300};
try{
 d.prepare("DELETE FROM schema_migration WHERE id=?").run(migrationId);
 d.prepare("UPDATE schema_migration SET applied_at=100 WHERE id='0005_projects'").run();
 for(const [id,changed,created,multi] of [["automatic",false,1,false],["edited",true,1,false],["manual",false,200,false],["multiple",false,1,true]] as const){
  d.prepare("INSERT INTO projects(project_id,host_id,name,name_overridden,position,created_at,updated_at) VALUES(?,?,?,?,?,?,?)").run(id,"local",id,changed?1:0,1,created,created);
  d.prepare("INSERT INTO project_roots(project_id,root_path,position,is_primary) VALUES(?,?,?,?)").run(id,`/synthetic/${id}/.yzcode/workspace/default`,0,1);
  if(multi)d.prepare("INSERT INTO project_roots(project_id,root_path,position,is_primary) VALUES(?,?,?,?)").run(id,"/synthetic/other",1,0);
  d.prepare("INSERT INTO tasks(workspace_key,workspace_path,task_id,title,created_at,updated_at,host_id,root_path,project_id,handoff_pending,pinned,archived,unread_at,execution_directories) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run("workspace","/synthetic",id,"synthetic",1,2,"local","/synthetic",id,8,1,1,42,'["/synthetic/additional"]');
 }
 const tasks=d.prepare("SELECT * FROM tasks ORDER BY task_id").all();
 const oldLedger=d.prepare("SELECT * FROM schema_migration ORDER BY id").all();
 const result=await projectStorage.migrate(d,context);assert.deepEqual(result.applied,[migrationId]);
 assert.deepEqual(d.prepare("SELECT * FROM schema_migration WHERE id<>? ORDER BY id").all(migrationId),oldLedger);
 const migrated=d.prepare("SELECT * FROM tasks ORDER BY task_id").all();
 assert.deepEqual(migrated.map(r=>({...r})),tasks.map(r=>({...r,...(r.task_id==="automatic"?{project_id:null}:{})})));
 assert.equal(d.prepare("SELECT deleted FROM projects WHERE project_id='automatic'").get()?.deleted,1);
 for(const id of ["edited","manual","multiple"])assert.equal(d.prepare("SELECT deleted FROM projects WHERE project_id=?").get(id)?.deleted,0);
 assert.deepEqual((await projectStorage.migrate(d,context)).applied,[]);
 const checksumBefore=d.prepare("SELECT checksum FROM schema_migration WHERE id='0006_default_workspace_tasks'").get();
 assert.equal(checksumBefore?.checksum,"688bfe3cb7548ffb5ccbade2f5d71c05b14452a2aa32e5ace2e60f313680eaa4");
}finally{d.close()}
process.stdout.write("PASS: archived database copy reaches ready, original tasks/ledger preserved, new migration applied once; fresh database ready; synthetic upgrade preserves edited/manual/multi-root projects and all task facts; repeat startup idempotent.\n");
