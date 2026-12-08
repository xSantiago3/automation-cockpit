import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AlertTriangle, ChevronRight, RefreshCw } from 'lucide-react';
import { api, cn } from '../../lib/utils';
import { iconOf } from '../../lib/journey';

export interface RobotStatus {
  key: string;
  label: string;
  stage: string;
  icon: string;
  lastActionAt: string | null;
  silentHours: number | null;
  actions30d: number;
  thresholdHours: number;
  pendingIncidents: number | null;
  pendingCodes: string[];
  stalled: boolean;
  reason: string;
}
export interface RobotsHealth {
  checkedAt: string;
  stalled: number;
  robots: RobotStatus[];
}

/** Saúde dos robôs, compartilhada entre o alerta do cabeçalho e a tela de automações (cache do react-query). */
export function useRobotsHealth(force = 0) {
  return useQuery({
    queryKey: ['robots-health', force],
    queryFn: () => api<RobotsHealth>('/api/robots/health', force ? { refresh: '1' } : undefined),
    refetchInterval: 10 * 60_000,
    staleTime: 5 * 60_000,
  });
}

export const silentLabel = (h: number | null) => (h == null ? '90+ dias' : h >= 48 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h`);
const brt = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');

/** Alerta global no cabeçalho: aparece só quando há robô parado. */
export function RobotAlert() {
  const [force, setForce] = useState(0);
  const q = useRobotsHealth(force);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const n = q.data?.stalled ?? 0;
  if (!n) return null;
  const stalled = q.data!.robots.filter((r) => r.stalled);

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1.5 rounded-lg bg-warn px-3 py-1.5 text-sm font-medium text-black hover:brightness-110"
        title="Robôs sem atuar além do limite"
      >
        <AlertTriangle size={15} /> {n} robô{n > 1 ? 's' : ''} parado{n > 1 ? 's' : ''}
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-[420px] overflow-hidden rounded-xl border border-line bg-card text-fg shadow-2xl">
          <div className="flex items-start justify-between gap-2 border-b border-line px-4 py-3">
            <div>
              <div className="text-sm font-semibold">Robôs parados</div>
              <div className="text-[11px] text-muted">Sem atuar além do limite (o maior entre 24h e 4× o intervalo normal). Verificado {brt(q.data!.checkedAt)}.</div>
            </div>
            <button onClick={() => setForce((x) => x + 1)} className="rounded p-1 text-muted hover:text-fg" title="Verificar agora">
              <RefreshCw size={13} className={cn(q.isFetching && 'animate-spin')} />
            </button>
          </div>
          <ul className="max-h-96 divide-y divide-line overflow-auto">
            {stalled.map((r) => {
              const Icon = iconOf(r.icon);
              return (
                <li key={r.key} className="flex gap-3 px-4 py-2.5">
                  <Icon size={16} className="mt-0.5 shrink-0 text-warn" />
                  <div className="min-w-0 flex-1 text-xs">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-sm font-medium">{r.label}</span>
                      <span className="shrink-0 font-semibold text-warn">há {silentLabel(r.silentHours)}</span>
                    </div>
                    <div className="text-muted">
                      última ação {brt(r.lastActionAt)} · normal: {r.actions30d} ações/30d
                    </div>
                    {r.pendingIncidents ? <div className="mt-0.5 font-medium text-bad">{r.pendingIncidents} incidente(s) de {r.pendingCodes.join('/')} esperando por ele</div> : null}
                  </div>
                </li>
              );
            })}
          </ul>
          <Link to="/automation-work" onClick={() => setOpen(false)} className="flex items-center justify-end gap-1 border-t border-line px-4 py-2 text-xs text-brand-600 hover:underline dark:text-brand-300">
            ver na tela de automações <ChevronRight size={12} />
          </Link>
        </div>
      )}
    </div>
  );
}
