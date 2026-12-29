import {createRoot} from 'react-dom/client';
import {useState} from 'react';
import {DesktopUpdateButton} from '../../../packages/ui/src/desktop-update/index.ts';
import {PlatformProvider} from '../../../packages/ui/src/hooks/usePlatform.tsx';
import {ZCodeIntlProvider} from '../../../packages/ui/src/i18n/IntlProvider.tsx';
import {AutomationsMainBreadcrumbFrame} from '../../../packages/ui/src/settings/AutomationsMainBreadcrumbFrame.tsx';
import '../../../packages/ui/src/styles.css';
const params=new URLSearchParams(location.search);
const locale=params.get('locale')==='en-US'?'en-US':'zh-CN';
let listener;let resolveInitial;
window.updateCalls=[];window.updateUnsubscribed=0;
window.emitUpdate=state=>listener?.(state);
window.resolveInitial=state=>resolveInitial?.(state);
const platform={getDesktopWindowChromeState:async()=>({isMaximized:false}),getUpdateState:()=>new Promise(resolve=>resolveInitial=resolve),onUpdateStateChanged:callback=>{listener=callback;return()=>{listener=undefined;window.updateUnsubscribed++}},executeDesktopCommand:async command=>{window.updateCalls.push(command)}};
function Fixture(){const[mounted,setMounted]=useState(true);return <main className="p-4"><button data-testid="unmount" onClick={()=>setMounted(false)}>Unmount</button>{mounted?(params.get('frame')==='1'?<AutomationsMainBreadcrumbFrame ariaLabel="导航" isDesktop leadingInsetClassName={false} sectionLabel="自动化" showWindowControls><div>Fixture content</div></AutomationsMainBreadcrumbFrame>:<DesktopUpdateButton isDesktop={params.get('desktop')!=='0'}/>):null}</main>}
createRoot(document.getElementById('root')).render(<PlatformProvider platform={platform as any}><ZCodeIntlProvider initialLocale={locale}><Fixture/></ZCodeIntlProvider></PlatformProvider>);
