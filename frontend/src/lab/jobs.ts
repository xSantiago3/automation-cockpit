import { cases } from './engine';
import { clients, day, stamp, tickets } from './dataset';
import type { AutomationTemplate } from '../lib/automation';
const names = cases.map((c) => c[9]);
const project = 'Command Center',
  inventory = 'Loja virtual',
  organization = 'Engineering Lab';
type Param = Record<string, string | number | undefined>;
function job(id: number, index: number, start: number, client: string, manual = false) {
  const elapsed = manual ? 2 : 3 + (id % 32);
  return {
    id,
    automation: names[index],
    jobType: 'job',
    area: 'SRE',
    type: 'Autorremediação',
    launchType: manual ? 'manual' : 'scheduled',
    started: stamp(start),
    finished: stamp(start + elapsed * 1000),
    elapsed,
    status: !manual && id % 17 === 4 ? 'failed' : 'successful',
    sigla: client,
    executedBy: manual ? 'Visitante' : 'AWX',
    children: [],
  };
}
const history = tickets.filter((t) => t.automated).map((t, i) => job(8000 - i, t.index, Date.parse(t.openedAt), t.client));
function visible() {
  return history.map((j) => (Date.parse(j.finished) > Date.now() ? { ...j, status: 'running', finished: null } : j));
}
function templates(): AutomationTemplate[] {
  const jobs = visible();
  return names.map((name, i) => {
    const last = jobs.find((j) => j.automation === name)!;
    return {
      name,
      kind: 'job',
      id: i + 1,
      description: cases[i][1],
      isHealthCheck: false,
      project,
      organization,
      projectId: 1,
      inventory,
      inventoryId: 1,
      totalHosts: 1,
      playbook: name + '.yml',
      labels: [cases[i][0]],
      lastRun: last.started,
      lastStatus: last.status,
      lastJobId: last.id,
      currentJob: last.status === 'running' ? { id: last.id, status: 'running' } : null,
      nextRun: null,
      sigla: last.sigla,
    };
  });
}
export function jobApi(path: string, q: Param, post: boolean) {
  const parts = path.split('/');
  const id = Number(parts[4]);
  if (path === '/api/automations') return { items: templates(), projects: [project], organizations: [organization] };
  if (path === '/api/automations/running') return { count: visible().filter((j) => j.status === 'running').length };
  if (path.startsWith('/api/automations/jobs/')) return visible().find((j) => j.id === id);
  if (path.endsWith('/launch')) {
    const template = templates().find((t) => t.id === id);
    if (!template) throw Error('Template desconhecido');
    if (!post)
      return {
        template,
        hosts: [{ name: cases[id - 1][0], enabled: true }],
        hostsTotal: 1,
        askLimit: false,
        survey: [],
        launchEnabled: true,
        blocking: { passwords: [] },
      };
    const j = job(history[0].id + 1, id - 1, Date.now(), clients[0], true);
    history.unshift(j);
    return { jobId: j.id };
  }
  if (path === '/api/history/options') return { healthchecks: [], remediations: names, areas: ['SRE'] };
  if (path.startsWith('/api/history/')) {
    const item = visible().find((j) => j.id === Number(parts[3]));
    if (!item) throw Error('Job desconhecido');
    return path.endsWith('/stdout') ? 'DEMO · ' + item.automation + '\nTASK [health_check] · ' + item.status : item;
  }
  const to = q.to ? Date.parse(String(q.to)) : Date.now() + 1;
  const from = q.from ? Date.parse(String(q.from)) : to - Number(q.days || 30) * day;
  const filter = q.template || q.remediation;
  const jobs = visible().filter(
    (j) =>
      Date.parse(j.started) >= from &&
      Date.parse(j.started) < to &&
      (!q.types || String(q.types).includes(j.type)) &&
      (!filter || j.automation === filter) &&
      (!q.sigla || j.sigla === q.sigla),
  );
  const page = Number(q.page || 1),
    pageSize = Number(q.pageSize || 10);
  if (path === '/api/history') return { page, pageSize, count: jobs.length, results: jobs.slice((page - 1) * pageSize, page * pageSize) };
  const aggregate = (items: typeof jobs) => ({
    total: items.length,
    success: items.filter((j) => j.status === 'successful').length,
    failed: items.filter((j) => j.status === 'failed').length,
  });
  const totals = aggregate(jobs),
    total = totals.total;
  const by = (get: (j: (typeof jobs)[number]) => string) =>
    Array.from(new Set(jobs.map(get)), (name) => ({ name, ...aggregate(jobs.filter((j) => get(j) === name)) })).sort(
      (a, b) => b.total - a.total,
    );
  const days = by((j) => j.started.slice(0, 10))
    .map(({ name, ...d }) => ({ ...d, day: name }))
    .sort((a, b) => a.day.localeCompare(b.day));
  return {
    metric: 'custom.automation.jobs.count',
    days,
    kpis: {
      ...totals,
      errors: 0,
      canceled: 0,
      successPct: total ? (100 * totals.success) / total : null,
      failedPct: total ? (100 * totals.failed) / total : null,
      avgDurationSec: total ? jobs.reduce((a, j) => a + j.elapsed, 0) / total : null,
    },
    topTemplates: by((j) => j.automation),
    topInventories: by(() => inventory),
    topSiglas: by((j) => j.sigla),
    options: { templates: names, inventories: [inventory], siglas: clients },
    byType: { healthCheck: 0, remediation: total },
  };
}
