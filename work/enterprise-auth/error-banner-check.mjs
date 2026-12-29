import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(new URL('../../packages/desktop/package.json',import.meta.url))('playwright-core');
const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
try {
 const cases=[
  ['model_config_missing','Model config is missing',true],
  ['MODEL_CONFIG_MISSING','Missing configuration',true],
  ['ModelConfigMissing','Missing configuration',true],
  ['ZCODE_RUNTIME_MODEL_UNAVAILABLE','历史任务使用的模型已不可用',true],
  ['ZCODE_RUNTIME_MODEL_UNAVAILABLE','当前模型不可用',false],
  ['SEND_FAILED','企业模型调用尚未接入，已禁止使用历史本地 API Key。',false],
  ['NETWORK_ERROR','Synthetic connection failed',false],
  ['UNKNOWN','当前没有可用模型。请开通编程套餐或配置自定义模型。',false],
 ];
 for(const [code,message,suppressed] of cases){
  const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:5176/error-banner.html?'+new URLSearchParams({code,message}));
  await page.getByTestId('banner-fixture').waitFor();
  assert.equal(await page.getByTestId('composer-error-container').count(),suppressed?0:1);
  assert.equal(await page.locator('[data-error-code]').count(),suppressed?0:2);
  assert.equal(await page.getByRole('button',{name:/升级|配置/}).count(),0);
  if(!suppressed){await page.getByRole('button',{name:'展开详情',exact:true}).first().click();await page.getByRole('dialog').waitFor();await page.getByText('Synthetic diagnostic details',{exact:true}).waitFor();}
  assert.deepEqual(errors,[]);await page.close();
 }
 process.stdout.write('PASS: 8 banner cases; all missing-model aliases hidden, no empty Composer wrapper or upgrade/config actions; current execution, enterprise proxy and network errors remain visible.\n');
} finally {await browser.close()}
