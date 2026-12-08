import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, ChevronLeft, ChevronRight, Eye, Filter, RefreshCw } from 'lucide-react';
import { Button, Card, Chip, ErrorBox, Field, Input, Modal, Select, StatusBadge, Tag } from '../components/ui';
import { api, cn, formatDateTime, formatDuration, isoDay } from '../lib/utils';

type AutomationType = 'Health Check' | 'Autorremediação';

interface HistoryItem {
  id: number;
  jobType: string;
  automation: string;
  type: AutomationType;
  sigla: string;
  area: string;
  status: string;
  launchType: string;
  started: string | null;
  elapsed: number | null;
  executedBy: string;
}

interface HistoryResponse {
  count: number;
  page: number;
  pageSize: number;
  results: HistoryItem[];
}

interface ChildJob {
  id: number;
  name: string;
  status: string;
  elapsed: number;
}

interface Options {
  healthchecks: string[];
  remediations: string[];
  areas: string[];
}

interface Filters {
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  healthcheck: string;
  remediation: string;
  area: string;
  types: string; // '' = ambos
}

const PAGE_SIZE = 10;

function daysAgo(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return isoDay(d);
}

const today = () => isoDay(new Date());

function initialFilters(): Filters {
  return { startDate: today(), endDate: today(), startTime: '', endTime: '', healthcheck: '', remediation: '', area: '', types: '' };
}

/** Converte o filtro (dia + hora local) no intervalo [from, to) em ISO para a API. */
function toRange(f: Filters) {
  const from = new Date(`${f.startDate}T${f.startTime || '00:00'}:00`);
  let to: Date;
  if (f.endTime) to = new Date(`${f.endDate}T${f.endTime}:59.999`);
  else {
    to = new Date(`${f.endDate}T00:00:00`);
    to.setDate(to.getDate() + 1);
  }
  return { from: from.toISOString(), to: to.toISOString() };
}

const QUICK = [
  { label: 'Hoje', start: 0, end: 0 },
  { label: 'Ontem', start: 1, end: 1 },
  { label: '5 dias', start: 4, end: 0 },
  { label: '10 dias', start: 9, end: 0 },
];

export function HistoryPage() {
  const [draft, setDraft] = useState<Filters>(initialFilters);
  const [applied, setApplied] = useState<Filters>(initialFilters);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<HistoryItem | null>(null);

  const options = useQuery({ queryKey: ['history-options'], queryFn: () => api<Options>('/api/history/options') });

  const range = toRange(applied);
  const history = useQuery({
    queryKey: ['history', applied, page],
    queryFn: () =>
      api<HistoryResponse>('/api/history', {
        ...range,
        types: applied.types,
        healthcheck: applied.healthcheck,
        remediation: applied.remediation,
        area: applied.area,
        page,
        pageSize: PAGE_SIZE,
      }),
    // Enquanto houver job em andamento, atualiza sozinho.
    refetchInterval: (q) => (q.state.data?.results.some((r) => ['running', 'pending', 'waiting'].includes(r.status)) ? 10_000 : false),
  });

  const set = (patch: Partial<Filters>) => setDraft((d) => ({ ...d, ...patch }));
  const apply = (f = draft) => {
    setApplied(f);
    setPage(1);
  };
  const quick = (start: number, end: number) => {
    const f = { ...draft, startDate: daysAgo(start), endDate: daysAgo(end), startTime: '', endTime: '' };
    setDraft(f);
    apply(f);
  };
  const activeQuick = QUICK.find((q) => applied.startDate === daysAgo(q.start) && applied.endDate === daysAgo(q.end) && !applied.startTime && !applied.endTime);

  const total = history.data?.count ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-4">
      <Card className="space-y-4 p-5">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Filter size={16} className="text-brand-500" /> Filtros
        </div>
        <div className="flex gap-2">
          {QUICK.map((q) => (
            <Chip key={q.label} active={activeQuick?.label === q.label} onClick={() => quick(q.start, q.end)}>
              {q.label}
            </Chip>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Field label="Automações HealthCheck">
            <Select value={draft.healthcheck} onChange={(e) => set({ healthcheck: e.target.value })}>
              <option value="">Todas</option>
              {options.data?.healthchecks.map((n) => <option key={n}>{n}</option>)}
            </Select>
          </Field>
          <Field label="Automações Remediação">
            <Select value={draft.remediation} onChange={(e) => set({ remediation: e.target.value })}>
              <option value="">Todas</option>
              {options.data?.remediations.map((n) => <option key={n}>{n}</option>)}
            </Select>
          </Field>
          <Field label="Área">
            <Select value={draft.area} onChange={(e) => set({ area: e.target.value })}>
              <option value="">Todas as Áreas</option>
              {options.data?.areas.map((n) => <option key={n}>{n}</option>)}
            </Select>
          </Field>
          <Field label="Tipo">
            <Select value={draft.types} onChange={(e) => set({ types: e.target.value })}>
              <option value="">Health Check + Autorremediação</option>
              <option value="Health Check">Health Check</option>
              <option value="Autorremediação">Autorremediação</option>
            </Select>
          </Field>
          <Field label="Período (início)">
            <Input type="date" value={draft.startDate} max={draft.endDate} onChange={(e) => set({ startDate: e.target.value })} />
          </Field>
          <Field label="Período (fim)">
            <Input type="date" value={draft.endDate} min={draft.startDate} onChange={(e) => set({ endDate: e.target.value })} />
          </Field>
          <Field label="Horário Início">
            <Input type="time" value={draft.startTime} onChange={(e) => set({ startTime: e.target.value })} />
          </Field>
          <Field label="Horário Fim">
            <Input type="time" value={draft.endTime} onChange={(e) => set({ endTime: e.target.value })} />
          </Field>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs text-muted">
            <span>Última atualização: {history.dataUpdatedAt ? new Date(history.dataUpdatedAt).toLocaleTimeString('pt-BR') : '—'}</span>
            <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => history.refetch()} disabled={history.isFetching}>
              <RefreshCw size={14} className={cn(history.isFetching && 'animate-spin')} /> Atualizar Dados
            </Button>
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => {
                const f = initialFilters();
                setDraft(f);
                apply(f);
              }}
            >
              Limpar
            </Button>
            <Button onClick={() => apply()}>Aplicar Filtros</Button>
          </div>
        </div>
      </Card>

      {options.isError && !history.isError && <ErrorBox error={options.error} />}

      <Card className="overflow-hidden">
        {history.isError ? (
          <div className="p-4">
            <ErrorBox error={history.error} />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-soft text-left text-xs text-muted">
                <tr>
                  {['ID', 'Automação', 'Tipo', 'Sigla', 'Área', 'Status', 'Tipo Exec.', 'Início', 'Duração', 'Executado por'].map((h) => (
                    <th key={h} className="whitespace-nowrap px-4 py-3 font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {history.isLoading &&
                  Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i} className="border-t border-line">
                      <td colSpan={10} className="px-4 py-3">
                        <div className="h-4 animate-pulse rounded bg-soft" />
                      </td>
                    </tr>
                  ))}
                {history.data?.results.length === 0 && (
                  <tr>
                    <td colSpan={10} className="px-4 py-10 text-center text-muted">Nenhuma execução encontrada no período.</td>
                  </tr>
                )}
                {history.data?.results.map((r) => (
                  <tr key={r.id} onClick={() => setSelected(r)} className="cursor-pointer border-t border-line hover:bg-brand-50/60 dark:hover:bg-soft">
                    <td className="px-4 py-3 text-xs text-muted">#{r.id}</td>
                    <td className="px-4 py-3 font-medium">{r.automation}</td>
                    <td className="whitespace-nowrap px-4 py-3">{r.type}</td>
                    <td className="px-4 py-3"><Tag>{r.sigla}</Tag></td>
                    <td className="px-4 py-3">{r.area}</td>
                    <td className="px-4 py-3"><StatusBadge status={r.status} /></td>
                    <td className="px-4 py-3">{r.launchType}</td>
                    <td className="whitespace-nowrap px-4 py-3">{formatDateTime(r.started)}</td>
                    <td className="whitespace-nowrap px-4 py-3">{formatDuration(r.elapsed)}</td>
                    <td className="px-4 py-3">{r.executedBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center justify-between border-t border-line px-4 py-3 text-xs text-muted">
          <span>
            {total ? `Mostrando ${(page - 1) * PAGE_SIZE + 1} a ${Math.min(page * PAGE_SIZE, total)} de ${total} execuções` : '—'}
          </span>
          <Pagination page={page} pages={pages} onChange={setPage} />
        </div>
      </Card>

      <JobDetailModal item={selected} onClose={() => setSelected(null)} />
    </div>
  );
}

function Pagination({ page, pages, onChange }: { page: number; pages: number; onChange: (p: number) => void }) {
  const nums = [...new Set([1, page - 1, page, page + 1, pages])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  const btn = 'flex h-8 min-w-8 items-center justify-center rounded-md px-2';
  return (
    <div className="flex items-center gap-1">
      <button className={cn(btn, 'hover:bg-soft disabled:opacity-40')} disabled={page <= 1} onClick={() => onChange(page - 1)}>
        <ChevronLeft size={16} />
      </button>
      {nums.map((n, i) => (
        <span key={n} className="flex items-center gap-1">
          {i > 0 && n - nums[i - 1] > 1 && <span className="px-1">…</span>}
          <button className={cn(btn, n === page ? 'bg-brand-500 text-white' : 'hover:bg-soft')} onClick={() => onChange(n)}>
            {n}
          </button>
        </span>
      ))}
      <button className={cn(btn, 'hover:bg-soft disabled:opacity-40')} disabled={page >= pages} onClick={() => onChange(page + 1)}>
        <ChevronRight size={16} />
      </button>
    </div>
  );
}

function JobDetailModal({ item, onClose }: { item: HistoryItem | null; onClose: () => void }) {
  const [logJob, setLogJob] = useState<{ id: number; name: string } | null>(null);
  const detail = useQuery({
    queryKey: ['history-detail', item?.id],
    queryFn: () => api<HistoryItem & { children: ChildJob[] }>(`/api/history/${item!.id}`),
    enabled: Boolean(item),
    refetchInterval: (q) => (q.state.data && ['running', 'pending', 'waiting'].includes(q.state.data.status) ? 5_000 : false),
  });
  const d = detail.data ?? item;

  return (
    <>
      <Modal
        open={Boolean(item)}
        onClose={onClose}
        icon={<Activity size={18} className="text-brand-500" />}
        title={`Detalhes do Job #${item?.id ?? ''}`}
        subtitle="Informações detalhadas sobre a execução"
        footer={<Button variant="outline" onClick={onClose}>Fechar</Button>}
      >
        {d && (
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-lg bg-soft p-4 text-sm">
              <Info label="Automação" value={<span className="font-semibold">{d.automation}</span>} />
              <Info label="Tipo" value={<Tag>{d.type}</Tag>} />
              <Info label="Sigla" value={<Tag>{d.sigla}</Tag>} />
              <Info label="Área" value={d.area} />
              <Info label="Status" value={<StatusBadge status={d.status} />} />
              <Info label="Tipo de Execução" value={d.launchType} />
              <Info label="Iniciado" value={formatDateTime(d.started)} />
              <Info label="Duração" value={formatDuration(d.elapsed)} />
            </div>

            <div className="rounded-lg border border-line">
              <div className="flex items-center gap-2 border-b border-line px-4 py-3 text-sm font-semibold">
                <Activity size={16} className="text-brand-500" /> Jobs em Execução
              </div>
              {detail.isLoading && <div className="p-4 text-sm text-muted">Carregando…</div>}
              {detail.isError && <div className="p-4"><ErrorBox error={detail.error} /></div>}
              {detail.data && (
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted">
                    <tr>
                      <th className="px-4 py-2 font-medium">Status</th>
                      <th className="px-4 py-2 font-medium">Nome do Job</th>
                      <th className="px-4 py-2 font-medium">ID</th>
                      <th className="px-4 py-2 font-medium">Duração</th>
                      <th className="px-4 py-2 font-medium">Logs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(detail.data.children.length
                      ? detail.data.children
                      : [{ id: detail.data.id, name: detail.data.automation, status: detail.data.status, elapsed: detail.data.elapsed ?? 0 }]
                    ).map((c) => (
                      <tr key={c.id} className="border-t border-line">
                        <td className="px-4 py-2"><StatusBadge status={c.status} raw /></td>
                        <td className="px-4 py-2 font-medium">{c.name}</td>
                        <td className="px-4 py-2 text-muted">#{c.id}</td>
                        <td className="px-4 py-2">{formatDuration(c.elapsed)}</td>
                        <td className="px-4 py-2">
                          <button onClick={() => setLogJob(c)} className="rounded-full p-1.5 text-muted hover:bg-brand-50 hover:text-brand-600" title="Ver logs">
                            <Eye size={16} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </Modal>
      <LogModal job={logJob} onClose={() => setLogJob(null)} />
    </>
  );
}

function LogModal({ job, onClose }: { job: { id: number; name: string } | null; onClose: () => void }) {
  const log = useQuery({
    queryKey: ['stdout', job?.id],
    queryFn: () => api<string>(`/api/history/${job!.id}/stdout`),
    enabled: Boolean(job),
  });
  return (
    <Modal open={Boolean(job)} onClose={onClose} wide title={`Logs · ${job?.name ?? ''} (#${job?.id ?? ''})`}>
      {log.isLoading && <div className="text-sm text-muted">Carregando log…</div>}
      {log.isError && <ErrorBox error={log.error} />}
      {log.data !== undefined && (
        <pre className="max-h-[65vh] overflow-auto rounded-lg bg-[#0f1218] p-4 font-mono text-xs leading-relaxed text-brand-100">{log.data || '(sem saída)'}</pre>
      )}
    </Modal>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-muted">{label}:</div>
      <div className="mt-0.5">{value}</div>
    </div>
  );
}
