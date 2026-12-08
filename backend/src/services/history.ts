import { awx, awxGetAll, type AwxList } from '../clients/awx.js';
import { cached } from '../cache.js';
import { config } from '../config.js';

interface AwxUnifiedJob {
  id: number;
  type: string; // 'job' | 'workflow_job'
  name: string;
  status: string;
  launch_type: string;
  started: string | null;
  finished: string | null;
  elapsed: number;
  summary_fields?: {
    created_by?: { username: string };
    organization?: { name: string };
  };
}

export type AutomationType = 'Health Check' | 'Autorremediação';

export interface HistoryItem {
  id: number;
  jobType: string;
  automation: string;
  type: AutomationType;
  sigla: string;
  area: string;
  status: string;
  launchType: string;
  started: string | null;
  finished: string | null;
  elapsed: number | null;
  executedBy: string;
}

const LAUNCH_LABEL: Record<string, string> = {
  manual: 'Manual',
  relaunch: 'Manual',
  scheduled: 'Agendado',
};

const RUNNING = new Set(['running', 'pending', 'waiting', 'new']);

export function classify(name: string): AutomationType {
  return config.hcPattern.test(name) ? 'Health Check' : 'Autorremediação';
}

/**
 * Extrai a sigla do nome do template. Convenções aceitas:
 *  - "Healthcheck - Cliente A (Portal)"     -> sigla "Cliente A (Portal)"
 *  - "ops-app_web-healthcheck"              -> sigla "app-web"
 */
export function parseSigla(name: string): string {
  const dashed = name.match(/^(.+?)\s+-\s+(.+)$/);
  if (dashed && config.hcPattern.test(dashed[1])) return dashed[2].trim();
  const parts = name.split('-');
  if (parts.length >= 3 && config.hcPattern.test(parts[parts.length - 1])) return parts.slice(1, -1).join('-').replace(/_/g, '-');
  return 'N/A';
}

function toItem(j: AwxUnifiedJob): HistoryItem {
  return {
    id: j.id,
    jobType: j.type,
    automation: j.name,
    type: classify(j.name),
    sigla: parseSigla(j.name),
    // Área = organização do AWX.
    area: j.summary_fields?.organization?.name ?? 'N/A',
    status: j.status,
    launchType: LAUNCH_LABEL[j.launch_type] ?? 'Automático',
    started: j.started,
    finished: j.finished,
    elapsed: RUNNING.has(j.status) ? null : j.elapsed,
    executedBy: j.summary_fields?.created_by?.username ?? 'system',
  };
}

export interface HistoryQuery {
  from?: string; // ISO
  to?: string; // ISO
  types?: AutomationType[];
  healthcheck?: string; // nome exato da automação
  remediation?: string;
  area?: string;
  page: number;
  pageSize: number;
}

export async function listHistory(q: HistoryQuery) {
  const query: Record<string, string | number | undefined> = {
    order_by: '-created',
    type: 'job,workflow_job',
    created__gte: q.from,
    created__lt: q.to,
    // Jobs filhos de workflow aparecem no detalhe do workflow, não na lista principal.
    not__launch_type: 'workflow',
    page: q.page,
    page_size: q.pageSize,
  };

  const names = [q.healthcheck, q.remediation].filter(Boolean) as string[];
  if (names.length === 1) query.name = names[0];
  else if (names.length === 2) query.name__in = names.join(',');
  if (q.area) query.organization__name = q.area;

  const onlyType = q.types?.length === 1 ? q.types[0] : undefined;
  if (onlyType === 'Health Check') query.name__iregex = config.hcPattern.source;
  if (onlyType === 'Autorremediação') query.not__name__iregex = config.hcPattern.source;

  const data = await awx.get<AwxList<AwxUnifiedJob>>('/api/v2/unified_jobs/', query);
  return { count: data.count, page: q.page, pageSize: q.pageSize, results: data.results.map(toItem) };
}

interface Tpl {
  name: string;
  summary_fields?: { organization?: { name: string } };
}

export function listOptions() {
  return cached('history:options', 5 * 60_000, async () => {
    const [wf, jt] = await Promise.all([
      awxGetAll<Tpl>('/api/v2/workflow_job_templates/', { order_by: 'name' }),
      awxGetAll<Tpl>('/api/v2/job_templates/', { order_by: 'name' }),
    ]);
    const names = [...new Set([...wf, ...jt].map((t) => t.name))].sort();
    return {
      healthchecks: names.filter((n) => classify(n) === 'Health Check'),
      remediations: names.filter((n) => classify(n) === 'Autorremediação'),
      areas: [...new Set([...wf, ...jt].map((t) => t.summary_fields?.organization?.name).filter((a): a is string => Boolean(a)))].sort(),
    };
  });
}

interface ChildJob {
  id: number;
  name: string;
  status: string;
  elapsed: number;
  type: string;
}

export async function jobDetail(id: number) {
  const list = await awx.get<AwxList<AwxUnifiedJob>>('/api/v2/unified_jobs/', { id });
  const j = list.results[0];
  if (!j) return null;
  let children: ChildJob[] = [];
  if (j.type === 'workflow_job') {
    const nodes = await awxGetAll<{ summary_fields?: { job?: ChildJob } }>(`/api/v2/workflow_jobs/${id}/workflow_nodes/`);
    children = nodes
      .map((n) => n.summary_fields?.job)
      .filter((x): x is ChildJob => Boolean(x))
      .sort((a, b) => a.id - b.id);
  }
  return { ...toItem(j), children };
}

export function jobStdout(id: number) {
  return awx.getText(`/api/v2/jobs/${id}/stdout/`, { format: 'txt' });
}
