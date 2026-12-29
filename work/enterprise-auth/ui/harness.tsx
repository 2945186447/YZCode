import React from 'react';
import {createRoot} from 'react-dom/client';
import {EnterpriseAuthGate,useEnterpriseSession} from '../../../packages/ui/src/enterprise-auth/EnterpriseAuthGate.tsx';
import {ServiceProvider} from '../../../packages/ui/src/hooks/useServices.tsx';
import {PlatformProvider} from '../../../packages/ui/src/hooks/usePlatform.tsx';
import {StoreProvider} from '../../../packages/ui/src/store/StoreProvider.tsx';
import {ZCodeIntlProvider} from '../../../packages/ui/src/i18n/IntlProvider.tsx';
import '../../../packages/ui/src/styles.css';
const port=window.fixtureAuth;
const broadcast={onMessage:()=>({dispose(){}}),send(){}};
const official={ 'oauth:zai:access_token':'fixture-old-token', 'provider:custom:api-key':'fixture-key' };
const services={broadcastService:broadcast,oauthService:{cancelPending:async()=>{}},credentialService:{delete:async(key)=>{delete official[key]}}};
const platform={enterpriseAuth:port,executeDesktopCommand:async()=>{},getDesktopWindowChromeState:async()=>({isMaximized:false})};
function Workspace(){const state=useEnterpriseSession();return <div style={{padding:40}}><h1>企业工作区已就绪</h1><p>{state.bootstrap.employee.realName}</p><p>配置版本：{state.bootstrap.configRevision}</p><p>API Key 保留：{String(official['provider:custom:api-key']==='fixture-key')}</p><button onClick={()=>port.logout()}>退出企业账号</button><button onClick={()=>port.retry()}>同步配置</button>{['offline','online','expired','revision'].map((mode,index)=><button key={mode} onClick={async()=>{await window.fixtureControl(mode);await port.retry()}}>{['模拟断网','模拟恢复','模拟会话过期','升级配置版本'][index]}</button>)}</div>}
createRoot(document.getElementById('root')).render(<ServiceProvider services={services as any}><PlatformProvider platform={platform as any}><StoreProvider broadcastService={broadcast as any}><ZCodeIntlProvider initialLocale="zh-CN"><EnterpriseAuthGate><Workspace/></EnterpriseAuthGate></ZCodeIntlProvider></StoreProvider></PlatformProvider></ServiceProvider>);
