import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Building2, Check, ChevronDown, Search } from 'lucide-react';
import { api, cn } from '../../lib/utils';
import { useClients, type ClientOption } from '../../lib/clients';

/** Seletor de clientes (company do ServiceNow) usado nas telas baseadas em incidentes. */
export function ClientFilter() {
  const { selected, setSelected } = useClients();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  const clients = useQuery({ queryKey: ['clients'], queryFn: () => api<ClientOption[]>('/api/clients'), staleTime: 10 * 60_000 });

  useEffect(() => {
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  const toggle = (name: string) => setSelected((cur) => (cur.includes(name) ? cur.filter((s) => s !== name) : [...cur, name]));
  const list = (clients.data ?? []).filter((c) => c.name.toLowerCase().includes(q.trim().toLowerCase()));
  const label = !selected.length ? (import.meta.env.MODE==='lab'&&new URLSearchParams(location.search).get('lang')==='en'?'All clients':'Todos os clientes') : selected.length === 1 ? selected[0] : `${selected.length} clientes`;

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-lg bg-white/10 px-3 py-1.5 text-sm hover:bg-white/20"
        title="Filtrar clientes"
      >
        <Building2 size={16} className="text-brand-200" />
        <span className="hidden sm:block max-w-48 truncate">{label}</span>
        <ChevronDown size={14} className={cn('transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="absolute -right-9 sm:right-0 z-40 mt-2 w-72 rounded-xl border border-line bg-card text-fg shadow-xl">
          <div className="relative border-b border-line p-2">
            <Search size={14} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Buscar cliente…"
              className="h-8 w-full rounded-md border border-line bg-card pl-7 pr-2 text-sm outline-none focus:border-brand-500"
            />
          </div>
          <div className="max-h-72 overflow-auto p-1">
            <button onClick={() => setSelected([])} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-soft">
              <span className={cn('flex h-4 w-4 items-center justify-center rounded border', !selected.length ? 'border-brand-500 bg-brand-500 text-white' : 'border-line')}>
                {!selected.length && <Check size={12} />}
              </span>
              Todos os clientes
            </button>
            {clients.isLoading && <div className="px-2 py-2 text-xs text-muted">Carregando…</div>}
            {clients.isError && <div className="px-2 py-2 text-xs text-bad">{(clients.error as Error).message}</div>}
            {list.map((c) => {
              const on = selected.includes(c.name);
              return (
                <button key={c.name} onClick={() => toggle(c.name)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-soft">
                  <span className={cn('flex h-4 w-4 shrink-0 items-center justify-center rounded border', on ? 'border-brand-500 bg-brand-500 text-white' : 'border-line')}>
                    {on && <Check size={12} />}
                  </span>
                  <span className="flex-1 truncate">{c.name}</span>
                  <span className="text-[11px] text-muted">{c.incidents}</span>
                </button>
              );
            })}
          </div>
          <div className="border-t border-line px-3 py-2 text-[11px] text-muted">Número = incidentes nos últimos 12 meses</div>
        </div>
      )}
    </div>
  );
}
