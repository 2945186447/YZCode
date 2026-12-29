import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
const {chromium}=createRequire(new URL('../../packages/desktop/package.json',import.meta.url))('playwright-core');
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
const artifacts=resolve('packages/desktop/.e2e-artifacts/profile-width');await mkdir(artifacts,{recursive:true});
try {
 for(const theme of ['light','dark'])for(const width of [320,960]) {
  const page=await browser.newPage({viewport:{width,height:680}});
  const id='synthetic-account-'+'1234567890'.repeat(8);
  await page.addInitScript(()=>{window.copied=[];Object.defineProperty(navigator,'clipboard',{value:{writeText:async v=>window.copied.push(v)}})});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:5176/profile.html?'+new URLSearchParams({theme,id}));
  await page.getByRole('button',{name:'Alex',exact:true}).click();
  const header=page.getByTestId('profile-menu-header');await header.waitFor();
  await header.evaluate(e=>Promise.all(e.parentElement.getAnimations().map(a=>a.finished)));
  const rect=await header.evaluate(e=>{const menu=e.parentElement,r=menu.getBoundingClientRect();return {width:r.width,left:r.left,right:r.right,overflow:menu.scrollWidth>menu.clientWidth}});
  assert.equal(rect.width,240);assert.ok(rect.left>=0&&rect.right<=width);assert.equal(rect.overflow,false);
  assert.ok(await page.getByTestId('profile-menu-id').evaluate(e=>e.scrollWidth>e.clientWidth));
  await page.getByTestId('copy-user-id').click();assert.deepEqual(await page.evaluate(()=>window.copied),[id]);
  const submenu=page.getByRole('menuitem',{name:'界面主题',exact:true});await submenu.hover();
  await page.getByRole('menuitemradio',{name:'浅色主题',exact:false}).waitFor();
  await page.keyboard.press('Escape');
  await page.screenshot({path:resolve(artifacts,`${width}-${theme}.png`)});
  assert.deepEqual(errors,[]);await page.close();
 }
 process.stdout.write('PASS: compact 240px account menu, long ID ellipsis, full ID copy, theme submenu; light/dark and 320/960px windows.\n');
}finally{await browser.close()}
