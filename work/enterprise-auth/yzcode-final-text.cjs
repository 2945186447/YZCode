const fs=require('node:fs'),path=require('node:path');const root=path.resolve(__dirname,'../..');
function edit(f,fn){const p=path.join(root,f);fs.writeFileSync(p,fn(fs.readFileSync(p,'utf8')));}
for(const f of ['installer-preserve-files.nsi','installer-nsh-smoke.nsi','installer-standalone-uninstall.nsi']) edit('packages/desktop/test/fixtures/'+f,s=>s.replace(/\bZCode\b/g,'YZCode'));
for(const f of ['README.md','DESIGN.md','packages/services/src/storage/CONTRACT.md','docs/settings-storage-management.md']) edit(f,s=>s.replace(/\bZCode\b/g,'YZCode').replace(/(?<![\w$])\.zcode(?=[/\\'"`\s]|$)/g,'.yzcode').replace('ZCODE_DATA_BASE_DIR="$HOME/.zcode-dev-home" pnpm dev:desktop:test','pnpm dev:desktop:test'));
edit('README.md',s=>s.replace('提供桌面应用、浏览器界面和终端 Agent','提供桌面应用和终端 Agent'));
edit('packages/desktop/src/main/desktopLinuxDeepLinkRegistration.ts',s=>s.replaceAll('zcode.desktop','yzcode.desktop').replace('params.iconName ?? "zcode"','params.iconName ?? "yzcode"'));
edit('packages/desktop/src/main/desktopLinuxAppImageIcon.ts',s=>s.replace('LINUX_APP_ICON_NAME = "zcode"','LINUX_APP_ICON_NAME = "yzcode"').replaceAll('Icon=zcode','Icon=yzcode'));
edit('packages/desktop/test/e2e/helpers/e2e-runtime-paths.ts',s=>s.replace('CLI 根固定使用历史目录 .zcode，不再区分 dev/stable profile','CLI 根统一为 .yzcode，测试仍使用隔离 HOME'));
