import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import './fonts.css';
import App from './App';
import { AuthSyncProvider, useAuthSync } from './contexts/AuthSyncContext';
import { DataErrorBoundary } from './components/DataErrorBoundary';

function AccountApp() {
  const { activeUserId } = useAuthSync();
  return <DataErrorBoundary key={activeUserId} userId={activeUserId}><App /></DataErrorBoundary>;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthSyncProvider>
      <AccountApp />
    </AuthSyncProvider>
  </StrictMode>,
);
