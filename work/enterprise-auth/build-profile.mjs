import esbuild from 'esbuild';
import {resolve} from 'node:path';
const stubs={
 '/hooks/usePlatform.tsx':'export const usePlatform=()=>({enterpriseAuth:{},executeDesktopCommand:async()=>{}});',
 '/lib/appTelemetry.ts':'export const useSetInterfaceModeWithTelemetry=()=>()=>{};',
 '/rewards/RewardsProvider.tsx':'export const useOpenRewards=()=>()=>{};',
 '/shortcuts/useShortcutBindings.ts':'export const useShortcutCommandLabel=()=>"";',
 '/store/StoreProvider.tsx':'export const useZCodeStore=s=>s({interfaceMode:"coding",isRestoringOAuthSession:false});',
 '/WorkspaceSidebarFooterUsageSummary.tsx':'export const useWorkspaceSidebarFooterUsageSummaryState=()=>({});export const WorkspaceSidebarFooterPlanBadge=()=>null;export const WorkspaceSidebarFooterUsageSummaryContent=()=>null;'
};
await esbuild.build({entryPoints:['packages/ui/test/browser/manual-review/pending/sidebar-user-id.fixture.tsx'],bundle:true,platform:'browser',format:'esm',outfile:'dist-release/enterprise-auth/profile.js',alias:{'@':resolve('packages/ui/src')},plugins:[{name:'fixture',setup(build){
 build.onResolve({filter:/\.css$/},()=>({path:'/@fs/'+resolve('packages/ui/src/styles.css').replaceAll('\\','/'),external:true}));
 build.onLoad({filter:/\.(ts|tsx)$/},args=>{const key=Object.keys(stubs).find(key=>args.path.replaceAll('\\','/').endsWith(key));if(key)return {contents:stubs[key],loader:'tsx'};});
}}],define:{'process.env.NODE_ENV':'"development"',__ZCODE_VERSION__:'"4.2.0"',__ZCODE_ENV__:'"test"'},jsx:'automatic'});
