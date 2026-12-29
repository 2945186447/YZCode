// Windows 检查适配：run-cli-lint 需要 Node 脚本入口；宿主提供的 npm_execpath 是 PE 可执行文件。
const {spawnSync}=require('node:child_process');
const result=spawnSync('C:/Program Files/Volta/pnpm.exe',process.argv.slice(2),{stdio:'inherit',windowsHide:true});
if(result.error)throw result.error;
process.exitCode=result.status??1;
