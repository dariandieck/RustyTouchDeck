import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { cleanReloadParam, fitStandaloneHeight } from './device';
import { syncRainbows } from './rainbow';
import './styles.css';

cleanReloadParam();
fitStandaloneHeight();
syncRainbows();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
