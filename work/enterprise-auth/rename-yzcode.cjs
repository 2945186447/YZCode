const fs=require('node:fs');
const path=require('node:path');
const cp=require('node:child_process');
const root=process.cwd();
const paths=cp.execFileSync('rg',['--files','packages','apps/zcode-cli/packages','scripts','-g','*.ts','-g','*.tsx','-g','*.mjs','-g','*.js','-g','*.html','-g','*.json','-g','!**/resources/**','-g','!**/out/**','-g','!**/dist*/**','-g','!**/node_modules/**','-g','!**/fixtures/upstream/**','-g','!**/fixtures/fs/**','-g','!**/fixtures/upstream/**','-g','!**/vendor/**'],{encoding:'utf8'}).trim().split(/\r?\n/);
const apply=process.argv.includes('--apply');
const changed=[];
for(const file of paths){
 if(file.includes('zcode-cua/')||file.includes('zcode-cua\\'))continue;
 let original=fs.readFileSync(file,'utf8');let text=original;
 // 只改目录段与用户可见的独立产品词，不改 window.zcode、@zcode 包名或协议标识。
 text=text.replace(/(?<![\w$])\.zcode(?=[/\\'"`\s]|$)/g,'.yzcode');
 text=text.replace(/ZCodeProject/g,'YZCodeProject');
 text=text.replace(/\bZCode\b/g,'YZCode').replace(/\bYZCode (Dev|Preview)\b/g,'YZCode');
 if(text!==original){changed.push(file);if(apply)fs.writeFileSync(path.join(root,file),text);}
}
process.stdout.write(JSON.stringify({apply,changedFiles:changed.length,sources:changed.filter(p=>!/[\\/](tests?|fixtures)[\\/]/.test(p)).length,examples:changed.slice(0,25)},null,2)+'\n');
