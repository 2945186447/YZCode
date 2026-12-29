const fs=require('node:fs'), cp=require('node:child_process');
const files=cp.execFileSync('rg',['--files','packages','apps/zcode-cli/packages','scripts','-g','!**/node_modules/**','-g','!**/dist*/**','-g','!**/out/**','-g','!**/fixtures/**','-g','!**/test/**','-g','!**/tests/**','-g','!**/vendor/**'],{encoding:'utf8',maxBuffer:20e6}).trim().split(/\r?\n/);
for(const f of files){
 if(!/\.(ts|tsx|js|mjs|json|html|css|sh|ps1|nsh|svg)$/.test(f)||f.includes('zcode-cua'))continue;
 const lines=fs.readFileSync(f,'utf8').split(/\r?\n/);
 lines.forEach((s,i)=>{if(/(?<![\w$])\.zcode(?=[/\\'"`\s]|$)|\bZCode\b|dev\.zcode|zcode-preview/.test(s)) process.stdout.write(`${f}:${i+1}:${s.trim().slice(0,240)}\n`);});
}
