import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, Filter, RefreshCw, Search } from 'lucide-react';
import { Button, Card, ErrorBox, Input, Select } from '../components/ui';
import { TemplateCard } from '../components/automation/TemplateCard';
import { LaunchModal } from '../components/automation/LaunchModal';
import { api, cn } from '../lib/utils';
import { matchesSearch, type AutomationTemplate, type TemplatesResponse } from '../lib/automation';

export function AutomationsPage() {
  const [search, setSearch] = useState('');
  const [org, setOrg] = useState('');
  const [project, setProject] = useState('');
  // Os Health Checks aparecem por padrão.
  const [includeHc, setIncludeHc] = useState(true);
  const [selected, setSelected] = useState<AutomationTemplate | null>(null);

  const list = useQuery({
    queryKey: ['automations', includeHc ? 'all' : 'tasks'],
    queryFn: () => api<TemplatesResponse>('/api/automations', { scope: includeHc ? 'all' : 'tasks' }),
    refetchInterval: 30_000,
  });
  const running = useQuery({
    queryKey: ['automations-running'],
    queryFn: () => api<{ count: number }>('/api/automations/running'),
    refetchInterval: 5_000,
  });

  const items = useMemo(
    () => (list.data?.items ?? []).filter((t) => matchesSearch(t, search) && (!org || t.organization === org) && (!project || t.project === project)),
    [list.data, search, org, project],
  );

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-brand-200 bg-brand-50 p-4 text-sm dark:border-line dark:bg-soft">
        <div className="flex items-start gap-2">
          <Activity size={16} className="mt-0.5 shrink-0 text-brand-500" />
          <div>
            <span className="font-semibold">Sobre Tarefas Automatizadas:</span>{' '}
            <span className="text-muted">gerencie e execute os job templates do AWX. Cada tarefa pode incluir playbooks de automação, limpezas, coletas e outras operações.</span>
            <div className="mt-1 flex flex-wrap gap-x-4 text-xs text-muted">
              <span>Última atualização: {list.dataUpdatedAt ? new Date(list.dataUpdatedAt).toLocaleTimeString('pt-BR') : '—'}</span>
              <span>• Auto-refresh a cada 5 segundos</span>
              <span className={cn(running.data?.count && 'font-medium text-warn')}>• {running.data?.count ?? 0} job(s) em execução</span>
            </div>
          </div>
        </div>
      </div>

      <Card className="space-y-3 p-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Filter size={16} className="text-brand-500" /> Filtros
          </div>
          <Button variant="outline" onClick={() => list.refetch()} disabled={list.isFetching}>
            <RefreshCw size={14} className={cn(list.isFetching && 'animate-spin')} /> Atualizar
          </Button>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_220px_220px]">
          <div className="relative">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <Input className="w-full pl-9" placeholder="Buscar job templates…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Select value={org} onChange={(e) => setOrg(e.target.value)}>
            <option value="">Todas as organizações</option>
            {list.data?.organizations.map((o) => <option key={o}>{o}</option>)}
          </Select>
          <Select value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="">Todos os projetos</option>
            {list.data?.projects.map((p) => <option key={p}>{p}</option>)}
          </Select>
        </div>
        <div className="flex items-center justify-between text-xs text-muted">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={includeHc} onChange={(e) => setIncludeHc(e.target.checked)} />
            Incluir templates de Health Check
          </label>
          <div className="flex items-center gap-3">
            <span>{items.length} template(s)</span>
            <Button
              variant="outline"
              onClick={() => {
                setSearch('');
                setOrg('');
                setProject('');
              }}
            >
              Limpar
            </Button>
          </div>
        </div>
      </Card>

      {list.isError && <ErrorBox error={list.error} />}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {list.isLoading && Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-44 animate-pulse rounded-xl bg-soft" />)}
        {items.map((t) => (
          <TemplateCard key={`${t.kind}-${t.id}`} t={t} kindLabel={t.kind === 'workflow' ? 'Workflow' : undefined} onOpen={() => setSelected(t)} />
        ))}
      </div>
      {list.data && items.length === 0 && (
        <Card className="p-10 text-center text-sm text-muted">Nenhum job template encontrado com os filtros atuais.</Card>
      )}

      <LaunchModal {...(import.meta.env.MODE==='lab'?{title:'Simular automação',actionLabel:'Simular execução',subtitle:'A execução é local e não altera nenhum servidor.'}:{})} template={selected} onClose={() => setSelected(null)} />
    </div>
  );
}
