import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { cleanReloadParam, fitStandaloneHeight } from './device';
import './styles.css';

cleanReloadParam();
fitStandaloneHeight();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
