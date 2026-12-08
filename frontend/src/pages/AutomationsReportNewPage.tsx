import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, Filter, RefreshCw } from 'lucide-react';
import { Button, Card, ErrorBox, Field, Select } from '../components/ui';
import { PeriodPicker, ReportView, defaultPeriod, periodParams, type ReportData } from '../components/reports/ReportView';
import { ClosuresChart } from '../components/reports/ClosuresChart';
import { api, cn } from '../lib/utils';

interface DtReport extends Omit<ReportData, 'top'> {
  topSiglas: ReportData['top'];
  options: { siglas: string[]; templates: string[] };
  metric: string;
}

/** Relatório de automações a partir das métricas customizadas do Dynatrace + fechamentos do ServiceNow. */
export function AutomationsReportNewPage() {
  const [period, setPeriod] = useState(defaultPeriod);
  const [sigla, setSigla] = useState('');
  const [template, setTemplate] = useState('');
  const params = { ...periodParams(period), sigla, template };
  const q = useQuery({ queryKey: ['report-dt', params], queryFn: () => api<DtReport>('/api/reports/automations-dynatrace', params), retry: false });

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm dark:border-line dark:bg-soft">
        <div className="flex gap-2">
          <Activity size={16} className="mt-0.5 shrink-0 text-brand-500" />
          <div>
            <b>Sobre esta página (Novo):</b>{' '}
            <span className="text-muted">
              versão do relatório consumindo as métricas customizadas do Dynatrace (<code>{q.data?.metric ?? 'custom.automation.jobs.*'}</code>), em paralelo ao relatório baseado no AWX.
            </span>
            <div className="text-xs text-muted">Última atualização: {q.dataUpdatedAt ? new Date(q.dataUpdatedAt).toLocaleTimeString('pt-BR') : '—'}</div>
          </div>
        </div>
      </div>

      <Card className="space-y-4 p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold"><Filter size={16} className="text-brand-500" /> Filtros</div>
          <Button variant="outline" onClick={() => q.refetch()} disabled={q.isFetching}>
            <RefreshCw size={14} className={cn(q.isFetching && 'animate-spin')} /> Atualizar
          </Button>
        </div>
        <PeriodPicker value={period} onChange={setPeriod} />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <Field label="Sigla / Inventário">
            <Select value={sigla} onChange={(e) => setSigla(e.target.value)}>
              <option value="">Todas as siglas/inventários</option>
              {q.data?.options.siglas.map((t) => <option key={t}>{t}</option>)}
            </Select>
          </Field>
          <Field label="Template">
            <Select value={template} onChange={(e) => setTemplate(e.target.value)}>
              <option value="">Todos os templates</option>
              {q.data?.options.templates.map((t) => <option key={t}>{t}</option>)}
            </Select>
          </Field>
        </div>
      </Card>

      {q.isError && <ErrorBox error={q.error} />}
      {q.isLoading && <div className="h-64 animate-pulse rounded-xl bg-soft" />}
      {q.data && <ReportView data={{ ...q.data, top: q.data.topSiglas }} topTitle="Top 10 siglas/inventários por volume de execuções" />}

      <ClosuresChart />
    </div>
  );
}
