import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import './index.css';
import { setupPwa } from './lib/pwa';
import { startEarlyLoads } from './lib/boot';

// First: start the current page's code and data downloads in parallel.
startEarlyLoads(window.location.pathname);
setupPwa(import.meta.env.PROD);

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found');
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
