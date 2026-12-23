import {createRoot} from 'react-dom/client';
import './i18n';
import App from './App.tsx';
import './index.css';
import { initFloraAnalytics } from './lib/storeAnalytics';

if (import.meta.env.PROD) initFloraAnalytics();

createRoot(document.getElementById('root')!).render(<App />);
