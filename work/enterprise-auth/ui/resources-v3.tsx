import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {EnterpriseAuthGate} from '../../../packages/ui/src/enterprise-auth/EnterpriseAuthGate.tsx';
import {EnterpriseMcpSettings} from '../../../packages/ui/src/enterprise-auth/EnterpriseModelSettings.tsx';
import {EnterpriseAgentSettings} from '../../../packages/ui/src/enterprise-auth/EnterpriseAgentSettings.tsx';
import {ServiceProvider} from '../../../packages/ui/src/hooks/useServices.tsx';
import {PlatformProvider} from '../../../packages/ui/src/hooks/usePlatform.tsx';
import {StoreProvider} from '../../../packages/ui/src/store/StoreProvider.tsx';
import {ZCodeIntlProvider} from '../../../packages/ui/src/i18n/IntlProvider.tsx';
import {TooltipProvider} from '../../../packages/ui/src/components/ui/tooltip.tsx';
import '../../../packages/ui/src/styles.css';
const broadcast={onMessage:()=>({dispose(){}}),send(){}};
const services={broadcastService:broadcast};
const platform={enterpriseAuth:window.fixtureAuth,executeDesktopCommand:async()=>{},getDesktopWindowChromeState:async()=>({isMaximized:false})};
function Resources(){const [query,setQuery]=useState('');return <main className="mx-auto max-w-3xl space-y-6 p-6"><label>搜索目录<input aria-label="搜索目录" value={query} onChange={event=>setQuery(event.target.value)}/></label><EnterpriseMcpSettings query={query}/><EnterpriseAgentSettings query={query}/></main>}
createRoot(document.getElementById('root')!).render(<TooltipProvider><ServiceProvider services={services as never}><PlatformProvider platform={platform as never}><StoreProvider broadcastService={broadcast as never}><ZCodeIntlProvider initialLocale="zh-CN"><EnterpriseAuthGate><Resources/></EnterpriseAuthGate></ZCodeIntlProvider></StoreProvider></PlatformProvider></ServiceProvider></TooltipProvider>);
