import { createRoot } from 'react-dom/client';
import {ChatErrorBanner,shouldSuppressChatErrorBanner} from '../../../packages/ui/src/ChatErrorBanner.tsx';
import {ZCodeIntlProvider} from '../../../packages/ui/src/i18n/IntlProvider.tsx';
import '../../../packages/ui/src/styles.css';
const params=new URLSearchParams(location.search);
const error={code:params.get('code')??'UNKNOWN',message:params.get('message')??'Synthetic request failed',detail:'Synthetic diagnostic details'};
createRoot(document.getElementById('root')).render(<ZCodeIntlProvider initialLocale="zh-CN"><main data-testid="banner-fixture" className="p-6"><ChatErrorBanner error={error}/>{!shouldSuppressChatErrorBanner(error)?<div data-testid="composer-error-container"><ChatErrorBanner error={error}/></div>:null}</main></ZCodeIntlProvider>);
