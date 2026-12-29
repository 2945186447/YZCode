import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(new URL('../../packages/desktop/package.json',import.meta.url))('playwright-core');
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
try {
 for(const theme of ['light','dark'])for(const mode of ['ready','offline','empty']) {
  const page=await browser.newPage({viewport:{width:390,height:700}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(mode=>{
   window.localSettingsReads=0;
   const bootstrap={employee:{id:'test',username:'test',realName:'测试员工',status:'active'},configRevision:2,modelCapabilities:mode==='empty'?[]:[{id:'model',provider:'enterprise',model:'company-model',displayName:'企业授权模型',capabilities:['chat'],updatedAt:'2026-12-25T00:00:00Z'}],mcpAgents:[{id:'agent',name:'企业助手',type:'agent',description:'',entryUrl:'https://example.invalid/agent',enabled:true,updatedAt:'2026-12-25T00:00:00Z'}],featureFlags:{},desktopUpdate:{latestVersion:null}};
   const state={revision:1,status:mode==='offline'?'offline':'ready',bootstrap,error:null,syncedAt:null};
   window.fixtureAuth={getState:async()=>state,onStateChanged:()=>()=>{},retry:async()=>state};
  },mode);
  await page.goto('http://127.0.0.1:5176/model-settings.html');
  await page.getByRole('heading',{name:'企业模型与智能体'}).waitFor();
  await page.evaluate(theme=>document.documentElement.className=`${theme} theme-zai-${theme}`,theme);
  assert.equal(await page.locator('input,select,textarea,[role="switch"]').count(),0);
  assert.equal(await page.getByRole('button',{name:/新增|添加|编辑|删除/}).count(),0);
  assert.equal(await page.evaluate(()=>window.localSettingsReads),0);
  assert.equal(await page.getByText('企业助手',{exact:true}).count(),1);
  if(mode==='empty')await page.getByText('管理员尚未发布模型能力。',{exact:true}).waitFor();
  else await page.getByText('企业授权模型',{exact:true}).waitFor();
  if(mode==='offline')await page.getByText('当前展示缓存目录，企业服务恢复后重新校验。',{exact:false}).waitFor();
  assert.ok(await page.locator('body').evaluate(e=>e.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);await page.close();
 }
 process.stdout.write('PASS: 6 enterprise-only settings scenes (light/dark, ready/offline/empty); catalog visible, no local provider reads or editors, no narrow-screen overflow.\n');
}finally{await browser.close()}
