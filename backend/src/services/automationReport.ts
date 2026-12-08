import { awxGetAll } from '../clients/awx.js';
import { cached } from '../cache.js';
import { classify } from './history.js';

interface AwxJob {
  id: number;
  name: string;
  status: string;
  created: string;
  elapsed: number;
  launch_type: string;
  summary_fields?: { organization?: { name: string }; inventory?: { name: string } };
}

const TZ_OFFSET_MS = 3 * 3600_000;
const dayKey = (iso: string) => new Date(Date.parse(iso) - TZ_OFFSET_MS).toISOString().slice(0, 10);

export interface ReportQuery {
  from: string; // ISO
  to: string; // ISO
  template?: string;
  inventory?: string;
}

function fetchJobs(from: string, to: string, force = false) {
  return cached(
    `awx-report:${from}:${to}`,
    2 * 60_000,
    () =>
      awxGetAll<AwxJob>(
        '/api/v2/unified_jobs/',
        { type: 'job,workflow_job', created__gte: from, created__lt: to, not__launch_type: 'workflow', order_by: 'created' },
        100,
      ),
    force,
  );
}

/** Relatório de execuções do AWX no período: KPIs, série diária e top templates/inventários. */
export async function automationReport(q: ReportQuery, force = false) {
  const all = await fetchJobs(q.from, q.to, force);
  const jobs = all.filter((j) => (!q.template || j.name === q.template) && (!q.inventory || j.summary_fields?.inventory?.name === q.inventory));

  const count = (s: string[]) => jobs.filter((j) => s.includes(j.status)).length;
  const success = count(['successful']);
  const failed = count(['failed']);
  const errors = count(['error']);
  const canceled = count(['canceled']);
  const finished = jobs.filter((j) => ['successful', 'failed', 'error', 'canceled'].includes(j.status));
  const avgSec = finished.length ? finished.reduce((a, j) => a + (j.elapsed || 0), 0) / finished.length : null;

  // Série diária contínua (dias sem execução = 0).
  const days: { day: string; total: number; failed: number; success: number }[] = [];
  const start = Date.parse(q.from);
  const end = Math.min(Date.parse(q.to), Date.now());
  const byDay = new Map<string, { total: number; failed: number; success: number }>();
  for (const j of jobs) {
    const k = dayKey(j.created);
    const d = byDay.get(k) ?? { total: 0, failed: 0, success: 0 };
    d.total++;
    if (j.status === 'failed' || j.status === 'error') d.failed++;
    if (j.status === 'successful') d.success++;
    byDay.set(k, d);
  }
  for (let t = start; t < end; t += 86_400_000) {
    const k = dayKey(new Date(t).toISOString());
    if (days.at(-1)?.day === k) continue;
    days.push({ day: k, ...(byDay.get(k) ?? { total: 0, failed: 0, success: 0 }) });
  }

  const top = (key: (j: AwxJob) => string | undefined) => {
    const m = new Map<string, { name: string; success: number; failed: number; total: number }>();
    for (const j of jobs) {
      const k = key(j) || 'N/A';
      const e = m.get(k) ?? { name: k, success: 0, failed: 0, total: 0 };
      e.total++;
      if (j.status === 'successful') e.success++;
      if (j.status === 'failed' || j.status === 'error') e.failed++;
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.total - a.total).slice(0, 10);
  };

  const byType = { healthCheck: jobs.filter((j) => classify(j.name) === 'Health Check').length, remediation: jobs.filter((j) => classify(j.name) !== 'Health Check').length };

  return {
    kpis: {
      total: jobs.length,
      success,
      failed,
      errors,
      canceled,
      successPct: finished.length ? Math.round((1000 * success) / finished.length) / 10 : null,
      failedPct: jobs.length ? Math.round((1000 * failed) / jobs.length) / 10 : null,
      avgDurationSec: avgSec == null ? null : Math.round(avgSec),
    },
    byType,
    days,
    topTemplates: top((j) => j.name),
    topInventories: top((j) => j.summary_fields?.inventory?.name),
    options: {
      templates: [...new Set(all.map((j) => j.name))].sort(),
      inventories: [...new Set(all.map((j) => j.summary_fields?.inventory?.name).filter((x): x is string => Boolean(x)))].sort(),
    },
    updatedAt: new Date().toISOString(),
  };
}
