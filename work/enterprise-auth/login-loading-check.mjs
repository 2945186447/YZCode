import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../../packages/desktop/package.json', import.meta.url));
const {chromium}=require('playwright-core');
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
try {
  const page=await browser.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{
    let state={revision:1,status:'signed-out',bootstrap:null,error:null,syncedAt:null};
    const listeners=new Set();
    let pending;
    window.loginCalls=0;
    window.fixtureAuth={
      getState:async()=>state,
      login:()=>{window.loginCalls++;return new Promise((resolve,reject)=>{pending={resolve,reject}})},
      retry:async()=>state,
      logout:async()=>state,
      onStateChanged:listener=>{listeners.add(listener);return()=>listeners.delete(listener)}
    };
    window.finishLogin=mode=>{
      if(mode==='ipc-error'){pending.reject(new Error('Synthetic IPC failure'));return;}
      state={...state,revision:state.revision+1,status:mode==='success'?'ready':'signed-out',error:mode==='success'?null:'账号或密码错误'};
      if(mode==='success')state.bootstrap={employee:{id:'fixture',username:'employee',realName:'验收员工',status:'active'},configRevision:1,mcpAgents:[],modelCapabilities:[],featureFlags:{},desktopUpdate:{latestVersion:null}};
      for(const listener of listeners)listener(state);
      pending.resolve(state);
    };
  });
  await page.goto('http://127.0.0.1:5176');
  const username=page.locator('#enterprise-username');
  const password=page.locator('#enterprise-password');
  const login=page.getByRole('button',{name:'登录',exact:true});
  await username.fill('employee');
  await password.fill('synthetic-password');
  await login.waitFor({state:'visible'});
  assert.equal(await username.evaluate(el=>el.getBoundingClientRect().height),40);
  assert.equal(await login.evaluate(el=>el.getBoundingClientRect().height),40);
  const checkLoading=async expected=>{
    await page.getByRole('status',{name:'正在登录企业账号',exact:true}).waitFor();
    assert.equal(await page.locator('form').count(),0);
    assert.equal(await page.locator('#enterprise-password').count(),0);
    assert.equal(await page.getByTestId('desktop-window-controls').count(),1);
    assert.equal(await page.evaluate(()=>window.loginCalls),expected);
  };
  // 同一事件批次中的重复提交也只能发送一次命令。
  await login.evaluate(button=>{const form=button.form;button.click();form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))});
  await checkLoading(1);
  await page.evaluate(()=>window.finishLogin('auth-error'));
  await username.waitFor();
  assert.equal(await username.inputValue(),'employee');
  assert.equal(await password.inputValue(),'');
  assert.equal(await page.getByRole('alert').textContent(),'账号或密码错误');
  await password.fill('synthetic-password');
  await password.press('Enter');
  await checkLoading(2);
  await page.evaluate(()=>window.finishLogin('ipc-error'));
  await password.waitFor();
  assert.equal(await password.inputValue(),'');
  assert.match(await page.getByRole('alert').textContent(),/企业服务暂时不可用/);
  await password.fill('synthetic-password');
  await login.click();
  await checkLoading(3);
  await page.evaluate(()=>window.finishLogin('success'));
  await page.getByRole('heading',{name:'企业工作区已就绪'}).waitFor();
  assert.equal(await page.getByTestId('root-startup-loading').count(),0);
  assert.deepEqual(errors,[]);
  process.stdout.write('PASS: immediate full-page loading, duplicate guard, Enter submit, auth/IPC failure recovery, workspace admission, 40px controls; headless browser with synthetic auth port.\n');
} finally {
  await browser.close();
}
