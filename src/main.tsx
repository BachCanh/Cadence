import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { AuthSyncProvider } from './contexts/AuthSyncContext';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthSyncProvider>
      <App />
    </AuthSyncProvider>
  </StrictMode>,
);
