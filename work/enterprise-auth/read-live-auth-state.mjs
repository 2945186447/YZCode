import {createRequire} from 'node:module';
const require=createRequire(process.cwd()+'/packages/desktop/package.json');
const {chromium}=require('playwright-core');
const browser=await chromium.connectOverCDP('http://127.0.0.1:9229');
try{
 const page=browser.contexts().flatMap(c=>c.pages()).find(p=>p.url().startsWith('http://localhost:5174'));
 if(!page)throw new Error('Desktop renderer unavailable');
 const state=await page.evaluate(async()=>{const s=await window.zcode.enterpriseAuth.getState();return {status:s.status,error:s.error,hasBootstrap:!!s.bootstrap,hasModelState:!!s.models,modelStatus:s.models?.status??null,configRevision:s.bootstrap?.configRevision??null,version:window.zcode.appVersion??null};});
 console.log(JSON.stringify(state));
}finally{await browser.close()}
