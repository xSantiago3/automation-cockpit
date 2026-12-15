import { useEffect } from 'react';
import { useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Network, ArrowLeft, ChevronDown, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { NAV, isGroup, type PageRoute } from '../../routes';
import { cn } from '../../lib/utils';

function Item({ page, collapsed, nested }: { page: PageRoute; collapsed: boolean; nested?: boolean }) {
  const Icon = page.icon;
  if (page.disabled) {
    return (
      <div
        title={page.disabled}
        aria-disabled
        className={cn('flex cursor-not-allowed items-center gap-3 rounded-lg px-3 py-2 text-sm text-muted opacity-60', nested && !collapsed && 'ml-4')}
      >
        <Icon size={nested ? 16 : 18} className="shrink-0" />
        {!collapsed && (
          <span className="flex flex-1 items-center justify-between gap-2 leading-tight">
            {page.label}
            <span className="rounded bg-soft px-1.5 py-0.5 text-[10px] uppercase tracking-wide">em breve</span>
          </span>
        )}
      </div>
    );
  }
  return (
    <NavLink
      to={page.path}
      title={page.label}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors',
          nested && !collapsed && 'ml-4',
          isActive ? 'bg-brand-500 font-medium text-white shadow-sm' : 'text-fg hover:bg-brand-50 hover:text-brand-600 dark:hover:bg-soft',
        )
      }
    >
      <Icon size={nested ? 16 : 18} className="shrink-0" />
      {!collapsed && <span className="leading-tight">{page.label}</span>}
    </NavLink>
  );
}

export function Sidebar({ close }: { close?: () => void } = {}) {
  const [graphSearch, setGraphSearch] = useState(location.search);
  useEffect(() => {
    if (import.meta.env.MODE !== 'lab') return;
    const update = () => setGraphSearch(location.search);
    window.addEventListener('lab-checkpoint', update);
    return () => window.removeEventListener('lab-checkpoint', update);
  }, []);
  const [collapsed, setCollapsed] = useState(false);
  const { pathname } = useLocation();
  const [open, setOpen] = useState<Record<string, boolean>>({});

  return (
    <aside onClick={e=>{if((e.target as HTMLElement).closest('a'))close?.()}} className={cn('flex h-full shrink-0 flex-col border-r border-line bg-card transition-all', collapsed ? 'w-16' : 'w-60')}>
      <div className="flex flex-col items-center gap-1 border-b border-line px-3 py-5">
        <div className="flex items-center gap-2">
          <span className="text-2xl font-bold text-brand-500">&gt;</span>
          {!collapsed && <span className="text-2xl font-bold tracking-tight">Command</span>}
        </div>
        {!collapsed && <span className="text-[10px] font-semibold tracking-[0.2em] text-brand-600 dark:text-brand-300">CENTER</span>}
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto p-2">
        {import.meta.env.MODE === 'lab' && <a href={'/graph/' + graphSearch} title="Knowledge Graph" className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm hover:bg-soft"><Network size={18}/>{!collapsed && 'Knowledge Graph'}</a>}
        {NAV.map((item) => {
          if (!isGroup(item)) return <Item key={item.path} page={item} collapsed={collapsed} />;
          const active = item.children.some((c) => c.path === pathname);
          const isOpen = open[item.label] ?? active;
          const Icon = item.icon;
          return (
            <div key={item.label}>
              <button
                onClick={() => setOpen((o) => ({ ...o, [item.label]: !isOpen }))}
                title={item.label}
                className={cn(
                  'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-brand-50 hover:text-brand-600 dark:hover:bg-soft',
                  active && 'text-brand-600 dark:text-brand-300',
                )}
              >
                <Icon size={18} className="shrink-0" />
                {!collapsed && (
                  <>
                    <span className="flex-1 leading-tight">{item.label}</span>
                    <ChevronDown size={14} className={cn('transition-transform', isOpen && 'rotate-180')} />
                  </>
                )}
              </button>
              {isOpen && (
                <div className="mt-1 space-y-1">
                  {item.children.map((c) => (
                    <Item key={c.path} page={c} collapsed={collapsed} nested />
                  ))}
                </div>
              )}
            </div>
          );
        })}
        {import.meta.env.MODE === 'lab' && <a href={new URLSearchParams(location.search).get('lang')==='en'?'/en/':'/pt/'} title="Portfólio" className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-muted hover:bg-soft"><ArrowLeft size={18}/>{!collapsed && 'Portfólio'}</a>}
      </nav>

      <button
        onClick={() => setCollapsed((c) => !c)}
        className="flex items-center gap-2 border-t border-line px-5 py-3 text-xs text-muted hover:text-brand-600"
      >
        {collapsed ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />}
        {!collapsed && 'Recolher menu'}
      </button>
    </aside>
  );
}
