import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppLayout } from './components/layout/AppLayout';
import { ALL_PAGES } from './routes';
import { HistoryPage } from './pages/HistoryPage';
import { AutomationsPage } from './pages/AutomationsPage';
import { AvailabilityPage } from './pages/AvailabilityPage';
import { MttrPage } from './pages/MttrPage';
import { AutomationsReportPage } from './pages/AutomationsReportPage';
import { AutomationsReportNewPage } from './pages/AutomationsReportNewPage';
import { AgentChatPage } from './pages/AgentChatPage';
import { SiglaPage } from './pages/SiglaPage';
import { AutomationWorkPage } from './pages/AutomationWorkPage';
import { ProposalPage } from './pages/ProposalPage';
import { PlaceholderPage } from './pages/PlaceholderPage';

const IMPLEMENTED: Record<string, () => React.JSX.Element> = {
  '/history': HistoryPage,
  '/automations': AutomationsPage,
  '/availability-map': AvailabilityPage,
  '/mttr-priority': MttrPage,
  '/automations-report': AutomationsReportPage,
  '/automations-report-new': AutomationsReportNewPage,
  '/agent-chat': import.meta.env.MODE === 'lab' ? GraphChat : AgentChatPage,
  '/agent-health-check': SiglaPage,
  '/automation-work': AutomationWorkPage,
  '/proposal': ProposalPage,
};

const demo = import.meta.env.MODE === 'lab';
const Simulation = lazy(() => import('./lab/start'));
const params = new URLSearchParams(window.location.search);
const home = demo ? (params.has('case') || Number(params.get('step')) > 0 ? '/simulation' : '/automation-work') : '/history';
export function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<Navigate to={home} replace />} />
        {demo && <Route path="/simulation" element={<Suspense fallback={null}><Simulation /></Suspense>} />}
        {ALL_PAGES.filter(p=>p.path!=='/simulation').map((p) => {
          const Page = IMPLEMENTED[p.path];
          return <Route key={p.path} path={p.path} element={Page ? <Page /> : <PlaceholderPage page={p} />} />;
        })}
        <Route path="*" element={<Navigate to={home} replace />} />
      </Route>
    </Routes>
  );
}

function GraphChat() {
  const params = new URLSearchParams(location.search);
  const search = new URLSearchParams();
  for (const key of ['case','fault','step','trail','lang','fail','ticket']) {
    if (params.has(key)) search.set(key, params.get(key)!);
  }
  const graph = '/graph/?' + search;
  return <section className="space-y-3">
    <a className="text-sm font-medium underline" href={graph}>
      {search.get('lang') === 'en' ? 'Open graph explorer' : 'Abrir explorador do grafo'} ↗
    </a>
    {search.has('ticket') && <a className="ml-4 text-sm underline" href={'#/automation-work?inc='+encodeURIComponent(search.get('ticket')!)}>← {search.get('ticket')}</a>}
    <iframe title="Knowledge Graph" src={graph+'&only=chat&theme=dark'} className="w-full rounded-xl border border-soft" style={{height:'max(500px, calc(100dvh - 190px))'}} />
  </section>;
}
