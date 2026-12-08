import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Sparkles } from 'lucide-react';
import { ChartCard, Legend, useChartColors } from '../charts';
import { Chip, ErrorBox } from '../ui';
import { api } from '../../lib/utils';
import { useClients } from '../../lib/clients';

type Split = { automated: number; manual: number };
interface Closures {
  months: { label: string; all: Split; alerts: Split; incidents: Split }[];
}

/** Fechamentos por tipo de resolução (automatizado x manual), 12 meses, do ServiceNow. */
export function ClosuresChart() {
  const C = useChartColors();
  const { param: clients } = useClients();
  const [tab, setTab] = useState<'all' | 'alerts' | 'incidents'>('all');
  const q = useQuery({ queryKey: ['closures', clients], queryFn: () => api<Closures>('/api/reports/closures', { clients }) });
  const data = q.data?.months.map((m) => ({ label: m.label, ...m[tab] }));
  const nf = (n: number) => n.toLocaleString('pt-BR');
  return (
    <ChartCard
      title="Fechamentos por tipo de resolução"
      subtitle="Volume mensal de incidentes e alertas resolvidos automaticamente e manualmente nos últimos 12 meses, para medir o impacto da automação."
      info="Automatizado = resolvido pelo usuário de automação do ServiceNow (SNOW_AUTOMATION_RESOLVER, padrão 'Automation Assistant'). Alertas = contact_type Automatic Event."
      actions={<Sparkles size={16} className="text-brand-500" />}
    >
      <div className="mb-2 flex items-center justify-between gap-3">
        <div className="flex gap-1">
          {(['all', 'alerts', 'incidents'] as const).map((t) => (
            <Chip key={t} active={tab === t} onClick={() => setTab(t)}>{t === 'all' ? 'Todos' : t === 'alerts' ? 'Alertas' : 'Incidentes'}</Chip>
          ))}
        </div>
        <Legend items={[{ label: 'Automatizado', color: C.s2 }, { label: 'Manual', color: C.s1 }]} />
      </div>
      {q.isError && <ErrorBox error={q.error} />}
      {q.isLoading && <div className="h-64 animate-pulse rounded-lg bg-soft" />}
      {data && (
        <ResponsiveContainer width="100%" height={280}>
          <BarChart data={data} margin={{ top: 10, right: 16, bottom: 0, left: 8 }}>
            <CartesianGrid stroke={C.grid} vertical={false} />
            <XAxis dataKey="label" {...C.axis} />
            <YAxis {...C.axis} allowDecimals={false} width={52} tickFormatter={nf} />
            <Tooltip {...C.tooltip} formatter={(v: number, n: string) => [nf(v), n === 'automated' ? 'Automatizado' : 'Manual']} />
            <Bar dataKey="manual" stackId="a" fill={C.s1} maxBarSize={44} />
            <Bar dataKey="automated" stackId="a" fill={C.s2} radius={[4, 4, 0, 0]} maxBarSize={44} />
          </BarChart>
        </ResponsiveContainer>
      )}
    </ChartCard>
  );
}
