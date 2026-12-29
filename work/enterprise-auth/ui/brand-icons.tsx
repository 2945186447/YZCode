import React from 'react';
import {createRoot} from 'react-dom/client';
import {ZCodeStartupLogoBadge, ZCodeStartupLogo} from '../../../packages/ui/src/root/RootStartupLoading.tsx';
import {ZCodeAppLogo} from '../../../packages/ui/src/components/mobile-ui/ZCodeAppLogo.tsx';
import '../../../packages/ui/src/styles.css';
function App(){return <main style={{padding:32,display:'grid',gap:24}}>{['light','dark'].map(theme=><section key={theme} className={theme==='dark'?'dark theme-zai-dark':'theme-zai-light'} style={{background:theme==='dark'?'#181818':'#f8f8f8',color:theme==='dark'?'white':'#171717',padding:24,borderRadius:16}}><p style={{marginBottom:24}}>YZCode · {theme}</p><div style={{display:'flex',alignItems:'center',gap:40}}><ZCodeStartupLogoBadge size="titlebar" animated={false}/><div data-login-icon className="flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground"><ZCodeStartupLogo animated={false} className="size-full"/></div><ZCodeStartupLogoBadge animated={false}/><ZCodeAppLogo className="size-24"/><ZCodeStartupLogo animated={false} className="size-10"/></div></section>)}</main>};
createRoot(document.getElementById('root')!).render(<App/>);
