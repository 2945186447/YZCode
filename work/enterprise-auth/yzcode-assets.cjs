const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process');
const root=path.resolve(__dirname,'../..');
function edit(f,fn){const p=path.join(root,f);const s=fs.readFileSync(p,'utf8');fs.writeFileSync(p,fn(s));}
edit('packages/desktop/test/devElectronAppBundle.test.ts',s=>s.replaceAll('dev.zcode.app.development','dev.yzcode.app'));
edit('packages/desktop/src/main/desktopHostProcess.ts',s=>s.replaceAll('dev.zcode.app','dev.yzcode.app'));
edit('packages/services/src/storage/adapters/rootsResolver.ts',s=>s.replaceAll('.zcode（','.yzcode（'));
edit('packages/ui/src/styles.css',s=>s.replace(/\bZCode\b/g,'YZCode'));
const chrome=cp.execFileSync('rg',['--files','packages/desktop/resources/chrome-extension'],{cwd:root,encoding:'utf8'}).trim().split(/\r?\n/);
for(const f of chrome)if(/\.(json|js|html|css)$/.test(f))edit(f,s=>s.replace(/\bZCode\b/g,'YZCode'));
edit('packages/desktop/build/installer.nsh',s=>{
 s=s.replace(/\bZCode\b/g,'YZCode');
 const anchor='    IfFileExists "$R9\\.zcode\\*.*"';
 const at=s.indexOf(anchor);if(at<0)throw Error('installer data guard missing');
 const eol=s.includes('\r\n')?'\r\n':'\n';
 const extra=['    ; 同时保护新产品数据与旧产品遗留数据，防止安装覆盖；不加载任何数据内容。',
 '    IfFileExists "$R9\\.yzcode\\*.*" 0 +2', '      StrCpy $R2 "$R9\\.yzcode"',
 '    StrCmp $R2 "" 0 zcodeFindNestedDataDirDone',
 '    IfFileExists "$R9\\.yzcode" 0 +2', '      StrCpy $R2 "$R9\\.yzcode"',
 '    StrCmp $R2 "" 0 zcodeFindNestedDataDirDone',''].join(eol);
 s=s.slice(0,at)+extra+s.slice(at);
 return s.replace('存在 .zcode 数据目录','存在 YZCode 数据目录').replace('包含 YZCode 数据目录','包含应用数据目录');
});
edit('scripts/doctor-macos-release-app.sh',s=>s.replaceAll('ZCode.app','YZCode.app').replaceAll('$HOME/.zcode','$HOME/.yzcode').replaceAll('ZCODE_PREVIEW_IDENTITY=1 让生产后端的构建仍是 ZCode Preview。','后端环境不改变 YZCode 的产品身份。'));
