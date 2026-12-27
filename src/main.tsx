import {createRoot} from 'react-dom/client';
import './i18n';
import App from './App.tsx';
import './index.css';
import { initFloraAnalytics } from './lib/storeAnalytics';
import { initWhatsAppClickTracking } from './lib/gaEvents';

if (import.meta.env.PROD) initFloraAnalytics();
initWhatsAppClickTracking();

createRoot(document.getElementById('root')!).render(<App />);
