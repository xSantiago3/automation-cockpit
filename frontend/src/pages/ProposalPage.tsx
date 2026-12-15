import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { AlertOctagon, AlertTriangle, ArrowRight, Bot, CheckCircle2, ChevronRight, Clock, ExternalLink, Info, RefreshCw, Search, Sparkles } from 'lucide-react';
import { Card, ErrorBox, Select } from '../components/ui';
import { api, cn } from '../lib/utils';
import { fmtMs, nf } from '../lib/journey';
import { FixAdvice, type Fix } from '../components/proposal/FixAdvice';

type Severity = 'critical' | 'warning' | 'info' | 'ok';
interface Finding {
  severity: Severity;
  text: string;
  at?: string;
}
interface Stage {
  name: string;
  status: string;
  position: string;
  startedAt: string | null;
  endedAt: string | null;
  mandatory: boolean;
}
interface Line {
  at: string;
  until: string;
  count: number;
  macro: string;
  step: string;
  kind: 'error' | 'advance' | 'milestone';
  code: number | null;
  detail: string;
}
interface RelatedIncident {
  number: string;
  url: string;
  description: string;
  state: string;
  client: string;
  openedAt: string;
  resolvedAt: string | null;
  automated: boolean;
}
interface RobotNote {
  robot: string;
  action: string | null;
  status: string;
  text: string;
  at: string;
}
type Result =
  | {
      found: true;
      proposta: string;
      tenant: string;
      client: string;
      dynatraceUrl: string;
      status: { code: string; label: string } | null;
      current: { group: string; stage: string; status: string; since: string | null; checkedAt: string; source: 'workflow' | 'journey' } | null;
      map: { id: number; name: string; color: string; date: string | null; stages: Stage[] }[] | null;
      macros: { name: string; first: string; last: string; errors: number; events: number }[];
      findings: Finding[];
      main: Finding | null;
      fix: Fix | null;
      timeline: Line[];
      stats: { events: number; polling: number; errors: number; first: string | null; lastActivity: string | null; truncated: boolean };
      incidents: RelatedIncident[];
      notes: RobotNote[];
    }
  | { found: false; proposta: string; message: string; incidents: RelatedIncident[]; notes: RobotNote[] };

/** Clientes com jornada de proposta publicada no Dynatrace (ajuste para os seus). */
const CLIENTS = ['Cliente A', 'Cliente B', 'Cliente C'];

const brt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '—');

const SEV: Record<Severity, { icon: typeof Info; cls: string; label: string }> = {
  critical: { icon: AlertOctagon, cls: 'text-bad', label: 'Crítico' },
  warning: { icon: AlertTriangle, cls: 'text-warn', label: 'Atenção' },
  info: { icon: Info, cls: 'text-muted', label: 'Info' },
  ok: { icon: CheckCircle2, cls: 'text-ok', label: 'OK' },
};

const SEMAPHORE: Record<string, { dot: string; label: string }> = {
  GREEN: { dot: 'bg-ok', label: 'No prazo' },
  YELLOW: { dot: 'bg-warn', label: 'Atenção' },
  RED: { dot: 'bg-bad', label: 'Atrasado' },
};

export function ProposalPage() {
  const [params, setParams] = useSearchParams();
  const p = params.get('p') ?? '';
  const client = params.get('client') ?? '';
  const [text, setText] = useState(p);
  const [cli, setCli] = useState(client);
  const [force, setForce] = useState(0);
  useEffect(() => setText(p), [p]);
  useEffect(() => setCli(client), [client]);

  const submit = () => {
    const n = text.replace(/\D/g, '');
    if (n.length < 6) return;
    setParams((sp) => {
      sp.set('p', n);
      if (cli) sp.set('client', cli);
      else sp.delete('client');
      return sp;
    });
  };

  const q = useQuery({
    queryKey: ['proposal', p, client, force],
    queryFn: () => api<Result>(`/api/proposal/${p}`, { client: client || undefined, refresh: force ? '1' : undefined }),
    enabled: /^\d{6,12}$/.test(p),
    retry: false,
  });

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold">Onde está a proposta?</h2>
        <p className="text-sm text-muted">Fase atual no workflow, mapa de fases, erros da jornada (Dynatrace) e incidentes do ServiceNow sobre a proposta.</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <div className="flex min-w-72 flex-1 items-center gap-3 rounded-xl border border-line bg-card px-4 py-2.5 focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-200 dark:focus-within:ring-brand-900">
          <Search size={18} className="shrink-0 text-muted" />
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            inputMode="numeric"
            placeholder={import.meta.env.MODE==='lab'?'Proposta de exemplo: 1001042':'Número da proposta (ex.: 123456789)'}
            className="flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-muted"
          />
        </div>
        <Select value={cli} onChange={(e) => setCli(e.target.value)} className="h-auto">
          <option value="">Todos os clientes</option>
          {CLIENTS.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </Select>
        <button onClick={submit} className="flex items-center gap-1 rounded-xl bg-brand-500 px-4 text-sm font-medium text-white hover:bg-brand-600">
          Consultar <ArrowRight size={14} />
        </button>
      </div>

      {!p && (
        <Card className="p-8 text-center text-sm text-muted">
          Digite o número de uma proposta. Funciona para os clientes que publicam a jornada no Dynatrace (com o mapa de fases quando o workflow também publica).
        </Card>
      )}
      {q.isLoading && (
        <Card className="flex items-center gap-3 p-6 text-sm text-muted">
          <RefreshCw size={16} className="animate-spin text-brand-500" /> Consultando a jornada da proposta {p} no Dynatrace e no ServiceNow…
        </Card>
      )}
      {q.isError && <ErrorBox error={q.error} />}
      {q.data && !q.data.found && (
        <>
          <Card className="p-5 text-sm">{q.data.message}</Card>
          <Related incidents={q.data.incidents} notes={q.data.notes} />
        </>
      )}
      {q.data?.found && <Found r={q.data} onRefresh={() => setForce((n) => n + 1)} refreshing={q.isFetching} />}
    </div>
  );
}

function Found({ r, onRefresh, refreshing }: { r: Extract<Result, { found: true }>; onRefresh: () => void; refreshing: boolean }) {
  const main = r.main;
  const sev = main ? SEV[main.severity] : SEV.ok;
  const sinceMs = r.current?.since ? Date.now() - Date.parse(r.current.since) : null;
  return (
    <>
      {/* Situação */}
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <span>Proposta</span>
              <span className="font-mono text-base font-semibold text-fg">{r.proposta}</span>
              <span>· {r.client}</span>
              {r.status?.label && <span className="rounded-full border border-line px-2 py-0.5 font-medium text-fg">{r.status.label}</span>}
            </div>
            {r.current ? (
              <div className="mt-2 flex flex-wrap items-baseline gap-x-2 text-xl font-semibold">
                {r.current.group && r.current.group !== r.current.stage && (
                  <>
                    <span className="text-muted">{r.current.group}</span>
                    <ChevronRight size={16} className="self-center text-muted" />
                  </>
                )}
                <span>{r.current.stage}</span>
              </div>
            ) : (
              <div className="mt-2 text-xl font-semibold text-muted">Fase não identificada</div>
            )}
            <div className="mt-1 text-xs text-muted">
              {r.current?.source === 'workflow' ? 'Fase lida do workflow' : 'Última etapa registrada na jornada'} em {brt(r.current?.checkedAt)} · última atividade {brt(r.stats.lastActivity)}
            </div>
          </div>
          <div className="text-right">
            {sinceMs != null && (
              <>
                <div className="text-xs text-muted">nesta fase há</div>
                <div className={cn('text-2xl font-semibold tabular-nums', main?.severity === 'critical' ? 'text-bad' : main?.severity === 'warning' ? 'text-warn' : 'text-fg')}>{fmtMs(sinceMs)}</div>
              </>
            )}
            <div className="mt-2 flex justify-end gap-2">
              <a href={r.dynatraceUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs text-muted hover:text-fg">
                Dynatrace <ExternalLink size={12} />
              </a>
              <button onClick={onRefresh} className="flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs text-muted hover:text-fg">
                <RefreshCw size={12} className={cn(refreshing && 'animate-spin')} /> Atualizar
              </button>
            </div>
          </div>
        </div>

        {main && main.severity !== 'ok' && main.severity !== 'info' && (
          <div className={cn('mt-4 flex items-start gap-2 rounded-lg border p-3 text-sm', main.severity === 'critical' ? 'border-bad/30 bg-bad/5' : 'border-warn/30 bg-warn/5')}>
            <sev.icon size={16} className={cn('mt-0.5 shrink-0', sev.cls)} />
            <div>
              <span className="font-medium">Motivo principal: </span>
              {main.text}
            </div>
          </div>
        )}
      </Card>

      {/* Como destravar */}
      <FixAdvice fix={r.fix} stage={r.current?.stage} />

      {/* Mapa de fases */}
      <PhaseMap r={r} />

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="space-y-5 xl:col-span-2">
          <Card className="p-5">
            <h3 className="font-semibold">Por que está parada</h3>
            <p className="text-xs text-muted">Achados automáticos a partir da jornada e do workflow.</p>
            <ul className="mt-3 space-y-2">
              {r.findings.map((f, i) => {
                const s = SEV[f.severity];
                return (
                  <li key={i} className="flex items-start gap-2.5 text-sm">
                    <s.icon size={16} className={cn('mt-0.5 shrink-0', s.cls)} />
                    <span className="flex-1">{f.text}</span>
                    {f.at && <span className="shrink-0 text-xs text-muted">{brt(f.at)}</span>}
                  </li>
                );
              })}
            </ul>
          </Card>
          <Timeline r={r} />
        </div>
        <div className="space-y-5">
          <Related incidents={r.incidents} notes={r.notes} />
          <Card className="p-5 text-xs text-muted">
            <div className="mb-2 font-semibold text-fg">Sobre os dados</div>
            <ul className="space-y-1">
              <li>{nf(r.stats.events)} eventos de jornada em 30 dias, desde {brt(r.stats.first)}.</li>
              <li>{nf(r.stats.polling)} são consultas de tela (fora da linha do tempo).</li>
              <li>{nf(r.stats.errors)} eventos com erro.</li>
              <li>Fonte: Dynatrace (tenant {r.tenant}) e ServiceNow.</li>
              {r.stats.truncated && <li className="text-warn">Mostrando os 1.000 eventos mais recentes.</li>}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}

function PhaseMap({ r }: { r: Extract<Result, { found: true }> }) {
  if (r.map?.length) {
    const currentGroup = r.current?.group;
    return (
      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-semibold">Mapa de fases</h3>
          <div className="flex gap-3 text-xs text-muted">
            {Object.entries(SEMAPHORE).map(([k, v]) => (
              <span key={k} className="flex items-center gap-1.5">
                <i className={cn('h-2 w-2 rounded-full', v.dot)} /> {v.label}
              </span>
            ))}
          </div>
        </div>
        <div className="grid gap-2 md:grid-cols-5">
          {r.map.map((g) => {
            const sem = SEMAPHORE[g.color] ?? { dot: 'bg-line', label: g.color };
            const isCur = g.name === currentGroup;
            return (
              <div key={g.id} className={cn('rounded-lg border p-3', isCur ? 'border-brand-500 ring-2 ring-brand-200 dark:ring-brand-900' : 'border-line')}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold">{g.name}</span>
                  <span className="flex items-center gap-1 text-[11px] text-muted" title={sem.label}>
                    <i className={cn('h-2.5 w-2.5 rounded-full', sem.dot)} /> {sem.label}
                  </span>
                </div>
                {isCur && <div className="mt-1 text-[11px] font-medium text-brand-600 dark:text-brand-300">fase atual: {r.current?.stage}</div>}
                <ul className="mt-2 space-y-1.5">
                  {g.stages.map((s, i) => (
                    <li key={i} className="text-[11px]">
                      <div className="font-medium">{s.name}</div>
                      <div className="text-muted">
                        {s.status === 'CLOSED' ? 'concluída' : s.status.toLowerCase()} · {s.position.toLowerCase()}
                        {s.startedAt && s.endedAt && <> · {fmtMs(Date.parse(s.endedAt) - Date.parse(s.startedAt))}</>}
                      </div>
                    </li>
                  ))}
                  {!g.stages.length && <li className="text-[11px] text-muted">{g.date ? `concluído em ${brt(g.date)}` : 'sem etapas registradas'}</li>}
                </ul>
              </div>
            );
          })}
        </div>
      </Card>
    );
  }
  if (!r.macros.length) return null;
  return (
    <Card className="p-5">
      <h3 className="mb-3 font-semibold">Macrofases da jornada</h3>
      <div className="flex flex-wrap items-stretch gap-2">
        {r.macros.map((m, i) => (
          <div key={m.name} className="flex items-center gap-2">
            <div className={cn('rounded-lg border p-3', m.name === r.current?.group ? 'border-brand-500 ring-2 ring-brand-200 dark:ring-brand-900' : 'border-line')}>
              <div className="text-sm font-semibold">{m.name}</div>
              <div className="text-[11px] text-muted">
                {nf(m.events)} eventos · {m.errors ? <span className="text-bad">{nf(m.errors)} com erro</span> : 'sem erros'}
              </div>
              <div className="text-[11px] text-muted">{brt(m.first)} → {brt(m.last)}</div>
            </div>
            {i < r.macros.length - 1 && <ChevronRight size={16} className="text-muted" />}
          </div>
        ))}
      </div>
    </Card>
  );
}

function Timeline({ r }: { r: Extract<Result, { found: true }> }) {
  const [all, setAll] = useState(false);
  const lines = all ? r.timeline : r.timeline.slice(0, 25);
  const dot = { error: 'bg-bad', advance: 'bg-ok', milestone: 'bg-line' } as const;
  return (
    <Card className="p-5">
      <h3 className="font-semibold">Linha do tempo da jornada</h3>
      <p className="text-xs text-muted">Mais recente primeiro. Eventos iguais em sequência aparecem agrupados (×N).</p>
      <ol className="relative mt-4 space-y-0">
        {lines.map((l, i) => (
          <li key={i} className="relative flex gap-3 pb-3">
            {i < lines.length - 1 && <span className="absolute left-[5px] top-4 bottom-0 w-px bg-line" />}
            <span className={cn('relative z-10 mt-1.5 h-[11px] w-[11px] shrink-0 rounded-full border-2 border-card', dot[l.kind])} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2 text-sm">
                <span className={cn('font-medium', l.kind === 'error' && 'text-bad')}>{l.step}</span>
                {l.count > 1 && <span className="text-xs text-muted">×{nf(l.count)}</span>}
                {l.code != null && <span className={cn('rounded px-1 font-mono text-[10px]', l.code >= 400 ? 'bg-bad/10 text-bad' : 'bg-soft text-muted')}>{l.code}</span>}
                <span className="text-xs text-muted">{l.macro}</span>
              </div>
              {l.detail && <div className="text-xs text-muted">{l.detail}</div>}
            </div>
            <div className="shrink-0 text-right text-[11px] tabular-nums text-muted">
              <div>{brt(l.at)}</div>
              {l.count > 1 && l.until !== l.at && <div>até {new Date(l.until).toLocaleTimeString('pt-BR', { timeStyle: 'short' })}</div>}
            </div>
          </li>
        ))}
      </ol>
      {r.timeline.length > 25 && (
        <button onClick={() => setAll((a) => !a)} className="mt-1 text-xs text-brand-600 hover:underline dark:text-brand-300">
          {all ? 'mostrar menos' : `mostrar todas as ${r.timeline.length} linhas`}
        </button>
      )}
    </Card>
  );
}

function Related({ incidents, notes }: { incidents: RelatedIncident[]; notes: RobotNote[] }) {
  return (
    <Card className="p-5">
      <h3 className="font-semibold">No ServiceNow</h3>
      <p className="text-xs text-muted">Incidentes e notas de robô que citam a proposta (180 dias).</p>
      {!incidents.length && !notes.length && <div className="mt-3 text-sm text-muted">Nada encontrado.</div>}
      <ul className="mt-3 divide-y divide-line">
        {incidents.map((i) => (
          <li key={i.number} className="py-2.5 text-xs">
            <div className="flex items-center gap-2">
              <a href={i.url} target="_blank" rel="noreferrer" className="font-mono text-sm font-medium text-brand-600 hover:underline dark:text-brand-300">
                {i.number}
              </a>
              <span className="rounded border border-line px-1.5 text-[10px]">{i.state}</span>
              {i.automated && <Bot size={12} className="text-brand-500" />}
              <Link to={`/automation-work?inc=${i.number}`} className="ml-auto flex items-center gap-1 text-muted hover:text-brand-600">
                <Sparkles size={11} /> ver fluxo
              </Link>
            </div>
            <div className="mt-0.5 truncate text-muted" title={i.description}>{i.description}</div>
            <div className="text-[11px] text-muted">aberto {brt(i.openedAt)}{i.resolvedAt && ` · resolvido ${brt(i.resolvedAt)}`}</div>
          </li>
        ))}
        {notes.map((n, k) => (
          <li key={k} className="py-2.5 text-xs">
            <div className="flex items-center gap-1.5 font-medium">
              <Bot size={12} className="text-brand-500" /> {n.robot}
              {n.action && <span className="text-muted">· {n.action}</span>}
              <span className="ml-auto flex items-center gap-1 text-[11px] font-normal text-muted"><Clock size={10} /> {brt(n.at)}</span>
            </div>
            <div className="mt-0.5 line-clamp-3 text-muted">{n.text}</div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
