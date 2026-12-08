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
  '/agent-chat': AgentChatPage,
  '/agent-health-check': SiglaPage,
  '/automation-work': AutomationWorkPage,
  '/proposal': ProposalPage,
};

export function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<Navigate to="/history" replace />} />
        {ALL_PAGES.map((p) => {
          const Page = IMPLEMENTED[p.path];
          return <Route key={p.path} path={p.path} element={Page ? <Page /> : <PlaceholderPage page={p} />} />;
        })}
        <Route path="*" element={<Navigate to="/history" replace />} />
      </Route>
    </Routes>
  );
}
