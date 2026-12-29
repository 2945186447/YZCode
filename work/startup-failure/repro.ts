import { copyFile, mkdtemp } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
const root=await mkdtemp(join(tmpdir(),"yzcode-startup-repro-"));
process.env.HOME=root;process.env.USERPROFILE=root;process.env.ZCODE_DATA_BASE_DIR=root;
const {prepareTasksIndexStorage}=await import("../../packages/services/src/project-storage/startup.js");
const path=join(root,"tasks-index.sqlite");
await copyFile(resolve("work/startup-failure/tasks-index.sqlite"),path);
try{await prepareTasksIndexStorage(path,(phase,facts)=>process.stdout.write(JSON.stringify({phase,facts})+"\n"));process.stdout.write("PASS\n");}
catch(error){const e=error as Error & {code?:string;errcode?:number;startupMigration?:unknown};process.stdout.write(JSON.stringify({name:e.name,message:e.message,code:e.code,errcode:e.errcode,migration:e.startupMigration,stack:e.stack?.split("\n").slice(0,9)})+"\n");process.exitCode=1;}
