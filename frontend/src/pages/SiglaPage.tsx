import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, CircleDashed, ListChecks, RefreshCw, Search, Sparkles, XCircle, Bell } from 'lucide-react';
import { Button, Card, ErrorBox, Select } from '../components/ui';
import { api, cn } from '../lib/utils';
import type { ClientOption } from '../lib/clients';

type Health = 'healthy' | 'attention' | 'critical' | 'nodata';

interface Dashboard {
  client: string;
  status: Health;
  headline: string;
  actions: { priority: 1 | 2 | 3; text: string; ref?: string }[];
  components: { id: string; title: string; status: Health; summary: string; metrics: { label: string; value: string; status?: Health }[]; source: string }[];
  alerts: { id: string; titulo: string; severidade: string; status: string; inicio: string; entidades: string[]; causa_raiz: string | null }[];
  openIncidents: { numero: string; descricao: string; prioridade: string; estado: string; grupo: string; aberto_em: string }[];
  generatedAt: string;
}
interface Ranking {
  rows: { client: string; status: Health; reason: string; openIncidents: number; availabilityPct: number | null; coverage: { servicenow: boolean; awx: boolean; dynatrace: boolean } }[];
  generatedAt: string;
}

const LABEL: Record<Health, string> = { healthy: 'Saudável', attention: 'Atenção', critical: 'Crítico', nodata: 'Sem dados' };
const BADGE: Record<Health, string> = {
  healthy: 'border-ok/30 bg-ok/10 text-ok',
  attention: 'border-warn/40 bg-warn/10 text-warn',
  critical: 'border-bad/30 bg-bad/10 text-bad',
  nodata: 'border-line bg-soft text-muted',
};
const BORDER: Record<Health, string> = { healthy: 'border-l-ok', attention: 'border-l-warn', critical: 'border-l-bad', nodata: 'border-l-line' };

function HealthBadge({ s }: { s: Health }) {
  const Icon = s === 'healthy' ? CheckCircle2 : s === 'critical' ? XCircle : s === 'attention' ? AlertTriangle : CircleDashed;
  return (
    <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium', BADGE[s])}>
      <Icon size={12} /> {LABEL[s]}
    </span>
  );
}

const time = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });

export function SiglaPage() {
  const [draft, setDraft] = useState('');
  const [client, setClient] = useState('');
  const [onlyCritical, setOnlyCritical] = useState(true);
  const qc = useQueryClient();

  const clients = useQuery({ queryKey: ['clients'], queryFn: () => api<ClientOption[]>('/api/clients'), staleTime: 10 * 60_000 });
  const dash = useQuery({ queryKey: ['sigla', client], queryFn: () => api<Dashboard>('/api/agent/sigla', { client }), enabled: Boolean(client) });
  const ranking = useQuery({ queryKey: ['sigla-ranking'], queryFn: () => api<Ranking>('/api/agent/sigla-ranking') });

  const rows = (ranking.data?.rows ?? []).filter((r) => !onlyCritical || r.status === 'critical' || r.status === 'attention');
  const open = (c: string) => {
    setDraft(c);
    setClient(c);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="space-y-4">
      <Card className="space-y-3 p-5">
        <div>
          <h3 className="flex items-center gap-2 font-semibold"><Search size={16} className="text-brand-500" /> Dashboard de Saúde da Sigla</h3>
          <p className="text-xs text-muted">Veja o painel de saúde de um cliente (sigla), com métricas, componentes e ações recomendadas.</p>
        </div>
        <div className="flex gap-2">
          <Select className="flex-1" value={draft} onChange={(e) => setDraft(e.target.value)}>
            <option value="">Selecione uma sigla (cliente)…</option>
            {clients.data?.map((c) => <option key={c.name}>{c.name}</option>)}
          </Select>
          <Button onClick={() => setClient(draft)} disabled={!draft || dash.isFetching}>
            <Search size={14} /> Consultar
          </Button>
        </div>
      </Card>

      {client && dash.isLoading && <div className="h-40 animate-pulse rounded-xl bg-soft" />}
      {dash.isError && <ErrorBox error={dash.error} />}
      {dash.data && <DashboardView d={dash.data} onRefresh={() => qc.invalidateQueries({ queryKey: ['sigla', client] })} refreshing={dash.isFetching} />}

      <Card className="space-y-3 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 font-semibold"><ListChecks size={16} className="text-brand-500" /> Ranking de Siglas por Status</h3>
            <p className="text-xs text-muted">Siglas ordenadas pelo status de saúde. Clique em uma linha para abrir o painel completo.</p>
          </div>
          <Button
            variant="outline"
            disabled={ranking.isFetching}
            onClick={async () => {
              await api('/api/agent/sigla-ranking', { refresh: 1 });
              qc.invalidateQueries({ queryKey: ['sigla-ranking'] });
            }}
          >
            <RefreshCw size={14} className={cn(ranking.isFetching && 'animate-spin')} /> Atualizar
          </Button>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={onlyCritical} onChange={(e) => setOnlyCritical(e.target.checked)} /> Somente siglas em atenção ou críticas
        </label>
        {ranking.isError && <ErrorBox error={ranking.error} />}
        {ranking.data && (
          <>
            <div className="text-xs text-muted">{rows.length} sigla(s) • gerado em {time(ranking.data.generatedAt)}</div>
            <div className="overflow-x-auto rounded-lg border border-line">
              <table className="w-full text-sm">
                <thead className="bg-soft text-left text-xs text-muted">
                  <tr>
                    <th className="px-4 py-2 font-medium">Sigla</th>
                    <th className="px-4 py-2 font-medium">Status</th>
                    <th className="px-4 py-2 font-medium">Motivo</th>
                    <th className="px-4 py-2 text-center font-medium">Incidentes abertos</th>
                    <th className="px-4 py-2 text-center font-medium">Disponibilidade (mês)</th>
                    <th className="px-4 py-2 font-medium">Cobertura</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.client} onClick={() => open(r.client)} className="cursor-pointer border-t border-line hover:bg-brand-50/60 dark:hover:bg-soft">
                      <td className="px-4 py-2 font-semibold">{r.client}</td>
                      <td className="px-4 py-2"><HealthBadge s={r.status} /></td>
                      <td className="px-4 py-2 text-xs text-muted">{r.reason}</td>
                      <td className="px-4 py-2 text-center">{r.openIncidents}</td>
                      <td className="px-4 py-2 text-center">{r.availabilityPct == null ? '—' : `${String(r.availabilityPct).replace('.', ',')}%`}</td>
                      <td className="px-4 py-2">
                        <div className="flex gap-1">
                          {(['servicenow', 'awx', 'dynatrace'] as const).map((k) => (
                            <span key={k} className={cn('rounded px-1.5 py-0.5 text-[10px]', r.coverage[k] ? 'bg-ok/10 text-ok' : 'bg-soft text-muted')}>
                              {k === 'servicenow' ? 'SNOW' : k === 'awx' ? 'AWX' : 'DT'} {r.coverage[k] ? 'ok' : 'vazio'}
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!rows.length && (
                    <tr><td colSpan={6} className="px-4 py-8 text-center text-muted">Nenhuma sigla em atenção ou crítica.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

function DashboardView({ d, onRefresh, refreshing }: { d: Dashboard; onRefresh: () => void; refreshing: boolean }) {
  return (
    <div className="space-y-4">
      <div className={cn('flex items-start justify-between gap-3 rounded-xl border p-4', BADGE[d.status])}>
        <div>
          <div className="flex items-center gap-2 text-lg font-bold text-fg">{d.client} <HealthBadge s={d.status} /></div>
          <div className="text-sm text-fg">{d.headline}</div>
          <div className="mt-1 text-xs text-muted">Gerado em {time(d.generatedAt)}</div>
        </div>
        <Button variant="outline" onClick={onRefresh} disabled={refreshing}>
          <RefreshCw size={14} className={cn(refreshing && 'animate-spin')} /> Atualizar
        </Button>
      </div>

      {d.actions.length > 0 && (
        <Card className="p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><AlertTriangle size={16} className="text-warn" /> Ações ({d.actions.length})</div>
          <ol className="space-y-2 text-sm">
            {d.actions.map((a, i) => (
              <li key={i} className="flex items-start gap-3">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-500 text-[11px] font-bold text-white">{i + 1}</span>
                <span className="flex-1">{a.text}</span>
                <span className={cn('shrink-0 rounded px-1.5 py-0.5 text-[11px]', a.priority === 1 ? 'bg-bad/10 text-bad' : a.priority === 2 ? 'bg-warn/10 text-warn' : 'bg-soft text-muted')}>
                  Prioridade {a.priority}
                </span>
              </li>
            ))}
          </ol>
        </Card>
      )}

      <div>
        <h3 className="mb-2 text-sm font-semibold">Saúde dos componentes ({d.components.length})</h3>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {d.components.map((c) => (
            <div key={c.id} className={cn('rounded-xl border border-l-4 border-line bg-card p-4', BORDER[c.status])}>
              <div className="flex items-start justify-between gap-2">
                <div className="font-semibold">{c.title}</div>
                <HealthBadge s={c.status} />
              </div>
              <p className="mt-1 text-xs text-muted">{c.summary}</p>
              {c.metrics.length > 0 && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  {c.metrics.slice(0, 6).map((m) => (
                    <div key={m.label} className="rounded-md bg-soft px-2 py-1.5">
                      <div className="truncate text-[11px] text-muted" title={m.label}>{m.label}</div>
                      <div className={cn('text-sm font-semibold', m.status === 'critical' && 'text-bad', m.status === 'attention' && 'text-warn')}>{m.value}</div>
                    </div>
                  ))}
                </div>
              )}
              <div className="mt-2 text-[10px] text-muted">Fonte: {c.source}</div>
            </div>
          ))}
        </div>
      </div>

      <Card className="p-4">
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><Bell size={16} className="text-brand-500" /> Alertas ativos no Dynatrace ({d.alerts.length})</div>
        {!d.alerts.length && <div className="text-sm text-muted">Nenhum alerta ativo (ou Dynatrace não configurado).</div>}
        <div className="space-y-2">
          {d.alerts.map((a) => (
            <div key={a.id} className="flex items-start justify-between gap-3 rounded-lg border border-line p-3 text-sm">
              <div>
                <div className="font-medium">{a.titulo}</div>
                <div className="text-xs text-muted">{a.status} • {a.severidade} • início {time(a.inicio)}</div>
                {a.causa_raiz && <div className="text-xs text-muted">Causa raiz: {a.causa_raiz}</div>}
              </div>
              <div className="flex flex-col items-end gap-1">
                <span className="rounded bg-soft px-2 py-0.5 text-xs">{a.id}</span>
                <Button variant="outline" disabled title="RCA será um agente separado; desativado por enquanto." className="px-2 py-1 text-xs">
                  <Sparkles size={12} /> Analisar RCA
                </Button>
              </div>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-muted">"Analisar RCA" fica desativado: o RCA será um agente separado consumido pelo Command Center via endpoint.</p>
      </Card>

      {d.openIncidents.length > 0 && (
        <Card className="p-4">
          <div className="mb-2 text-sm font-semibold">Incidentes abertos (top 15 por prioridade)</div>
          <div className="overflow-x-auto rounded-lg border border-line">
            <table className="w-full text-xs">
              <thead className="bg-soft text-left text-muted">
                <tr>{['Número', 'Prioridade', 'Descrição', 'Estado', 'Grupo', 'Aberto em'].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {d.openIncidents.map((i) => (
                  <tr key={i.numero} className="border-t border-line">
                    <td className="px-3 py-2 font-medium">{i.numero}</td>
                    <td className="whitespace-nowrap px-3 py-2">{i.prioridade}</td>
                    <td className="max-w-96 truncate px-3 py-2" title={i.descricao}>{i.descricao}</td>
                    <td className="px-3 py-2">{i.estado}</td>
                    <td className="whitespace-nowrap px-3 py-2">{i.grupo}</td>
                    <td className="whitespace-nowrap px-3 py-2">{i.aberto_em}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
