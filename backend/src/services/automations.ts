import { awx, awxGetAll, type AwxList } from '../clients/awx.js';
import { cached } from '../cache.js';
import { config } from '../config.js';
import { parseSigla } from './history.js';

export type TemplateKind = 'job' | 'workflow';

interface AwxTemplate {
  id: number;
  type: 'job_template' | 'workflow_job_template';
  name: string;
  description: string;
  playbook?: string;
  last_job_run: string | null;
  next_job_run?: string | null;
  summary_fields: {
    organization?: { id: number; name: string };
    project?: { id: number; name: string };
    inventory?: { id: number; name: string; total_hosts?: number };
    last_job?: { id: number; status: string; finished: string | null };
    current_job?: { id: number; status: string };
    labels?: { results: { name: string }[] };
  };
}

export interface AutomationTemplate {
  id: number;
  kind: TemplateKind;
  name: string;
  description: string;
  isHealthCheck: boolean;
  sigla: string;
  organization: string | null;
  project: string | null;
  projectId: number | null;
  inventory: string | null;
  inventoryId: number | null;
  totalHosts: number | null;
  playbook: string | null;
  labels: string[];
  lastRun: string | null;
  lastStatus: string | null;
  lastJobId: number | null;
  /** Job em andamento (pending/waiting/running), se houver. */
  currentJob: { id: number; status: string } | null;
  nextRun: string | null;
}

const base = (kind: TemplateKind) => (kind === 'job' ? '/api/v2/job_templates' : '/api/v2/workflow_job_templates');

function toTemplate(t: AwxTemplate): AutomationTemplate {
  const sf = t.summary_fields;
  return {
    id: t.id,
    kind: t.type === 'job_template' ? 'job' : 'workflow',
    name: t.name,
    description: t.description ?? '',
    isHealthCheck: config.hcPattern.test(t.name),
    sigla: parseSigla(t.name),
    organization: sf.organization?.name ?? null,
    project: sf.project?.name ?? null,
    projectId: sf.project?.id ?? null,
    inventory: sf.inventory?.name ?? null,
    inventoryId: sf.inventory?.id ?? null,
    totalHosts: sf.inventory?.total_hosts ?? null,
    playbook: t.playbook ?? null,
    labels: sf.labels?.results.map((l) => l.name) ?? [],
    lastRun: t.last_job_run,
    lastStatus: sf.last_job?.status ?? null,
    lastJobId: sf.last_job?.id ?? null,
    currentJob: sf.current_job && ['new', 'pending', 'waiting', 'running'].includes(sf.current_job.status) ? { id: sf.current_job.id, status: sf.current_job.status } : null,
    nextRun: t.next_job_run ?? null,
  };
}

/** Todos os templates (job + workflow). Cache curto: o status da última execução muda. */
export function listTemplates(): Promise<AutomationTemplate[]> {
  return cached('automations:templates', 4_000, async () => {
    const [jt, wf] = await Promise.all([
      awxGetAll<AwxTemplate>('/api/v2/job_templates/', { order_by: 'name' }),
      awxGetAll<AwxTemplate>('/api/v2/workflow_job_templates/', { order_by: 'name' }),
    ]);
    return [...jt, ...wf].map(toTemplate).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  });
}

export async function runningCount() {
  const r = await awx.get<AwxList<unknown>>('/api/v2/unified_jobs/', {
    status__in: 'pending,waiting,running',
    not__launch_type: 'workflow',
    page_size: 1,
  });
  return r.count;
}

interface LaunchInfo {
  ask_limit_on_launch?: boolean;
  ask_variables_on_launch?: boolean;
  survey_enabled?: boolean;
  can_start_without_user_input?: boolean;
  variables_needed_to_start?: string[];
  passwords_needed_to_start?: string[];
}

export interface SurveyQuestion {
  variable: string;
  question_name: string;
  question_description?: string;
  type: 'text' | 'textarea' | 'password' | 'integer' | 'float' | 'multiplechoice' | 'multiselect';
  required: boolean;
  default?: string | number;
  choices?: string[] | string;
  min?: number | null;
  max?: number | null;
}

/** Tudo que o modal "Executar" precisa: template, hosts do inventário, survey e o que o AWX pede no launch. */
export async function launchDetails(kind: TemplateKind, id: number) {
  const tpl = toTemplate(await awx.get<AwxTemplate>(`${base(kind)}/${id}/`));
  const [launch, hosts] = await Promise.all([
    awx.get<LaunchInfo>(`${base(kind)}/${id}/launch/`),
    tpl.inventoryId
      ? awx.get<AwxList<{ id: number; name: string; enabled: boolean }>>(`/api/v2/inventories/${tpl.inventoryId}/hosts/`, { page_size: 200, order_by: 'name' })
      : Promise.resolve(null),
  ]);
  let survey: SurveyQuestion[] = [];
  if (launch.survey_enabled) {
    const spec = await awx.get<{ spec: SurveyQuestion[] }>(`${base(kind)}/${id}/survey_spec/`);
    survey = spec.spec.map((q) => ({
      ...q,
      choices: typeof q.choices === 'string' ? q.choices.split('\n').filter(Boolean) : q.choices,
    }));
  }
  return {
    template: tpl,
    hosts: hosts?.results.map((h) => ({ name: h.name, enabled: h.enabled })) ?? [],
    hostsTotal: hosts?.count ?? 0,
    askLimit: Boolean(launch.ask_limit_on_launch),
    survey,
    blocking: {
      // Senhas de credencial pedidas no launch não são suportadas pelo cockpit.
      passwords: launch.passwords_needed_to_start ?? [],
    },
    launchEnabled: config.launchEnabled,
  };
}

export async function launch(kind: TemplateKind, id: number, body: { limit?: string; extra_vars?: Record<string, unknown> }) {
  const payload: Record<string, unknown> = {};
  if (body.limit) payload.limit = body.limit;
  if (body.extra_vars && Object.keys(body.extra_vars).length) payload.extra_vars = body.extra_vars;
  const r = await awx.post<{ id?: number; job?: number; workflow_job?: number }>(`${base(kind)}/${id}/launch/`, payload);
  return { jobId: r.id ?? r.job ?? r.workflow_job ?? null };
}

export async function jobStatus(id: number) {
  const r = await awx.get<AwxList<{ id: number; status: string; elapsed: number; started: string | null; finished: string | null }>>(
    '/api/v2/unified_jobs/',
    { id },
  );
  return r.results[0] ?? null;
}

