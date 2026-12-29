import {createRequire} from 'node:module';
import {mkdir,readFile,copyFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const root=process.cwd();
const require=createRequire(resolve(root,'packages/desktop/package.json'));
const {chromium}=require('playwright-core');
const out='C:/Users/24531/Documents/Codex/2026-12-25/deep-skill-finder-https-www-deepskill/outputs/YZCode-icons';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'msedge',headless:true});
try{
 const page=await browser.newPage({viewport:{width:720,height:490},deviceScaleFactor:2});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://localhost:5176/brand-icons.html');
 await page.locator('[data-desktop-logo-badge]').first().waitFor();
 const result=await page.locator('[data-desktop-logo-badge], [data-login-icon]').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();const svg=n.querySelector('svg');const s=svg.getBoundingClientRect();return {tile:r.width,svg:s.width,height:s.height,fill:getComputedStyle(svg).color}}));
 if(result.some(r=>Math.abs(r.tile-r.svg)>1||Math.abs(r.svg-r.height)>1))throw new Error(JSON.stringify(result));
 if(errors.length)throw new Error(errors.join('\n'));
 await page.screenshot({path:resolve(out,'YZCode-UI-preview.png'),fullPage:true});
 console.log(JSON.stringify({result,errors}));
 for(const width of [390,1280]){await page.setViewportSize({width,height:700});await page.screenshot({path:resolve(root,`work/enterprise-auth/icon-ui-${width}.png`),fullPage:true})}
 const win=await readFile(resolve(root,'packages/desktop/build/icon_windows.png'));
 const mac=await readFile(resolve(root,'packages/desktop/build/icon.png'));
 await page.setViewportSize({width:640,height:390});
 await page.setContent(`<body style="margin:0;background:#eceef0;font-family:Segoe UI,sans-serif;color:#171717"><main style="display:flex;gap:48px;padding:32px"><div><p>Windows</p><img width="256" src="data:image/png;base64,${win.toString('base64')}"></div><div><p>macOS</p><img width="256" src="data:image/png;base64,${mac.toString('base64')}"></div></main></body>`);
 await page.locator('img').evaluateAll(nodes=>Promise.all(nodes.map(n=>n.decode())));
 await page.screenshot({path:resolve(out,'YZCode-platform-icons.png')});
}finally{await browser.close()}
for(const [src,name] of [['public/logo/mark.svg','YZCode.svg'],['packages/ui/src/assets/yzcode-app.svg','YZCode-app.svg'],['packages/desktop/build/icon.ico','YZCode-Windows.ico'],['packages/desktop/build/icon.icns','YZCode-macOS.icns'],['packages/desktop/build/icon_windows.png','YZCode-Windows-1024.png'],['packages/desktop/build/icon.png','YZCode-macOS-1024.png']])await copyFile(resolve(root,src),resolve(out,name));
await writeFile(resolve(out,'README.md'),'# YZCode 图标\n\n以用户 SVG 为源，保留 0.78 缩放与几何；SVG 填满底座，不再二次缩小。Windows ICO 多尺寸，macOS ICNS 包含 Retina。macOS 透明外边距为系统安全边距。\n\nWindows/macOS 安装版需重新打包安装后生效。macOS Dock/Finder 待 macOS 实机确认。\n');
