import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, HashRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from './App';
import { ClientsProvider } from './lib/clients';
import './index.css';

const Router = import.meta.env.MODE === 'lab' ? HashRouter : BrowserRouter;
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <Router>
        <ClientsProvider>
          <App />
        </ClientsProvider>
      </Router>
    </QueryClientProvider>
  </StrictMode>,
);
