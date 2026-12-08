import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, Info, RefreshCw, XCircle, ExternalLink } from 'lucide-react';
import { Button, Card, ErrorBox, Modal, Select } from '../components/ui';
import { api, cn } from '../lib/utils';
import { useClients } from '../lib/clients';

type Status = 'green' | 'amber' | 'red' | 'none';
type DayState = 'ok' | 'impact' | 'estimated' | 'future';

interface MonthlyRow {
  client: string;
  offenders: string[];
  hours: string;
  operationalPct: number | null;
  impactPct: number | null;
  downtimeMin: number;
  incidents: number;
  status: Status;
  annualPct: number | null;
  annualStatus: Status;
  days: { day: number; state: DayState; downMin: number; opMin: number; incidents: number }[];
}
interface Monthly {
  year: number;
  month: number;
  thresholds: { green: number; amber: number };
  partialWeight: number;
  overallPct: number | null;
  overallStatus: Status;
  updatedAt: string;
  rows: MonthlyRow[];
}
interface Annual {
  year: number;
  months: number[];
  thresholds: { green: number; amber: number };
  partialWeight: number;
  updatedAt: string;
  rows: { client: string; months: { month: number; pct: number | null; status: Status }[]; annualPct: number | null; status: Status }[];
}
interface DayIncident {
  number: string;
  url: string;
  description: string;
  priority: string;
  group: string;
  offender: string;
  availability: 'total' | 'partial';
  start: string;
  end: string;
  durationMin: number;
  estimated: boolean;
  active: boolean;
}

const ROW_GRID = 'grid grid-cols-[minmax(180px,1.4fr)_1fr_1fr_110px_130px_120px_70px_110px] items-center gap-2';

const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

const pctText: Record<Status, string> = { green: 'text-ok', amber: 'text-warn', red: 'text-bad', none: 'text-muted' };
const fmtPct = (v: number | null) => (v == null ? '—' : `${v.toFixed(2).replace('.', ',')}%`);

export function minutes(min: number) {
  if (!min) return '0m';
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
}

function StatusIcon({ s }: { s: Status }) {
  if (s === 'green') return <CheckCircle2 size={18} className="mx-auto text-ok" />;
  if (s === 'amber') return <AlertTriangle size={18} className="mx-auto text-warn" />;
  if (s === 'red') return <XCircle size={18} className="mx-auto text-bad" />;
  return <span className="text-muted">—</span>;
}

const brt = (iso: string) => new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium' });

export function AvailabilityPage() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [tab, setTab] = useState<'monthly' | 'annual'>('monthly');
  const [day, setDay] = useState<{ client: string; day: number } | null>(null);
  const { param: clients } = useClients();
  const qc = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);

  const monthly = useQuery({
    queryKey: ['availability-monthly', year, month, clients],
    queryFn: () => api<Monthly>('/api/availability/monthly', { year, month, clients }),
    enabled: tab === 'monthly',
  });
  const annual = useQuery({
    queryKey: ['availability-annual', year, clients],
    queryFn: () => api<Annual>('/api/availability/annual', { year, clients }),
    enabled: tab === 'annual',
  });

  const refresh = async () => {
    setRefreshing(true);
    try {
      // Força o backend a reler o ServiceNow e depois recarrega as duas visões.
      await api(tab === 'monthly' ? '/api/availability/monthly' : '/api/availability/annual', { year, month, clients, refresh: 1 });
      await qc.invalidateQueries({ queryKey: ['availability-monthly'] });
      await qc.invalidateQueries({ queryKey: ['availability-annual'] });
    } finally {
      setRefreshing(false);
    }
  };

  const data = tab === 'monthly' ? monthly : annual;
  const th = data.data?.thresholds ?? { green: 99.5, amber: 97.5 };
  const pw = data.data?.partialWeight;
  const years = Array.from({ length: 5 }, (_, i) => now.getFullYear() - i);
  const maxMonth = year === now.getFullYear() ? now.getMonth() + 1 : 12;

  return (
    <div className="space-y-4">
      <Card className="space-y-4 p-5">
        <div>
          <p className="flex items-center gap-1.5 text-sm text-muted">
            Nível operacional mensal por cliente, com base nos incidentes do ServiceNow marcados com indisponibilidade (parcial ou total), dentro do horário de operação de cada cliente.
            <span title="Janela de impacto = u_unavailability_start_time → u_unavailability_end_time. Sem essas datas, usa abertura/resolução do incidente (dado estimado).">
              <Info size={14} className="text-brand-500" />
            </span>
          </p>
          <div className="mt-1 flex flex-wrap gap-4 text-xs">
            <span className="flex items-center gap-1 text-ok"><CheckCircle2 size={13} /> Verde: ≥{th.green}%</span>
            <span className="flex items-center gap-1 text-warn"><AlertTriangle size={13} /> Amarelo: ≥{th.amber}%</span>
            <span className="flex items-center gap-1 text-bad"><XCircle size={13} /> Vermelho: &lt;{th.amber}%</span>
            {pw != null && (
              <span className="text-muted" title="Indisponibilidade total conta 100% do tempo; a parcial conta este percentual. Configurável em backend/config/availability.json (partialWeight).">
                • Peso da indisponibilidade parcial: <b className="text-fg">{Math.round(pw * 100)}%</b> do tempo (total = 100%)
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {tab === 'monthly' && (
            <Select value={month} onChange={(e) => setMonth(Number(e.target.value))}>
              {MONTHS.slice(0, maxMonth).map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </Select>
          )}
          <Select
            value={year}
            onChange={(e) => {
              const y = Number(e.target.value);
              setYear(y);
              if (y === now.getFullYear() && month > now.getMonth() + 1) setMonth(now.getMonth() + 1);
            }}
          >
            {years.map((y) => <option key={y}>{y}</option>)}
          </Select>
          <span className="text-xs text-muted">
            Última atualização: {data.dataUpdatedAt ? new Date(data.dataUpdatedAt).toLocaleTimeString('pt-BR') : '—'}
          </span>
          <Button variant="outline" onClick={refresh} disabled={refreshing || data.isFetching}>
            <RefreshCw size={14} className={cn((refreshing || data.isFetching) && 'animate-spin')} /> Atualizar
          </Button>
        </div>

        <div className="inline-flex rounded-lg bg-soft p-1 text-sm">
          {(['monthly', 'annual'] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={cn('rounded-md px-3 py-1.5', tab === t ? 'bg-card font-medium shadow-sm' : 'text-muted hover:text-fg')}>
              {t === 'monthly' ? 'Mapa Mensal' : 'Visão Anual'}
            </button>
          ))}
        </div>

        {data.isError && <ErrorBox error={data.error} />}
        {data.isLoading && <div className="h-40 animate-pulse rounded-xl bg-soft" />}

        {tab === 'monthly' && monthly.data && <MonthlyView data={monthly.data} onDay={(client, d) => setDay({ client, day: d })} />}
        {tab === 'annual' && annual.data && <AnnualView data={annual.data} />}
      </Card>

      <DayModal year={year} month={month} sel={day} onClose={() => setDay(null)} />
    </div>
  );
}

function MonthlyView({ data, onDay }: { data: Monthly; onDay: (client: string, day: number) => void }) {
  const overall = data.overallPct ?? 100;
  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-soft p-4">
        <div className="flex items-center justify-between text-sm font-semibold">
          <span>Operacional Geral do Período</span>
          <span className={pctText[data.overallStatus]}>{fmtPct(data.overallPct)}</span>
        </div>
        <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-line">
          <div className={cn('h-full rounded-full', data.overallStatus === 'red' ? 'bg-bad' : data.overallStatus === 'amber' ? 'bg-warn' : 'bg-ok')} style={{ width: `${overall}%` }} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4 text-xs text-muted">
        <span>Operacional diário no mês:</span>
        <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full bg-ok" /> Operacional</span>
        <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full bg-bad" /> Impacto no serviço</span>
        <span className="flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full bg-warn" /> Dado estimado (fallback)</span>
        <span>A parte colorida é proporcional ao tempo indisponível no dia. Clique em uma barra para ver os incidentes.</span>
      </div>

      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full text-sm">
          <thead className="bg-soft text-left text-xs text-muted">
            <tr>
              <th colSpan={8} className="px-4 py-3 font-medium">
                <div className={ROW_GRID}>
                  <span>Cliente</span>
                  <span>IC Ofensor</span>
                  <span>Horário Operação</span>
                  <span className="text-center">Operacional</span>
                  <span className="text-center">Impacto no Serviço</span>
                  <span className="text-center" title="Tempo ponderado: parcial conta pelo peso configurado">Tempo Indisponível</span>
                  <span className="text-center">Status</span>
                  <span className="text-center">Média Anual</span>
                </div>
              </th>
            </tr>
          </thead>
          <tbody>
            {data.rows.length === 0 && (
              <tr><td colSpan={8} className="px-4 py-10 text-center text-muted">Nenhum cliente selecionado com dados.</td></tr>
            )}
            {data.rows.map((r) => (
              <tr key={r.client} className="border-t border-line align-top">
                <td className="px-4 py-3" colSpan={8}>
                  <div className={ROW_GRID}>
                    <div>
                      <div className="font-semibold">{r.client}</div>
                      <div className="text-xs text-muted">{r.incidents} incidente(s) no mês</div>
                    </div>
                    <div className="truncate text-xs text-muted" title={r.offenders.join(', ')}>{r.offenders.join(', ') || '—'}</div>
                    <div className="text-xs text-muted">{r.hours}</div>
                    <div className={cn('text-center font-semibold', pctText[r.status])}>{fmtPct(r.operationalPct)}</div>
                    <div className="text-center">
                      <span className="rounded-full border border-line px-2 py-0.5 text-xs">{fmtPct(r.impactPct)}</span>
                    </div>
                    <div className="text-center font-medium">{minutes(r.downtimeMin)}</div>
                    <div className="text-center"><StatusIcon s={r.status} /></div>
                    <div className={cn('text-center font-semibold', pctText[r.annualStatus])}>{fmtPct(r.annualPct)}</div>
                  </div>
                  <div className="mt-2 flex gap-[3px]">
                    {r.days.map((d) => {
                      // Parte vermelha (ou laranja, se estimada) proporcional ao tempo indisponível
                      // dentro do horário de operação do dia; o restante fica verde. Mínimo de 2px para aparecer.
                      const frac = d.opMin > 0 ? Math.min(1, d.downMin / d.opMin) : d.downMin > 0 ? 1 : 0;
                      const pctOfDay = d.opMin > 0 ? (100 * d.downMin) / d.opMin : 0;
                      return (
                        <button
                          key={d.day}
                          disabled={d.state === 'future'}
                          onClick={() => onDay(r.client, d.day)}
                          title={
                            d.state === 'future'
                              ? `Dia ${d.day}`
                              : `Dia ${d.day}: ${d.downMin ? `${minutes(d.downMin)} indisponível (${pctOfDay.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% do dia operacional)` : 'operacional'} • ${d.incidents} incidente(s)`
                          }
                          className={cn(
                            'relative flex h-6 w-full max-w-4 flex-col justify-end overflow-hidden rounded-sm transition hover:scale-y-110',
                            d.state === 'future' ? 'cursor-default bg-line hover:scale-y-100' : 'bg-ok/80',
                          )}
                        >
                          {frac > 0 && (
                            <span
                              className={cn('block w-full', d.state === 'estimated' ? 'bg-warn' : 'bg-bad')}
                              style={{ height: `max(2px, ${frac * 100}%)` }}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function AnnualView({ data }: { data: Annual }) {
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">
        Disponibilidade mês a mês de {data.year}. <b>Média Anual</b> é a disponibilidade acumulada ponderada pelo tempo de operação de todos os meses exibidos.
      </p>
      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full text-sm">
          <thead className="bg-soft text-xs text-muted">
            <tr>
              <th className="px-4 py-3 text-left font-medium">Cliente</th>
              {data.months.map((m) => <th key={m} className="px-3 py-3 text-center font-medium">{MONTHS[m - 1].slice(0, 3)}/{data.year}</th>)}
              <th className="px-4 py-3 text-center font-medium">Média Anual</th>
              <th className="px-4 py-3 text-center font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r) => (
              <tr key={r.client} className="border-t border-line">
                <td className="px-4 py-3 font-semibold">{r.client}</td>
                {r.months.map((m) => <td key={m.month} className={cn('px-3 py-3 text-center', pctText[m.status])}>{fmtPct(m.pct)}</td>)}
                <td className={cn('px-4 py-3 text-center font-bold', pctText[r.status])}>{fmtPct(r.annualPct)}</td>
                <td className="px-4 py-3 text-center"><StatusIcon s={r.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DayModal({ year, month, sel, onClose }: { year: number; month: number; sel: { client: string; day: number } | null; onClose: () => void }) {
  const q = useQuery({
    queryKey: ['availability-day', year, month, sel?.day, sel?.client],
    queryFn: () => api<DayIncident[]>('/api/availability/day', { year, month, day: sel!.day, client: sel!.client }),
    enabled: Boolean(sel),
  });
  const dd = sel ? `${String(sel.day).padStart(2, '0')}/${String(month).padStart(2, '0')}` : '';
  return (
    <Modal
      open={Boolean(sel)}
      onClose={onClose}
      title={`Incidentes de ${sel?.client ?? ''} (${dd})`}
      subtitle="Número, início e fim do impacto e duração dos incidentes com indisponibilidade no dia selecionado."
    >
      {q.isLoading && <div className="text-sm text-muted">Carregando…</div>}
      {q.isError && <ErrorBox error={q.error} />}
      {q.data?.length === 0 && <div className="text-sm text-muted">Nenhum incidente com indisponibilidade neste dia.</div>}
      <div className="space-y-3">
        {q.data?.map((i) => (
          <div key={i.number} className="rounded-lg border border-line p-4 text-sm">
            <div className="flex items-center justify-between gap-2">
              <a href={i.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-brand-600 hover:underline dark:text-brand-300">
                {i.number} <ExternalLink size={12} />
              </a>
              <span className="rounded-md bg-soft px-2 py-0.5 text-xs font-medium">{minutes(i.durationMin)}</span>
            </div>
            <div className="mt-1 font-medium">[{i.priority}] {i.description}</div>
            <div className="mt-2 grid grid-cols-1 gap-1 text-xs text-muted sm:grid-cols-2">
              <span>Tipo: <b className={i.availability === 'total' ? 'text-bad' : 'text-warn'}>{i.availability === 'total' ? 'Indisponibilidade total' : 'Indisponibilidade parcial'}</b></span>
              <span>Ofensor: {i.offender}</span>
              <span>Grupo: {i.group || '—'}</span>
              <span>{i.active ? 'Incidente ainda aberto' : ''}</span>
              <span>Início do impacto: {brt(i.start)}</span>
              <span>Fim do impacto: {brt(i.end)}</span>
            </div>
            {i.estimated && (
              <div className="mt-2 rounded-md bg-warn/10 px-2 py-1 text-xs text-warn">
                Dado estimado: faltou início ou fim da indisponibilidade no ServiceNow; foi usada a abertura/resolução do incidente.
              </div>
            )}
          </div>
        ))}
      </div>
    </Modal>
  );
}
