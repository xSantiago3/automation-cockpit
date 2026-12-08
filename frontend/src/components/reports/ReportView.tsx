import { useState, type ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, Ban, BarChart3, CheckCircle2, Clock, TrendingUp, XCircle } from 'lucide-react';
import { ChartCard, Legend, useChartColors } from '../charts';
import { Card, Chip, Field, Input } from '../ui';
import { formatDuration } from '../../lib/utils';

export interface ReportData {
  kpis: { total: number; success: number; failed: number; errors: number; canceled: number; successPct: number | null; failedPct: number | null; avgDurationSec: number | null };
  days: { day: string; total: number; failed: number; success: number }[];
  top: { name: string; success: number; failed: number; total: number }[];
}

export interface Period {
  days: number | null; // null = personalizado
  from: string; // yyyy-mm-dd
  to: string;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
export function periodParams(p: Period) {
  if (p.days) return { days: p.days };
  return { from: new Date(`${p.from}T00:00:00-03:00`).toISOString(), to: new Date(`${p.to}T23:59:59-03:00`).toISOString() };
}
export const defaultPeriod = (): Period => ({ days: 30, from: iso(new Date(Date.now() - 30 * 864e5)), to: iso(new Date()) });

export function PeriodPicker({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  const [custom, setCustom] = useState(value.days == null);
  return (
    <div className="space-y-2">
      <div className="text-xs text-muted">Período</div>
      <div className="flex flex-wrap gap-2">
        {[7, 30, 90].map((d) => (
          <Chip key={d} active={!custom && value.days === d} onClick={() => { setCustom(false); onChange({ ...value, days: d }); }}>
            Últimos {d} dias
          </Chip>
        ))}
        <Chip active={custom} onClick={() => { setCustom(true); onChange({ ...value, days: null }); }}>Personalizado</Chip>
      </div>
      {custom && (
        <div className="flex flex-wrap gap-3">
          <Field label="De"><Input type="date" value={value.from} max={value.to} onChange={(e) => onChange({ ...value, days: null, from: e.target.value })} /></Field>
          <Field label="Até"><Input type="date" value={value.to} min={value.from} onChange={(e) => onChange({ ...value, days: null, to: e.target.value })} /></Field>
        </div>
      )}
    </div>
  );
}

function Kpi({ icon, title, value, hint, tone }: { icon: ReactNode; title: string; value: string; hint: string; tone: 'brand' | 'ok' | 'bad' | 'warn' | 'muted' }) {
  const toneCls = { brand: 'bg-brand-50 text-brand-600 dark:bg-soft dark:text-brand-300', ok: 'bg-ok/10 text-ok', bad: 'bg-bad/10 text-bad', warn: 'bg-warn/10 text-warn', muted: 'bg-soft text-muted' }[tone];
  return (
    <Card className="flex items-start gap-3 p-4">
      <span className={`rounded-lg p-2 ${toneCls}`}>{icon}</span>
      <div>
        <div className="text-xs text-muted">{title}</div>
        <div className="text-2xl font-bold">{value}</div>
        <div className="text-[11px] text-muted">{hint}</div>
      </div>
    </Card>
  );
}

const nf = (n: number) => n.toLocaleString('pt-BR');
const pct = (v: number | null) => (v == null ? '—' : `${String(v).replace('.', ',')}%`);
const ddmm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

export function ReportView({ data, topTitle }: { data: ReportData; topTitle: string }) {
  const C = useChartColors();
  const k = data.kpis;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi icon={<BarChart3 size={18} />} title="Total de Execuções" value={nf(k.total)} hint="No período selecionado" tone="brand" />
        <Kpi icon={<CheckCircle2 size={18} />} title="Execuções com Sucesso" value={nf(k.success)} hint={`${pct(k.successPct)} das finalizadas`} tone="ok" />
        <Kpi icon={<XCircle size={18} />} title="Execuções com Falha" value={nf(k.failed)} hint={`${pct(k.failedPct)} do total`} tone="bad" />
        <Kpi icon={<TrendingUp size={18} />} title="Taxa de Sucesso" value={pct(k.successPct)} hint="Eficiência geral" tone="brand" />
        <Kpi icon={<AlertTriangle size={18} />} title="Erros" value={nf(k.errors)} hint="Execuções com erro" tone="warn" />
        <Kpi icon={<Ban size={18} />} title="Cancelados" value={nf(k.canceled)} hint="Execuções canceladas" tone="muted" />
        <Kpi icon={<Clock size={18} />} title="Duração Média" value={formatDuration(k.avgDurationSec)} hint="Por execução" tone="warn" />
      </div>

      <ChartCard title="Execuções por dia" subtitle="Total de execuções (barras) e execuções com falha (linha), na mesma escala.">
        <Legend items={[{ label: 'Total de execuções', color: C.s1 }, { label: 'Execuções com falha', color: C.bad }]} />
        <ResponsiveContainer width="100%" height={280}>
          <ComposedChart data={data.days} margin={{ top: 10, right: 16, bottom: 0, left: 0 }}>
            <CartesianGrid stroke={C.grid} vertical={false} />
            <XAxis dataKey="day" tickFormatter={ddmm} {...C.axis} interval="preserveStartEnd" minTickGap={16} />
            <YAxis {...C.axis} allowDecimals={false} width={40} />
            <Tooltip {...C.tooltip} labelFormatter={(d: string) => ddmm(d)} formatter={(v: number, n: string) => [nf(v), n === 'total' ? 'Total' : 'Com falha']} />
            <Bar dataKey="total" fill={C.s1} radius={[4, 4, 0, 0]} maxBarSize={28} />
            <Line type="monotone" dataKey="failed" stroke={C.bad} strokeWidth={2} dot={false} activeDot={{ r: 5 }} />
          </ComposedChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard title={topTitle} subtitle="Sucesso x falha das 10 maiores por volume.">
        <Legend items={[{ label: 'Sucesso', color: C.ok }, { label: 'Falha', color: C.bad }]} />
        <ResponsiveContainer width="100%" height={Math.max(140, data.top.length * 34)}>
          <BarChart data={data.top} layout="vertical" margin={{ top: 0, right: 40, bottom: 0, left: 8 }} barCategoryGap={6}>
            <CartesianGrid stroke={C.grid} horizontal={false} />
            <XAxis type="number" {...C.axis} allowDecimals={false} />
            <YAxis type="category" dataKey="name" {...C.axis} width={230} tickFormatter={(v: string) => (v.length > 34 ? `${v.slice(0, 33)}…` : v)} />
            <Tooltip {...C.tooltip} formatter={(v: number, n: string) => [nf(v), n === 'success' ? 'Sucesso' : 'Falha']} />
            <Bar dataKey="success" stackId="a" fill={C.ok} maxBarSize={20} />
            <Bar dataKey="failed" stackId="a" fill={C.bad} radius={[0, 4, 4, 0]} maxBarSize={20} />
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>
    </div>
  );
}
