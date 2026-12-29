import assert from 'node:assert/strict';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import {createRequire} from 'node:module';
import {resolve,dirname} from 'node:path';
const require=createRequire(resolve('packages/desktop/package.json'));
const {chromium}=require('playwright-core');
const server=await createServer({configFile:false,root:resolve('work/enterprise-auth/ui'),plugins:[react(),tailwind()],resolve:{alias:{'@zcode/shared/enterprise-auth':resolve('packages/shared/src/enterprise-auth/index.ts'),'@':resolve('packages/ui/src'),react:dirname(require.resolve('react/package.json')),'react-dom':dirname(require.resolve('react-dom/package.json'))},dedupe:['react','react-dom']},server:{host:'127.0.0.1',port:0,fs:{allow:[resolve('.')]}},define:{__ZCODE_VERSION__:JSON.stringify('4.3.0'),__ZCODE_ENV__:JSON.stringify('test')}});
let browser;
try{
  await server.listen();const address=server.httpServer.address();
  browser=await chromium.launch({channel:'msedge',headless:true});
  for(const theme of ['light','dark'])for(const width of [390,1200]){
    const page=await browser.newPage({viewport:{width,height:850}});const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(theme=>{
      document.addEventListener('DOMContentLoaded',()=>document.documentElement.className=`${theme} theme-zai-${theme}`);
      const id='11111111-1111-4111-8111-111111111111';
      const base={version:1,sortOrder:0,enabled:true,updatedAt:'2026-12-29T00:00:00.000Z'};
      const mcp={...base,id,code:'FIXTURE',name:'财务 MCP',description:'由企业授权的财务工具目录',connectionType:'stdio',executionLocation:'desktop',executionConfigRevision:1,platformTargets:[{platform:'win32',arch:'x64'}]};
      const agent={...base,id:'22222222-2222-4222-8222-222222222222',code:'AGENT',name:'财务助手',runtimeName:'finance-assistant',description:'使用获授权的 MCP 分析数据',executionType:'desktop-profile',systemPrompt:'fixture',modelPolicy:{mode:'inherit'},toolPolicy:{mode:'none'},mcpPolicy:{mode:'references',references:[{mcpServiceId:id,toolAccess:{mode:'all'}}]},permissionPolicy:'inherit',injectAgentsMd:false,maxTurns:null,background:false,color:'blue'};
      const bootstrap={bootstrapSchemaVersion:3,modelCatalogSchemaVersion:2,mcpCatalogSchemaVersion:1,agentCatalogSchemaVersion:1,configRevision:1,employee:{id:'fixture',username:'fixture',realName:'测试员工'},modelCapabilities:[{id:'fixture-model'}],mcpServices:[mcp],agentProfiles:[agent],featureFlags:{},desktopUpdate:{latestVersion:null}};
      let state={revision:1,status:'ready',bootstrap,error:null,syncedAt:null,models:{status:'ready',generation:1,configRevision:1,errorCode:null,minimumVersion:null}};
      const listeners=new Set();const emit=()=>{for(const listener of listeners)listener(state);return state;};
      window.fixtureCalls=[];
      window.fixtureAuth={getState:async()=>state,onStateChanged:listener=>{listeners.add(listener);return()=>listeners.delete(listener);},connectMcp:async id=>{window.fixtureCalls.push('connect');state={...state,revision:state.revision+1,mcpConnections:{[id]:{status:'authorized'}}};return emit();},disconnectMcp:async id=>{window.fixtureCalls.push('disconnect');state={...state,revision:state.revision+1,mcpConnections:{[id]:{status:'disconnected'}}};return emit();}};
      window.fixtureMode=mode=>{state={...state,revision:state.revision+1,status:mode==='offline'?'offline':'ready',bootstrap:{...bootstrap,...(mode==='empty'?{mcpServices:[],agentProfiles:[]}: {})}};emit();};
    },theme);
    await page.goto(`http://127.0.0.1:${address.port}/resources-v3.html`);
    await page.locator('[data-enterprise-mcp]').waitFor();await page.locator('[data-enterprise-agents]').waitFor();
    await page.getByRole('button',{name:'连接',exact:true}).click();await page.getByRole('button',{name:'断开',exact:true}).waitFor();
    await page.getByText('已授权，等待连接',{exact:true}).waitFor();
    await page.getByRole('button',{name:'断开',exact:true}).click();await page.getByRole('button',{name:'连接',exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.fixtureCalls),['connect','disconnect']);
    await page.getByRole('textbox',{name:'搜索目录'}).fill('助手');
    assert.equal(await page.locator('[data-enterprise-mcp]').count(),0);assert.equal(await page.locator('[data-enterprise-agent-id]').count(),1);
    await page.getByRole('textbox',{name:'搜索目录'}).fill('');
    await page.evaluate(()=>window.fixtureMode('offline'));
    await page.locator('[data-enterprise-mcp] button:disabled').waitFor();
    await page.getByRole('button',{name:'连接',exact:true}).isDisabled().then(value=>assert.equal(value,true));
    assert.equal(await page.locator('[data-enterprise-agents]').getByText('等待企业配置校验',{exact:true}).count(),1);
    await page.evaluate(()=>window.fixtureMode('ready'));
    await page.locator('[data-enterprise-mcp] button:not(:disabled)').waitFor();
    await page.screenshot({path:`work/enterprise-auth/resources-v3-${theme}-${width}.png`,fullPage:true});
    assert.equal(await page.locator('[data-enterprise-agents] button,[data-enterprise-agents] input,[data-enterprise-agents] textarea').count(),0);
    assert.ok(await page.locator('body').evaluate(element=>element.scrollWidth<=innerWidth));
    await page.evaluate(()=>window.fixtureMode('empty'));
    await page.locator('[data-enterprise-mcp]').waitFor({state:'detached'});
    assert.equal(await page.locator('[data-enterprise-mcp],[data-enterprise-agents]').count(),0);
    assert.deepEqual(errors,[]);await page.close();
  }
  console.log('PASS: real React MCP/agent sections; light/dark at 390/1200, search, split read-only lists, connect/disconnect, offline disable, empty replacement, no render errors/overflow.');
}finally{await browser?.close();await server.close();}
