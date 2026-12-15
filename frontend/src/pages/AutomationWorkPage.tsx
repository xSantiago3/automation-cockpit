import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, ArrowRight, Bot, CircleCheck, Clock, RefreshCw, Search, Ticket, Zap } from 'lucide-react';
import { silentLabel, useRobotsHealth, type RobotsHealth } from '../components/layout/RobotAlert';
import { Card, ErrorBox, Modal } from '../components/ui';
import { ChartCard, Legend, useChartColors } from '../components/charts';
import { IncidentJourney } from '../components/journey/IncidentJourney';
import { useClients } from '../lib/clients';
import { api, cn } from '../lib/utils';
import { STATUS_LABEL, ago, iconOf, nf, stageKey, stageVar, useCountUp, type SearchHit, type Showcase } from '../lib/journey';

const english = import.meta.env.MODE === 'lab' && new URLSearchParams(window.location.search).get('lang') === 'en';
const PERIODS = [7, 30, 90] as const;

export function AutomationWorkPage() {
  const { param: clients } = useClients();
  const [days, setDays] = useState<number>(30);
  const [force, setForce] = useState(0);
  const [params, setParams] = useSearchParams();
  const inc = params.get('inc');
  const open = (n: string) => setParams((p) => { p.set('inc', n.toUpperCase()); return p; });
  const close = () => setParams((p) => { p.delete('inc'); return p; });

  const q = useQuery({
    queryKey: ['showcase', days, clients, force],
    queryFn: () => api<Showcase>('/api/journey/showcase', { days, clients, refresh: force ? '1' : undefined }),
  });

  const health = useRobotsHealth();

  return (
    <div className="space-y-6">
      <StalledBanner health={health.data} />
      <Hero data={q.data} loading={q.isLoading} days={days} setDays={setDays} onOpen={open} onRefresh={() => setForce((n) => n + 1)} refreshing={q.isFetching} activeNow={health.data ? health.data.robots.length - health.data.stalled : null} />
      {q.isError && <ErrorBox error={q.error} />}
      {q.data && (
        <>
          {q.data.truncated && <div className="rounded-lg border border-warn/40 bg-warn/10 p-3 text-xs">Período com mais de 20 mil ações: os números mostram as primeiras 20 mil.</div>}
          <div className="grid gap-6 xl:grid-cols-3">
            <div className="space-y-6 xl:col-span-2">
              <DailyChart data={q.data} />
              <RobotRanking data={q.data} health={health.data} />
            </div>
            <div className="space-y-6">
              <Highlights data={q.data} onOpen={open} />
              <Feed data={q.data} onOpen={open} />
              <TopClients data={q.data} />
            </div>
          </div>
        </>
      )}

      <Modal open={Boolean(inc)} onClose={close} wide title="Fluxo do incidente" subtitle="Cada etapa registrada no ServiceNow: robôs, pessoas e mudanças de estado">
        {inc && <IncidentJourney number={inc} />}
      </Modal>
    </div>
  );
}

/* ------------------------------------------------------------------ hero */

function Hero({ data, loading, days, setDays, onOpen, onRefresh, refreshing, activeNow }: { data?: Showcase; loading: boolean; days: number; setDays: (d: number) => void; onOpen: (n: string) => void; onRefresh: () => void; refreshing: boolean; activeNow?: number | null }) {
  const k = data?.kpis;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold">{english ? `Last ${days} days` : `Últimos ${days} dias`}</h2>
          <p className="text-sm text-muted">{english ? 'Automated triage, investigation, diagnostics and recovery for ServiceNow incidents.' : 'Triagens, consultas, diagnósticos e resoluções feitas pelos robôs nos incidentes do ServiceNow.'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-line bg-card p-0.5">
            {PERIODS.map((p) => (
              <button key={p} onClick={() => setDays(p)} className={cn('rounded-md px-3 py-1 text-sm transition-colors', p === days ? 'bg-soft font-medium text-fg' : 'text-muted hover:text-fg')}>
                {p} {english ? 'days' : 'dias'}
              </button>
            ))}
          </div>
          {import.meta.env.MODE === 'lab' && <Link className="flex items-center gap-1.5 rounded-lg bg-brand-500 px-3 py-2 text-sm font-medium text-white hover:bg-brand-600" to="/simulation"><Zap size={15}/>{english ? 'Simulate outage' : 'Simular incidente'}</Link>}
          <button onClick={onRefresh} className="rounded-lg border border-line bg-card p-2 text-muted hover:text-fg" title="Atualizar">
            <RefreshCw size={14} className={cn(refreshing && 'animate-spin')} />
          </button>
        </div>
      </div>

      <SearchBox onOpen={onOpen} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5 max-lg:[&>*:last-child]:col-span-2">
        <Kpi icon={Zap} label={english ? 'Actions completed' : 'Ações executadas'} value={k?.actions} sub={k ? `${nf(k.perDay, 1)} ${english ? 'per day' : 'por dia'}` : ''} loading={loading} />
        <Kpi icon={Ticket} label={english ? 'Incidents handled' : 'Incidentes atendidos'} value={k?.incidents} loading={loading} />
        <Kpi icon={CircleCheck} label={english ? 'Automatically resolved' : 'Resolvidos pela automação'} value={k?.resolvedByAutomation} loading={loading} />
        <Kpi icon={Bot} label={english ? 'Active bots' : 'Robôs no período'} value={k?.robots} sub={activeNow != null ? `${activeNow} ${english ? 'active now' : 'ativos agora'}` : ''} loading={loading} />
        <Kpi icon={Clock} label={english ? 'Hours saved' : 'Horas economizadas'} value={k?.hoursSaved} sub={english ? 'estimated · effective actions' : 'estimativa · ações com resultado'} loading={loading} accent />
      </div>
    </div>
  );
}

function Kpi({ icon: Icon, label, value, sub, decimals = 0, loading, accent }: { icon: typeof Bot; label: string; value?: number; sub?: string; decimals?: number; loading: boolean; accent?: boolean }) {
  const v = useCountUp(value ?? 0);
  return (
    <Card className="p-4">
      <div className="flex items-center gap-1.5 text-xs text-muted">
        <Icon size={13} className={accent ? 'text-brand-500' : ''} /> {label}
      </div>
      <div className={cn('mt-1.5 text-2xl font-semibold tabular-nums', accent && 'text-brand-600 dark:text-brand-300')}>
        {loading ? <span className="inline-block h-7 w-16 animate-pulse rounded bg-soft" /> : nf(v, decimals)}
      </div>
      <div className="h-4 text-[11px] text-muted">{sub}</div>
    </Card>
  );
}

function SearchBox({ onOpen }: { onOpen: (n: string) => void }) {
  const [text, setText] = useState('');
  const [debounced, setDebounced] = useState('');
  const [focus, setFocus] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);
  const q = useQuery({ queryKey: ['journey-search', debounced], queryFn: () => api<SearchHit[]>('/api/journey/search', { q: debounced }), enabled: debounced.length >= 3 });
  const go = (n?: string) => {
    const target = n ?? (/^INC\d{5,}$/i.test(text.trim()) ? text.trim() : q.data?.[0]?.number);
    if (!target) return;
    setFocus(false);
    onOpen(target);
  };
  const show = focus && debounced.length >= 3;

  return (
    <div ref={box} className="relative" onBlur={(e) => !box.current?.contains(e.relatedTarget as Node) && setFocus(false)}>
      <div className="flex items-center gap-3 rounded-xl border border-line bg-card px-4 py-2.5 transition focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-200 dark:focus-within:ring-brand-900">
        <Search size={18} className="shrink-0 text-muted" />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => setFocus(true)}
          onKeyDown={(e) => e.key === 'Enter' && go()}
          placeholder={english ? 'Search by incident ID or description' : 'Buscar incidente por número ou descrição para ver o fluxo'}
          className="min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-muted"
        />
        <button onClick={() => go()} className="flex items-center gap-1 rounded-lg bg-brand-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-600">
          {english ? 'View flow' : 'Ver fluxo'} <ArrowRight size={14} />
        </button>
      </div>
      {show && (
        <div className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-xl border border-line bg-card text-fg shadow-lg">
          {q.isFetching && <div className="p-3 text-sm text-muted">Buscando…</div>}
          {q.data && !q.data.length && !q.isFetching && <div className="p-3 text-sm text-muted">Nenhum incidente encontrado nos últimos 12 meses.</div>}
          {q.data?.map((h) => (
            <button key={h.number} onMouseDown={(e) => e.preventDefault()} onClick={() => go(h.number)} className="flex w-full items-center gap-3 border-t border-line px-4 py-2.5 text-left first:border-t-0 hover:bg-soft">
              <span className="font-mono text-sm font-medium text-brand-600 dark:text-brand-300">{h.number}</span>
              <span className="min-w-0 flex-1 truncate text-sm">{h.description}</span>
              <span className="shrink-0 text-xs text-muted">{h.client}</span>
              {h.automated && <Bot size={14} className="shrink-0 text-brand-500" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- gráficos */

function DailyChart({ data }: { data: Showcase }) {
  const c = useChartColors();
  const [hidden, setHidden] = useState<string[]>([]);
  const rows = useMemo(() => data.series.map((r) => ({ ...r, label: String(r.day).slice(8, 10) + '/' + String(r.day).slice(5, 7) })), [data.series]);
  const stages = data.stages.filter((s) => !hidden.includes(s));
  return (
    <ChartCard title={english ? 'Daily bot activity' : 'Ações dos robôs por dia'} subtitle={english ? 'Grouped by stage · click a legend to filter' : 'Empilhado por estágio do atendimento · clique na legenda para isolar'} info="Cada ação é uma work note com a tag dos robôs (ROBOT_NOTE_TAG, padrão '[Automation]') registrada no incidente.">
      <div className="mb-2 flex flex-wrap justify-end gap-2 text-xs">
        {data.stages.map((s) => (
          <button key={s} onClick={() => setHidden((h) => (h.includes(s) ? h.filter((x) => x !== s) : [...h, s]))} className={cn('flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-muted hover:bg-soft', hidden.includes(s) && 'opacity-40')}>
            <i className="h-2.5 w-2.5 rounded-sm" style={{ background: stageVar(s) }} /> {s}
          </button>
        ))}
      </div>
      <div className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ top: 4, right: 8, left: -12, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke={c.grid} />
            <XAxis dataKey="label" {...c.axis} interval="preserveStartEnd" minTickGap={16} />
            <YAxis {...c.axis} allowDecimals={false} />
            <Tooltip {...c.tooltip} />
            {stages.map((s, i) => (
              <Bar key={s} dataKey={s} stackId="a" fill={c[stageKey(s)]} stroke={c.card} strokeWidth={1} radius={i === stages.length - 1 ? [4, 4, 0, 0] : 0} maxBarSize={28} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartCard>
  );
}

/** Banner no topo quando algum robô parou: o que parou, há quanto tempo e o que está esperando. */
function StalledBanner({ health }: { health?: RobotsHealth }) {
  if (!health?.stalled) return null;
  const stalled = health.robots.filter((r) => r.stalled);
  const pending = stalled.reduce((a, r) => a + (r.pendingIncidents ?? 0), 0);
  return (
    <div className="rounded-xl border border-warn/40 bg-warn/10 p-4">
      <div className="flex items-start gap-3">
        <AlertTriangle size={18} className="mt-0.5 shrink-0 text-warn" />
        <div className="min-w-0 flex-1">
          <div className="font-semibold">
            {stalled.length} de {health.robots.length} robôs parados
            {pending > 0 && <span className="font-normal text-muted"> · {pending} incidente(s) esperando por eles</span>}
          </div>
          <p className="text-xs text-muted">Sem atuar além do limite: o maior entre 24h e 4× o intervalo normal de cada robô nos últimos 30 dias.</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {stalled.map((r) => (
              <span key={r.key} className="rounded-md border border-warn/40 bg-card px-2 py-0.5 text-xs" title={r.reason}>
                <b>{r.label}</b> · há {silentLabel(r.silentHours)}
                {r.pendingIncidents ? <span className="text-bad"> · {r.pendingIncidents} aguardando</span> : null}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function RobotRanking({ data, health }: { data: Showcase; health?: RobotsHealth }) {
  const max = Math.max(1, ...data.robots.map((r) => r.actions));
  const byKey = new Map((health?.robots ?? []).map((h) => [h.key, h]));
  return (
    <Card className="p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">Robôs</h3>
          <p className="text-xs text-muted">Ações no período. "Verificado" = o robô analisou e não precisou agir. Horas economizadas contam só as ações com resultado.</p>
        </div>
        <Legend items={[{ label: 'com resultado', color: 'var(--color-brand-500)' }, { label: 'verificação / registro', color: 'var(--color-brand-200)' }]} />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {data.robots.map((r, i) => {
          const Icon = iconOf(r.icon);
          const color = stageVar(r.stage);
          return (
            <div key={r.key} className="rounded-lg border border-line p-3.5" title={r.desc}>
              <div className="flex items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ background: `color-mix(in srgb, ${color} 12%, transparent)`, color }}>
                  <Icon size={17} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-semibold">{r.label}</span>
                    {byKey.get(r.key)?.stalled && (
                      <span className="shrink-0 rounded border border-warn/40 bg-warn/10 px-1.5 text-[10px] font-medium text-warn" title={byKey.get(r.key)!.reason}>
                        parado há {silentLabel(byKey.get(r.key)!.silentHours)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-muted">
                    <i className="h-1.5 w-1.5 rounded-full" style={{ background: color }} /> {r.stage} · {nf(r.incidents)} incidentes
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-lg font-semibold tabular-nums">{nf(r.actions)}</div>
                  <div className="text-[11px] text-brand-600 dark:text-brand-300">~{nf(r.minutesSaved / 60, 0)} h</div>
                </div>
              </div>
              <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-soft" style={{ width: `${Math.max(6, (100 * r.actions) / max)}%` }}>
                <div className="journey-grow h-full bg-brand-500" style={{ width: `${(100 * r.success) / r.actions}%` }} title={`${r.success} com resultado`} />
                {r.failed > 0 && <div className="journey-grow h-full bg-bad" style={{ width: `${(100 * r.failed) / r.actions}%` }} title={`${r.failed} falhas`} />}
                <div className="journey-grow h-full bg-brand-200" style={{ width: `${(100 * (r.checked + r.logged)) / r.actions}%` }} title={`${r.checked} verificações · ${r.logged} registros`} />
              </div>
              <div className="mt-1.5 flex gap-3 text-[11px] text-muted">
                <span>{nf(r.success)} com resultado</span>
                <span>{nf(r.checked)} verificações</span>
                {r.failed > 0 && <span className="text-bad">{nf(r.failed)} falhas</span>}
                {r.logged > 0 && <span title="Nota registrada sem conteúdo (não conta nas horas)">{nf(r.logged)} registros</span>}
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------- coluna lateral */

function Highlights({ data, onOpen }: { data: Showcase; onOpen: (n: string) => void }) {
  if (!data.highlights.length) return null;
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-line px-5 py-4">
        <h3 className="font-semibold">{english ? 'Resolved by automation' : 'Resolvidos pela automação'}</h3>
        <p className="text-xs text-muted">{english ? 'Recent incidents resolved without manual intervention.' : 'Casos recentes encerrados sem fila de analista.'}</p>
      </div>
      <ul className="divide-y divide-line">
        {data.highlights.map((h) => (
          <li key={h.number}>
            <button onClick={() => onOpen(h.number)} className="flex w-full items-start gap-3 px-5 py-3 text-left hover:bg-soft">
              <CircleCheck size={16} className="mt-0.5 shrink-0 text-ok" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-sm">
                  <span className="font-mono font-semibold text-brand-600 dark:text-brand-300">{h.number}</span>
                  <span className="text-xs text-muted">{h.client}</span>
                </div>
                <div className="truncate text-xs text-muted">{h.description}</div>
              </div>
              <span className="shrink-0 text-[11px] text-muted">{h.actions} {english?'actions':'ações'}</span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function Feed({ data, onOpen }: { data: Showcase; onOpen: (n: string) => void }) {
  return (
    <Card className="p-5">
      <h3 className="font-semibold">{english?'Latest actions':'Últimas ações'}</h3>
      <ul className="mt-3 max-h-[520px] space-y-1 overflow-auto pr-1">
        {data.feed.map((f, i) => {
          const Icon = iconOf(f.icon);
          const st = STATUS_LABEL[f.status];
          return (
            <li key={i}>
              <button onClick={() => onOpen(f.number)} className="flex w-full gap-3 rounded-lg p-2 text-left hover:bg-soft">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg" style={{ background: `color-mix(in srgb, ${stageVar(f.stage)} 12%, transparent)`, color: stageVar(f.stage) }}>
                  <Icon size={14} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="truncate font-semibold">{f.robot}</span>
                    <span className={cn('shrink-0 rounded border px-1 text-[10px]', st.cls)}>{st.label}</span>
                  </div>
                  <div className="truncate text-xs text-muted">{f.summary}</div>
                  <div className="text-[11px] text-muted">
                    <span className="font-mono text-brand-600 dark:text-brand-300">{f.number}</span> · {f.client} · {ago(f.at)}
                  </div>
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function TopClients({ data }: { data: Showcase }) {
  const max = Math.max(1, ...data.clients.map((c) => c.actions));
  return (
    <Card className="p-5">
      <h3 className="font-semibold">Clientes mais atendidos</h3>
      <ul className="mt-3 space-y-2.5">
        {data.clients.map((c) => (
          <li key={c.client} className="text-xs">
            <div className="mb-1 flex justify-between gap-2">
              <span className="truncate font-medium">{c.client}</span>
              <span className="shrink-0 text-muted">{nf(c.actions)} ações · {nf(c.incidents)} INC</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-soft">
              <div className="journey-grow h-full rounded-full bg-brand-500" style={{ width: `${(100 * c.actions) / max}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

