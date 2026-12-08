import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Moon, Sun } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { ClientFilter } from './ClientFilter';
import { RobotAlert } from './RobotAlert';
import { ALL_PAGES } from '../../routes';

const VERSION = '0.1.0';
const BUILD_DATE = '2026-11-09';

export function AppLayout() {
  const { pathname } = useLocation();
  const page = ALL_PAGES.find((p) => p.path === pathname);
  const [dark, setDark] = useState(() => localStorage.getItem('theme') === 'dark');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }, [dark]);

  return (
    <div className="flex h-full">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-4 border-b-4 border-brand-500 bg-brand-900 px-6 py-3 text-white">
          <div className="min-w-0">
            <h1 className="truncate text-lg font-semibold">{page?.title ?? 'Automation Cockpit'}</h1>
            {page && <p className="truncate text-xs text-brand-200">{page.subtitle}</p>}
          </div>
          <div className="flex items-center gap-3">
            <RobotAlert />
            {page?.clientFilter && <ClientFilter />}
            <button
              onClick={() => setDark((d) => !d)}
              className="rounded-full p-2 text-brand-200 hover:bg-white/10 hover:text-white"
              title={dark ? 'Tema claro' : 'Tema escuro'}
            >
              {dark ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <div className="flex items-center gap-2 rounded-lg bg-white/10 px-3 py-1.5">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-500 text-xs font-bold">OP</span>
              <span className="text-sm">Operador</span>
            </div>
          </div>
        </header>
        <main className="flex-1 overflow-auto p-6">
          <Outlet />
        </main>
        <footer className="flex justify-between border-t border-line bg-card px-6 py-2 text-xs text-muted">
          <span>
            Automation Cockpit v{VERSION} ({BUILD_DATE})
          </span>
        </footer>
      </div>
    </div>
  );
}
