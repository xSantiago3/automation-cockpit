import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Filter, RefreshCw } from 'lucide-react';
import { Button, Card, ErrorBox, Field, Select } from '../components/ui';
import { PeriodPicker, ReportView, defaultPeriod, periodParams, type ReportData } from '../components/reports/ReportView';
import { api, cn } from '../lib/utils';

interface AwxReport extends Omit<ReportData, 'top'> {
  topTemplates: ReportData['top'];
  topInventories: ReportData['top'];
  byType: { healthCheck: number; remediation: number };
  options: { templates: string[]; inventories: string[] };
}

/** Relatório de automações a partir das execuções do AWX. */
export function AutomationsReportPage() {
  const [period, setPeriod] = useState(defaultPeriod);
  const [template, setTemplate] = useState('');
  const [inventory, setInventory] = useState('');
  const [groupBy, setGroupBy] = useState<'templates' | 'inventories'>('templates');
  const qc = useQueryClient();
  const params = { ...periodParams(period), template, inventory };
  const q = useQuery({ queryKey: ['report-awx', params], queryFn: () => api<AwxReport>('/api/reports/automations', params) });

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm dark:border-line dark:bg-soft">
        <div className="flex gap-2">
          <Activity size={16} className="mt-0.5 shrink-0 text-brand-500" />
          <div>
            <b>Sobre esta página:</b> <span className="text-muted">métricas de execução das automações calculadas direto dos jobs do AWX.</span>
            <div className="text-xs text-muted">Última atualização: {q.dataUpdatedAt ? new Date(q.dataUpdatedAt).toLocaleTimeString('pt-BR') : '—'}</div>
          </div>
        </div>
      </div>

      <Card className="space-y-4 p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold"><Filter size={16} className="text-brand-500" /> Filtros</div>
          <Button
            variant="outline"
            disabled={q.isFetching}
            onClick={async () => {
              await api('/api/reports/automations', { ...params, refresh: 1 });
              qc.invalidateQueries({ queryKey: ['report-awx'] });
            }}
          >
            <RefreshCw size={14} className={cn(q.isFetching && 'animate-spin')} /> Atualizar
          </Button>
        </div>
        <PeriodPicker value={period} onChange={setPeriod} />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field label="Template">
            <Select value={template} onChange={(e) => setTemplate(e.target.value)}>
              <option value="">Todos os templates</option>
              {q.data?.options.templates.map((t) => <option key={t}>{t}</option>)}
            </Select>
          </Field>
          <Field label="Inventário">
            <Select value={inventory} onChange={(e) => setInventory(e.target.value)}>
              <option value="">Todos os inventários</option>
              {q.data?.options.inventories.map((t) => <option key={t}>{t}</option>)}
            </Select>
          </Field>
        </div>
        {q.data && (
          <div className="text-xs text-muted">
            Health Check: <b className="text-fg">{q.data.byType.healthCheck}</b> • Demais automações: <b className="text-fg">{q.data.byType.remediation}</b>
          </div>
        )}
      </Card>

      {q.isError && <ErrorBox error={q.error} />}
      {q.isLoading && <div className="h-64 animate-pulse rounded-xl bg-soft" />}
      {q.data && (
        <>
          <div className="flex justify-end gap-1 text-xs">
            <span className="self-center pr-2 text-muted">Top 10 por:</span>
            {(['templates', 'inventories'] as const).map((g) => (
              <button key={g} onClick={() => setGroupBy(g)} className={cn('rounded-md px-2 py-1', groupBy === g ? 'bg-brand-500 text-white' : 'bg-soft text-muted')}>
                {g === 'templates' ? 'Templates' : 'Inventários'}
              </button>
            ))}
          </div>
          <ReportView
            data={{ ...q.data, top: groupBy === 'templates' ? q.data.topTemplates : q.data.topInventories }}
            topTitle={`Top 10 ${groupBy === 'templates' ? 'templates' : 'inventários'} por volume de execuções`}
          />
        </>
      )}
    </div>
  );
}
