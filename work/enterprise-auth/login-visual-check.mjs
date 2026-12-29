import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
const {chromium}=createRequire(new URL('../../packages/desktop/package.json',import.meta.url))('playwright-core');
const artifacts=resolve('packages/desktop/.e2e-artifacts/enterprise-login');
await mkdir(artifacts,{recursive:true});
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
try {
 for(const theme of ['light','dark']) for(const [width,height] of [[390,600],[960,760],[1280,800],[600,400]]) {
  const page=await browser.newPage({viewport:{width,height}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
   const state={revision:1,status:'signed-out',bootstrap:null,error:null,syncedAt:null};
   window.fixtureAuth={getState:async()=>state,onStateChanged:()=>()=>{},login:async()=>state,retry:async()=>state};
  });
  await page.goto('http://127.0.0.1:5176');
  await page.getByRole('heading',{name:'欢迎使用 YZCode'}).waitFor();
  await page.evaluate(theme=>{document.documentElement.className=`${theme} theme-zai-${theme} platform-windows-desktop`;},theme);
  const user=page.getByLabel('用户名',{exact:true});
  const password=page.getByLabel('密码',{exact:true});
  const login=page.getByRole('button',{name:'登录',exact:true});
  assert.equal(await user.evaluate(e=>e.getBoundingClientRect().height),40);
  assert.equal(await password.evaluate(e=>e.getBoundingClientRect().height),40);
  assert.equal(await login.evaluate(e=>e.getBoundingClientRect().height),40);
  assert.ok(await page.locator('section').evaluate(e=>{const r=e.getBoundingClientRect();return r.left>=24&&r.right<=innerWidth-24}));
  assert.ok(await page.locator('main').evaluate(e=>e.scrollWidth===e.clientWidth));
  await user.click();
  assert.ok(await user.evaluate(e=>document.activeElement===e));
  await page.keyboard.press('Tab');
  assert.ok(await password.evaluate(e=>document.activeElement===e));
  await login.scrollIntoViewIfNeeded();
  const control=page.getByTestId('window-control-close');
  assert.ok(await control.isVisible());
  assert.ok(await control.evaluate(e=>{const r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight}));
  await page.locator('section').evaluate(e=>e.parentElement.scrollTop=0);
  await page.screenshot({path:resolve(artifacts,`${width}-${height}-${theme}.png`)});
  assert.deepEqual(errors,[]);
  await page.close();
 }
 process.stdout.write('PASS: 8 login layouts across light/dark, desktop/narrow/short windows; 40px controls, input focus, Tab navigation, no horizontal overflow, window controls stay visible while scrolling.\n');
} finally {await browser.close()}
