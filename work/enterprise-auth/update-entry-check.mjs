import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(new URL('../../packages/desktop/package.json',import.meta.url))('playwright-core');
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
try {
 for(const theme of ['light','dark'])for(const locale of ['zh-CN','en-US']) {
  const page=await browser.newPage({viewport:{width:390,height:600}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://127.0.0.1:5176/update-entry.html?locale=${locale}`);
  const button=page.getByTestId('desktop-update-button');await button.waitFor();
  await page.evaluate(theme=>document.documentElement.className=`${theme} theme-zai-${theme}`,theme);
  assert.match(await button.getAttribute('aria-label'),locale==='zh-CN'?/检查更新/:/Check for updates/);
  assert.equal(await page.getByRole('button',{name:'帮助',exact:true}).count(),0);
  assert.equal(await page.locator('[data-slot="dropdown-menu-trigger"]').count(),0);
  await button.click();assert.equal(await page.evaluate(()=>window.updateCalls.length),1);
  await page.evaluate(()=>window.emitUpdate({kind:'checking',enabled:true}));await page.waitForFunction(()=>document.querySelector('[data-testid="desktop-update-button"]').disabled);
  await button.evaluate(e=>e.click());assert.equal(await page.evaluate(()=>window.updateCalls.length),1);
  await page.evaluate(()=>window.emitUpdate({kind:'update-downloaded',enabled:true,version:'9.9.9'}));
  await page.waitForFunction(()=>document.querySelector('[data-testid="desktop-update-button"]').textContent.includes('9.9.9'));
  await page.evaluate(()=>window.resolveInitial({kind:'idle',enabled:true}));
  assert.match(await button.textContent(),/9\.9\.9/);
  await button.click();assert.equal(await page.evaluate(()=>window.updateCalls.length),2);
  const commands=await page.evaluate(()=>window.updateCalls);assert.equal(commands[0],commands[1]);
  await page.evaluate(()=>window.emitUpdate({kind:'download-progress',enabled:true,progress:'45%'}));
  await page.waitForFunction(()=>document.querySelector('[data-testid="desktop-update-button"]').textContent.includes('45%'));
  await page.evaluate(()=>window.emitUpdate({kind:'idle',enabled:false}));await page.waitForFunction(()=>document.querySelector('[data-testid="desktop-update-button"]').disabled);
  assert.ok(await button.evaluate(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth}));
  await page.getByTestId('unmount').click();assert.equal(await page.evaluate(()=>window.updateUnsubscribed),1);
  assert.deepEqual(errors,[]);await page.close();
 }
 for(const mode of ['preview','non-desktop']) {
  const page=await browser.newPage();
  if(mode==='preview')await page.route('**/update-production.js*',async route=>{const response=await route.fetch({url:route.request().url().replace('update-production','update-preview')});await route.fulfill({response});});
  await page.goto(`http://127.0.0.1:5176/update-entry.html?desktop=${mode==='non-desktop'?'0':'1'}`);
  await page.getByTestId('unmount').waitFor();assert.equal(await page.getByTestId('desktop-update-button').count(),0);await page.close();
 }
 for(const width of [390,960]) {
  const page=await browser.newPage({viewport:{width,height:600}});
  await page.goto('http://127.0.0.1:5176/update-entry.html?frame=1');
  const button=page.getByTestId('desktop-update-button');await button.waitFor();
  const controls=page.getByTestId('desktop-window-controls');await controls.waitFor();
  await page.evaluate(()=>window.emitUpdate({kind:'update-downloaded',enabled:true,version:'2026.12.999'}));
  await page.waitForFunction(()=>document.querySelector('[data-testid="desktop-update-button"]').textContent.includes('2026.12.999'));
  const a=await button.boundingBox(),b=await controls.boundingBox();assert.ok(a.x+a.width<=b.x&&b.x+b.width<=width);
  assert.equal(await page.getByRole('button',{name:'帮助',exact:true}).count(),0);await page.close();
 }
 process.stdout.write('PASS: independent update entry in light/dark and zh/en; command forwarding, checking/disabled guards, downloaded version, progress, stale snapshot, disposal, Preview/non-desktop hidden; no real updater calls.\n');
}finally{await browser.close()}
