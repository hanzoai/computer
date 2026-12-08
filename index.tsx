
// First, so its listeners run before telemetry's error capture.
import { installChunkRecovery } from './src/chunk-recovery';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './src/index.css';

installChunkRecovery(window, window.sessionStorage, () => window.location.reload());

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
