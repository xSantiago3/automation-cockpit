import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowDownRight, ArrowUpRight, Filter, Minus, RefreshCw, TrendingUp } from 'lucide-react';
import { Button, Card, Chip, ErrorBox, Field, Select } from '../components/ui';
import { MultiSelect } from '../components/ui/MultiSelect';
import { IncidentListModal } from '../components/IncidentListModal';
import { ChartCard, Legend, hm, useChartColors } from '../components/charts';
import { api, cn } from '../lib/utils';
import { useClients } from '../lib/clients';

interface PeriodMetrics {
  from: string;
  to: string;
  total: number;
  resolved: number;
  automated: number;
  manual: number;
  mttrMin: number | null;
  fcrPct: number | null;
  automationPct: number | null;
}
interface Summary {
  current: PeriodMetrics;
  previous: PeriodMetrics;
  changes: { mttrPct: number | null; fcrPp: number | null; automationPp: number | null; totalPct: number | null };
  insights: { tone: 'good' | 'bad' | 'neutral'; text: string }[];
  byCategory: { category: string; current: number | null; previous: number | null; currentCount: number; previousCount: number }[];
  byOffender: { offender: string; mttrMin: number; count: number }[];
}
interface Trend {
  points: { label: string; mttrMin: number | null; trendMin: number | null; count: number }[];
  slopeMinPerBlock: number;
}
interface Options {
  groups: { name: string; count: number }[];
  priorities: { value: string; label: string }[];
}

const MONTHS = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const dateBR = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const pct = (v: number | null) => (v == null ? '—' : `${String(v).replace('.', ',')}%`);

interface Filters {
  year: number;
  month: number;
  groups: string[];
  priorities: string[];
  includeAlerts: boolean;
}

type ModalSel = { title: string; kind: string; value?: string; period: 'current' | 'previous' } | null;

export function MttrPage() {
  const now = new Date();
  const init: Filters = { year: now.getFullYear(), month: now.getMonth() + 1, groups: [], priorities: [], includeAlerts: false };
  const [draft, setDraft] = useState<Filters>(init);
  const [f, setF] = useState<Filters>(init);
  const [trendCfg, setTrendCfg] = useState<{ months: number; granularity: 'fortnight' | 'month' }>({ months: 6, granularity: 'fortnight' });
  const [modal, setModal] = useState<ModalSel>(null);
  const { param: clients } = useClients();
  const qc = useQueryClient();
  const C = useChartColors();
  const axisProps = C.axis;
  const tooltipStyle = C.tooltip;

  const params = useMemo(
    () => ({
      year: f.year,
      month: f.month,
      clients,
      groups: f.groups.length ? f.groups.join('|') : undefined,
      priorities: f.priorities.length ? f.priorities.join(',') : undefined,
      includeAlerts: f.includeAlerts ? 1 : undefined,
    }),
    [f, clients],
  );

  const options = useQuery({ queryKey: ['mttr-options'], queryFn: () => api<Options>('/api/mttr/options'), staleTime: 30 * 60_000 });
  const summary = useQuery({ queryKey: ['mttr-summary', params], queryFn: () => api<Summary>('/api/mttr/summary', params) });
  const trend = useQuery({ queryKey: ['mttr-trend', params, trendCfg], queryFn: () => api<Trend>('/api/mttr/trend', { ...params, ...trendCfg }) });

  const s = summary.data;
  const years = Array.from({ length: 4 }, (_, i) => now.getFullYear() - i);
  const maxMonth = draft.year === now.getFullYear() ? now.getMonth() + 1 : 12;
  const open = (title: string, kind: string, value?: string, period: 'current' | 'previous' = 'current') => setModal({ title, kind, value, period });

  return (
    <div className="space-y-4">
      <Card className="space-y-4 p-5">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Filter size={16} className="text-brand-500" /> Filtros
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-[180px_120px_1fr_1fr]">
          <Field label="Mês">
            <Select value={draft.month} onChange={(e) => setDraft({ ...draft, month: Number(e.target.value) })}>
              {MONTHS.slice(0, maxMonth).map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </Select>
          </Field>
          <Field label="Ano">
            <Select value={draft.year} onChange={(e) => setDraft({ ...draft, year: Number(e.target.value), month: Math.min(draft.month, Number(e.target.value) === now.getFullYear() ? now.getMonth() + 1 : 12) })}>
              {years.map((y) => <option key={y}>{y}</option>)}
            </Select>
          </Field>
          <Field label="Grupo de Atribuição">
            <MultiSelect
              allLabel="Todos os grupos"
              placeholder="Buscar grupo…"
              value={draft.groups}
              onChange={(groups) => setDraft({ ...draft, groups })}
              options={(options.data?.groups ?? []).map((g) => ({ value: g.name, label: g.name, hint: String(g.count) }))}
            />
          </Field>
          <Field label="Prioridade">
            <MultiSelect
              allLabel="Todas as prioridades"
              value={draft.priorities}
              onChange={(priorities) => setDraft({ ...draft, priorities })}
              options={(options.data?.priorities ?? []).map((p) => ({ value: p.value, label: p.label }))}
            />
          </Field>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-xs text-muted" title="Eventos automáticos de monitoração (contact_type = Automatic Event). Fora por padrão, como os alertas no cálculo de MTTR.">
            <input type="checkbox" checked={draft.includeAlerts} onChange={(e) => setDraft({ ...draft, includeAlerts: e.target.checked })} />
            Incluir eventos automáticos (alertas de monitoração)
          </label>
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={async () => {
                await api('/api/mttr/summary', { ...params, refresh: 1 });
                qc.invalidateQueries({ queryKey: ['mttr-summary'] });
                qc.invalidateQueries({ queryKey: ['mttr-trend'] });
              }}
              disabled={summary.isFetching}
            >
              <RefreshCw size={14} className={cn(summary.isFetching && 'animate-spin')} /> Atualizar
            </Button>
            <Button variant="outline" onClick={() => { setDraft(init); setF(init); }}>Limpar Filtros</Button>
            <Button onClick={() => setF(draft)}>Aplicar Filtros</Button>
          </div>
        </div>
      </Card>

      {summary.isError && <ErrorBox error={summary.error} />}
      {summary.isLoading && <div className="h-48 animate-pulse rounded-xl bg-soft" />}

      {s && (
        <>
          <Card className="p-5">
            <h3 className="mb-3 font-semibold">Resumo Executivo</h3>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <PeriodBox label="Período Atual" m={s.current} accent />
              <PeriodBox label="Período Anterior" m={s.previous} />
              <div className="rounded-xl border border-ok/30 bg-ok/5 p-4">
                <div className="mb-2 text-sm font-semibold text-ok">Insights Principais</div>
                <ul className="space-y-1.5 text-sm">
                  {s.insights.map((i) => (
                    <li key={i.text} className="flex gap-2">
                      <span className={cn('mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full', i.tone === 'good' ? 'bg-ok' : i.tone === 'bad' ? 'bg-bad' : 'bg-muted')} />
                      {i.text}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </Card>

          <div>
            <h3 className="mb-3 flex items-center gap-2 font-semibold"><TrendingUp size={16} className="text-brand-500" /> Comparativo de Indicadores</h3>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
              <KpiCard title="MTTR (Mean Time To Repair)" hint="Tempo médio para resolução" cur={hm(s.current.mttrMin)} prev={hm(s.previous.mttrMin)} delta={s.changes.mttrPct} unit="%" lowerIsBetter onClick={() => open('Incidentes — MTTR', 'resolved')} />
              <KpiCard title="Taxa FCR (First Call Resolution)" hint="Resolvidos sem reatribuição" cur={pct(s.current.fcrPct)} prev={pct(s.previous.fcrPct)} delta={s.changes.fcrPp} unit=" p.p." onClick={() => open('Incidentes — FCR (sem reatribuição)', 'fcr')} />
              <KpiCard title="Taxa de Automação" hint="Resolvidos automaticamente" cur={pct(s.current.automationPct)} prev={pct(s.previous.automationPct)} delta={s.changes.automationPp} unit=" p.p." onClick={() => open('Incidentes — resolvidos automaticamente', 'automated')} />
              <KpiCard title="Incidentes Totais" hint="Abertos no período (sem cancelados)" cur={String(s.current.total)} prev={String(s.previous.total)} delta={s.changes.totalPct} unit="%" lowerIsBetter onClick={() => open('Incidentes — todos do período', 'all')} />
            </div>
          </div>

          <ChartCard
            title="Tendência de MTTR"
            subtitle="MTTR em blocos de 15 dias ou mensais, com linha de tendência (regressão linear)."
            info="Cada ponto é a média de duração (aberto → resolvido) dos incidentes abertos no bloco."
            actions={
              <div className="flex flex-wrap gap-1">
                {[
                  { label: '3 meses', months: 3, granularity: 'fortnight' as const },
                  { label: '6 meses', months: 6, granularity: 'fortnight' as const },
                  { label: '12 meses', months: 12, granularity: 'month' as const },
                ].map((o) => (
                  <Chip key={o.label} active={trendCfg.months === o.months} onClick={() => setTrendCfg({ months: o.months, granularity: o.granularity })}>
                    {o.label}
                  </Chip>
                ))}
              </div>
            }
          >
            {trend.isError && <ErrorBox error={trend.error} />}
            {trend.isLoading && <div className="h-64 animate-pulse rounded-lg bg-soft" />}
            {trend.data && (
              <>
                <Legend items={[{ label: 'MTTR', color: C.s1 }, { label: 'Tendência', color: C.s2, dashed: true }]} />
                <ResponsiveContainer width="100%" height={260}>
                  <LineChart data={trend.data.points} margin={{ top: 10, right: 16, bottom: 0, left: 8 }}>
                    <CartesianGrid stroke={C.grid} vertical={false} />
                    <XAxis dataKey="label" {...axisProps} interval="preserveStartEnd" />
                    <YAxis {...axisProps} tickFormatter={(v) => `${Math.round(v / 60)}h`} width={44} />
                    <Tooltip {...tooltipStyle} cursor={{ stroke: C.grid }} formatter={(v: number, n: string) => [hm(v), n === 'mttrMin' ? 'MTTR' : 'Tendência']} />
                    <Line type="monotone" dataKey="mttrMin" stroke={C.s1} strokeWidth={2} dot={{ r: 4, fill: C.s1, strokeWidth: 2, stroke: 'var(--color-card)' }} activeDot={{ r: 6 }} connectNulls />
                    <Line type="linear" dataKey="trendMin" stroke={C.s2} strokeWidth={2} strokeDasharray="6 4" dot={false} />
                  </LineChart>
                </ResponsiveContainer>
                <p className="mt-2 text-xs text-muted">
                  Tendência: {trend.data.slopeMinPerBlock <= 0 ? 'queda' : 'alta'} de {hm(Math.abs(trend.data.slopeMinPerBlock))} por bloco.
                </p>
              </>
            )}
          </ChartCard>

          <ChartCard title="MTTR por Categoria" subtitle="Período atual x anterior. Clique em uma barra para ver os incidentes.">
            <Legend items={[{ label: `Atual (${dateBR(s.current.from)} – ${dateBR(s.current.to)})`, color: C.s1 }, { label: `Anterior (${dateBR(s.previous.from)} – ${dateBR(s.previous.to)})`, color: C.s2 }]} />
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={s.byCategory} margin={{ top: 10, right: 16, bottom: 0, left: 8 }} barGap={2}>
                <CartesianGrid stroke={C.grid} vertical={false} />
                <XAxis dataKey="category" {...axisProps} />
                <YAxis {...axisProps} tickFormatter={(v) => `${Math.round(v / 60)}h`} width={44} />
                <Tooltip {...tooltipStyle} formatter={(v: number, n: string) => [hm(v), n === 'current' ? 'Atual' : 'Anterior']} />
                <Bar dataKey="current" fill={C.s1} radius={[4, 4, 0, 0]} maxBarSize={48} cursor="pointer" onClick={(d: { category: string }) => open(`Incidentes — Categoria: ${d.category} (atual)`, 'category', d.category)} />
                <Bar dataKey="previous" fill={C.s2} radius={[4, 4, 0, 0]} maxBarSize={48} cursor="pointer" onClick={(d: { category: string }) => open(`Incidentes — Categoria: ${d.category} (anterior)`, 'category', d.category, 'previous')} />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard title="MTTR por Ofensor" subtitle="Tempo médio de resolução por ofensor (u_offender) no período atual. Clique para ver os incidentes.">
            <ResponsiveContainer width="100%" height={Math.max(160, s.byOffender.length * 34)}>
              <BarChart data={s.byOffender} layout="vertical" margin={{ top: 0, right: 60, bottom: 0, left: 8 }}>
                <CartesianGrid stroke={C.grid} horizontal={false} />
                <XAxis type="number" {...axisProps} tickFormatter={(v) => `${Math.round(v / 60)}h`} />
                <YAxis type="category" dataKey="offender" {...axisProps} width={130} />
                <Tooltip {...tooltipStyle} formatter={(v: number, _n: string, p: { payload?: { count: number } }) => [`${hm(v)} • ${p.payload?.count ?? 0} incidente(s)`, 'MTTR']} />
                <Bar
                  dataKey="mttrMin"
                  fill={C.s1}
                  radius={[0, 4, 4, 0]}
                  maxBarSize={22}
                  cursor="pointer"
                  label={{ position: 'right', fill: C.muted, fontSize: 11, formatter: (v: number) => hm(v) }}
                  onClick={(d: { offender: string }) => open(`Incidentes — Ofensor: ${d.offender}`, 'offender', d.offender)}
                >
                  {s.byOffender.map((o) => <Cell key={o.offender} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </>
      )}

      <IncidentListModal
        open={Boolean(modal)}
        onClose={() => setModal(null)}
        title={modal?.title ?? ''}
        subtitle="Incidentes do mês/grupo/prioridade selecionados que formam a métrica."
        url="/api/mttr/incidents"
        params={{ ...params, kind: modal?.kind, value: modal?.value, period: modal?.period }}
      />
    </div>
  );
}

function PeriodBox({ label, m, accent }: { label: string; m: PeriodMetrics; accent?: boolean }) {
  return (
    <div className={cn('rounded-xl border p-4', accent ? 'border-brand-200 bg-brand-50 dark:border-line dark:bg-soft' : 'border-line bg-soft')}>
      <div className="text-xs text-muted">{label}</div>
      <div className="mb-3 font-semibold">{dateBR(m.from)} – {dateBR(m.to)}</div>
      <dl className="grid grid-cols-[1fr_auto] gap-y-1 text-sm">
        <dt className="text-muted">MTTR:</dt><dd className="text-right font-medium">{hm(m.mttrMin)}</dd>
        <dt className="text-muted">FCR:</dt><dd className="text-right font-medium">{pct(m.fcrPct)}</dd>
        <dt className="text-muted">Automação:</dt><dd className="text-right font-medium">{pct(m.automationPct)}</dd>
        <dt className="text-muted">Total de registros:</dt><dd className="text-right font-medium">{m.total}</dd>
      </dl>
    </div>
  );
}

function KpiCard({ title, hint, cur, prev, delta, unit, lowerIsBetter, onClick }: {
  title: string;
  hint: string;
  cur: string;
  prev: string;
  delta: number | null;
  unit: string;
  lowerIsBetter?: boolean;
  onClick: () => void;
}) {
  const good = delta == null || delta === 0 ? null : lowerIsBetter ? delta < 0 : delta > 0;
  const Icon = delta == null || delta === 0 ? Minus : delta > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <button onClick={onClick} className="rounded-xl border border-line bg-card p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-md">
      <div className="text-sm font-semibold">{title}</div>
      <div className="text-xs text-muted">{hint}</div>
      <div className="mt-3 flex items-end justify-between gap-2">
        <div>
          <div className="text-[11px] text-muted">Atual</div>
          <div className="text-2xl font-bold">{cur}</div>
        </div>
        <div className="text-right">
          <div className="text-[11px] text-muted">Anterior</div>
          <div className="text-sm font-medium text-muted">{prev}</div>
        </div>
      </div>
      <div
        className={cn(
          'mt-3 flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium',
          good == null ? 'bg-soft text-muted' : good ? 'bg-ok/10 text-ok' : 'bg-bad/10 text-bad',
        )}
      >
        <Icon size={14} />
        {delta == null ? 'Sem comparação' : delta === 0 ? 'Sem mudança' : `${delta > 0 ? '+' : ''}${String(delta).replace('.', ',')}${unit} • ${good ? 'Melhora' : 'Piora'}`}
      </div>
      <div className="mt-2 text-[11px] text-brand-600 dark:text-brand-300">Clique para ver os incidentes</div>
    </button>
  );
}
