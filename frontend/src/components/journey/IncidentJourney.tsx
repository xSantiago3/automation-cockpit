import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Bot, ChevronDown, Clock, ExternalLink, FileSearch, Hand, ListChecks, RefreshCw, Sparkles, Timer, User, Zap } from 'lucide-react';
import { ErrorBox } from '../ui';
import { Markdown } from '../Markdown';
import { api, cn } from '../../lib/utils';
import { STATUS_LABEL, fmtMin, fmtMs, iconOf, nf, stageVar, type Journey, type Step } from '../../lib/journey';

/** Notas do SNOW usam quebras simples e às vezes um "**" sem par: normaliza para markdown. */
const noteMarkdown = (t: string) => ((t.match(/\*\*/g) ?? []).length % 2 ? t.replace(/\*\*/g, '') : t).replace(/\r?\n/g, '  \n');

const brt = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' });

/** Fluxo de um incidente: cabeçalho de impacto + timeline das etapas (robôs, pessoas, sistema). */
export function IncidentJourney({ number }: { number: string }) {
  const [force, setForce] = useState(0);
  const q = useQuery({
    queryKey: ['journey', number, force],
    queryFn: () => api<Journey>(`/api/journey/incident/${encodeURIComponent(number)}`, force ? { refresh: '1' } : undefined),
  });

  if (q.isLoading)
    return (
      <div className="flex flex-col items-center gap-3 py-20 text-sm text-muted">
        <Bot size={32} className="animate-pulse text-brand-500" />
        Reconstruindo o fluxo de {number}…
      </div>
    );
  if (q.isError) return <ErrorBox error={q.error} />;
  const j = q.data!;
  return (
    <div className="space-y-5">
      <Header j={j} onRefresh={() => setForce((n) => n + 1)} refreshing={q.isFetching} />
      {import.meta.env.MODE === 'lab' && (
        <a className="block text-sm font-medium underline" href={'/lab/?ticket='+encodeURIComponent(j.incident.number)+'&lang='+(new URLSearchParams(location.search).get('lang')==='en'?'en':'pt')+'#/agent-chat'}>
          {new URLSearchParams(location.search).get('lang')==='en'?'Ask the graph about ':'Perguntar ao grafo sobre '}{j.incident.number} ↗
        </a>
      )}
      <StageStrip j={j} />
      <Timeline j={j} />
    </div>
  );
}

function Header({ j, onRefresh, refreshing }: { j: Journey; onRefresh: () => void; refreshing: boolean }) {
  const { incident: i, summary: s } = j;
  const autoMin = Math.max(1, Math.round(s.totalMs / 60000));
  // "Proposta 123456789 parada na fase…": atalho para a Consulta de Proposta.
  const proposal = /propostas?\s*(?:n[ºo°.]*\s*)?:?\s*(\d{6,12})/i.exec(i.description)?.[1];
  const faster = s.baseline && s.resolved && s.baseline.medianMin > autoMin ? s.baseline.medianMin / autoMin : null;
  return (
    <div className="journey-in rounded-xl border border-line bg-card">
      <div className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <a href={i.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xl font-semibold hover:text-brand-600 dark:hover:text-brand-300">
                {i.number} <ExternalLink size={16} className="text-muted" />
              </a>
              <span className={cn('rounded-full border px-2.5 py-0.5 text-xs font-semibold', s.resolved ? 'border-ok/30 bg-ok/10 text-ok' : 'border-warn/30 bg-warn/10 text-warn')}>
                {s.resolved ? 'Concluído' : `Em andamento · ${i.state}`}
              </span>
              {s.endToEnd && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-600 dark:border-line dark:bg-soft dark:text-brand-300">
                  <Sparkles size={13} /> Resolvido 100% por automação
                </span>
              )}
            </div>
            <p className="mt-1.5 max-w-3xl text-sm text-fg">{i.description}</p>
            {proposal && (
              <Link
                to={`/proposal?p=${proposal}&client=${encodeURIComponent(i.client)}`}
                className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1 text-xs font-medium hover:border-brand-300 hover:text-brand-600"
              >
                <FileSearch size={13} /> Consultar proposta {proposal}
              </Link>
            )}
            <p className="mt-1 text-xs text-muted">
              {i.client} · {i.category} · {i.priority} · aberto em {brt(i.openedAt)}
              {i.resolvedAt && <> · resolvido em {brt(i.resolvedAt)}</>}
            </p>
          </div>
          <button onClick={onRefresh} className="flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs text-muted hover:border-brand-300 hover:text-brand-600" title="Recarregar do ServiceNow">
            <RefreshCw size={13} className={cn(refreshing && 'animate-spin')} /> Atualizar
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-5">
          <Metric icon={Timer} label={s.resolved ? 'Tempo até resolver' : 'Tempo em aberto'} value={fmtMs(s.totalMs)} />
          <Metric icon={ListChecks} label="Etapas registradas" value={nf(s.steps)} />
          <Metric icon={Bot} label="Robôs envolvidos" value={nf(s.robots)} sub={`${nf(s.robotActions)} ações`} />
          <Metric icon={Hand} label="Intervenções humanas" value={nf(s.humanActions)} highlight={s.humanActions === 0} />
          <Metric icon={Zap} label="Tempo economizado" value={fmtMin(s.minutesSaved)} sub="estimativa · só ações com resultado" highlight />
        </div>

        {s.baseline && s.resolved && (
          <div className="mt-5 rounded-lg bg-soft p-4">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 text-xs text-muted">
              <span>
                Comparado com a <b className="text-fg">mediana dos incidentes resolvidos manualmente</b> na categoria {s.baseline.category} ({s.baseline.month}, {nf(s.baseline.sample)} incidentes)
              </span>
              {faster && faster >= 1.5 && <span className="text-sm font-semibold text-brand-600 dark:text-brand-300">{nf(faster, faster < 10 ? 1 : 0)}× mais rápido</span>}
            </div>
            <CompareBar label={i.automated ? 'Este incidente (automação)' : 'Este incidente'} min={autoMin} max={Math.max(autoMin, s.baseline.medianMin)} strong />
            <CompareBar label="Mediana manual" min={s.baseline.medianMin} max={Math.max(autoMin, s.baseline.medianMin)} />
          </div>
        )}
      </div>
    </div>
  );
}

function Metric({ icon: Icon, label, value, sub, highlight }: { icon: typeof Bot; label: string; value: string; sub?: string; highlight?: boolean }) {
  return (
    <div className="rounded-lg border border-line p-3">
      <div className="flex items-center gap-1.5 text-xs text-muted">
        <Icon size={13} className={highlight ? 'text-brand-500' : ''} /> {label}
      </div>
      <div className={cn('mt-1 text-lg font-semibold', highlight && 'text-brand-600 dark:text-brand-300')}>{value}</div>
      {sub && <div className="text-[11px] text-muted">{sub}</div>}
    </div>
  );
}

function CompareBar({ label, min, max, strong }: { label: string; min: number; max: number; strong?: boolean }) {
  const pct = Math.max(1.5, (100 * min) / max);
  return (
    <div className="mb-1.5 flex items-center gap-3 text-xs">
      <span className="w-48 shrink-0 text-muted">{label}</span>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-card">
        <div className={cn('journey-grow h-full rounded-full', strong ? 'bg-brand-500' : 'bg-muted/40')} style={{ width: `${pct}%` }} />
      </div>
      <span className={cn('w-20 shrink-0 text-right', strong ? 'font-bold text-fg' : 'text-muted')}>{fmtMin(min)}</span>
    </div>
  );
}

/** Faixa com os 6 estágios e quantas etapas caíram em cada um. */
function StageStrip({ j }: { j: Journey }) {
  return (
    <div className="journey-in grid grid-cols-3 gap-2 md:grid-cols-6" style={{ animationDelay: '80ms' }}>
      {j.stages.map((st) => {
        const steps = j.steps.filter((s) => s.stage === st);
        const robot = steps.filter((s) => s.kind === 'robot').length;
        const on = steps.length > 0;
        return (
          <div key={st} className={cn('rounded-xl border p-3 transition-opacity', on ? 'border-line bg-card' : 'border-dashed border-line opacity-45')}>
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <i className="h-2.5 w-2.5 rounded-full" style={{ background: stageVar(st) }} />
              {st}
            </div>
            <div className="mt-1 text-[11px] text-muted">{on ? `${steps.length} etapa(s) · ${robot} por robô` : 'sem etapas'}</div>
          </div>
        );
      })}
    </div>
  );
}

function Timeline({ j }: { j: Journey }) {
  const scale = Math.max(1, j.summary.totalMs);
  return (
    <ol className="relative">
      {j.steps.map((s, idx) => (
        <StepRow key={idx} s={s} idx={idx} last={idx === j.steps.length - 1} scale={scale} />
      ))}
    </ol>
  );
}

function StepRow({ s, idx, last, scale }: { s: Step; idx: number; last: boolean; scale: number }) {
  const [open, setOpen] = useState(false);
  const Icon = iconOf(s.icon);
  const color = stageVar(s.stage);
  const robot = s.kind === 'robot';
  const st = STATUS_LABEL[s.status];
  const left = Math.min(100, (100 * s.offsetMs) / scale);
  const width = Math.max(0.8, Math.min(100 - left, (100 * s.durationMs) / scale));
  const hasText = Boolean(s.text && s.text.trim());

  return (
    <li className="journey-in relative flex gap-4 pb-4" style={{ animationDelay: `${120 + idx * 55}ms` }}>
      {/* Coluna do tempo */}
      <div className="hidden w-20 shrink-0 pt-3 text-right text-xs tabular-nums text-muted sm:block">
        <div className="font-semibold text-fg">+{fmtMs(s.offsetMs)}</div>
        <div>{new Date(s.at).toLocaleTimeString('pt-BR')}</div>
      </div>

      {/* Nó + linha */}
      <div className="relative flex w-10 shrink-0 justify-center">
        {!last && <span className="absolute top-10 bottom-[-16px] w-px bg-line" />}
        <span
          className={cn('relative z-10 mt-1 flex h-9 w-9 items-center justify-center rounded-full border bg-card', !robot && 'border-line text-muted')}
          style={robot ? { borderColor: `color-mix(in srgb, ${color} 45%, transparent)`, color } : undefined}
        >
          <Icon size={16} />
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full border border-line bg-card px-1 text-[9px] font-bold text-fg">{idx + 1}</span>
        </span>
      </div>

      {/* Card */}
      <div className={cn('min-w-0 flex-1 rounded-lg border bg-card p-4', robot ? 'border-line' : 'border-dashed border-line')}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="font-semibold">{s.title}</h4>
              {s.code && <span className="rounded bg-soft px-1.5 py-0.5 font-mono text-[10px] text-muted">{s.code}</span>}
            </div>
            {s.subtitle && <p className="mt-0.5 text-xs text-muted">{s.subtitle}</p>}
          </div>
          <div className="flex shrink-0 items-center gap-2 text-xs">
            {s.durationMs > 0 && !last && (
              <span className="flex items-center gap-1 text-muted" title="Tempo até a próxima etapa">
                <Clock size={11} /> {fmtMs(s.durationMs)}
              </span>
            )}
            <span className={cn('rounded-md border px-2 py-0.5 font-medium', st.cls)}>{st.label}</span>
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium" style={{ background: `color-mix(in srgb, ${color} 14%, transparent)`, color: 'var(--color-fg)' }}>
            <i className="h-1.5 w-1.5 rounded-full" style={{ background: color }} /> {s.stage}
          </span>
          <span className="inline-flex items-center gap-1 text-muted">
            {robot ? <Bot size={11} /> : <User size={11} />}
            {robot ? 'Robô' : s.kind === 'system' ? 'Sistema' : 'Pessoa'}: {s.actor}
          </span>
          {s.minutesSaved != null && s.minutesSaved > 0 && <span className="inline-flex items-center gap-1 text-brand-600 dark:text-brand-300"><Zap size={11} /> ~{s.minutesSaved} min de analista</span>}
          {s.score && s.score !== 'xx' && <span className="text-muted">score {s.score}</span>}
        </div>

        {/* Gantt: posição e duração relativas ao tempo total do incidente */}
        <div className="relative mt-3 h-1.5 overflow-hidden rounded-full bg-soft" title={`+${fmtMs(s.offsetMs)} · ${fmtMs(s.durationMs)}`}>
          <div className="journey-grow absolute inset-y-0 rounded-full" style={{ left: `${left}%`, width: `${width}%`, background: robot ? color : 'var(--color-muted)', animationDelay: `${200 + idx * 55}ms` }} />
        </div>

        {hasText && (
          <div className="mt-2">
            <button onClick={() => setOpen((o) => !o)} className="flex items-center gap-1 text-xs text-muted hover:text-brand-600">
              <ChevronDown size={12} className={cn('transition-transform', open && 'rotate-180')} />
              {open ? 'ocultar detalhes' : robot ? 'ver o que o robô registrou' : 'ver detalhes'}
            </button>
            {open && (
              <div className="mt-2 max-h-80 overflow-auto rounded-lg bg-soft p-3 text-xs">
                {/* Notas do SNOW usam quebras simples: viram quebras de linha no markdown. */}
                <Markdown text={noteMarkdown(s.text!)} />
              </div>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
