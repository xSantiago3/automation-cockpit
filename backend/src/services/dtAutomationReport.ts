import { tenant as dtTenant, tenantsFor } from '../clients/dynatrace.js';
import { UpstreamError, type HttpClient } from '../clients/http.js';

/**
 * Relatório de automações a partir de métricas customizadas do Dynatrace.
 * Contrato esperado (configurável por env):
 *  - DT_AUTOMATION_METRIC          (padrão custom.automation.jobs.count)    — contador de execuções
 *  - DT_AUTOMATION_DURATION_METRIC (padrão custom.automation.jobs.duration) — duração em segundos (opcional)
 *  - dimensões: status (successful/failed/error/canceled), template, sigla
 *  - Tenant: o do cliente filtrado (sigla); sem filtro, DT_AUTOMATION_TENANT ou o primeiro tenant configurado
 */
const COUNT = () => process.env.DT_AUTOMATION_METRIC || 'custom.automation.jobs.count';
const DURATION = () => process.env.DT_AUTOMATION_DURATION_METRIC || 'custom.automation.jobs.duration';

interface MetricSeries {
  dimensionMap: Record<string, string>;
  timestamps: number[];
  values: (number | null)[];
}
interface QueryResult {
  result: { metricId: string; data: MetricSeries[] }[];
}

function filterExpr(sigla?: string, template?: string) {
  const f: string[] = [];
  if (sigla) f.push(`eq("sigla","${sigla.replace(/"/g, '')}")`);
  if (template) f.push(`eq("template","${template.replace(/"/g, '')}")`);
  return f.length ? `:filter(and(${f.join(',')}))` : '';
}

async function query(dynatrace: HttpClient, selector: string, from: string, to: string, resolution: string) {
  const r = await dynatrace.get<QueryResult>('/api/v2/metrics/query', { metricSelector: selector, from, to, resolution });
  return r.result[0]?.data ?? [];
}

const sum = (v: (number | null)[]) => v.reduce<number>((a, x) => a + (x ?? 0), 0);

export async function dynatraceAutomationReport(q: { from: string; to: string; sigla?: string; template?: string }) {
  const dynatrace = (q.sigla && tenantsFor(q.sigla).find((t) => t.clients.length)) || dtTenant(process.env.DT_AUTOMATION_TENANT);
  const dt = dynatrace.client;
  const f = filterExpr(q.sigla, q.template);

  // Confere que a métrica existe antes de montar o relatório, com mensagem clara.
  const meta = await dt.get<{ totalCount: number }>('/api/v2/metrics', { metricSelector: COUNT(), pageSize: 1 });
  if (!meta.totalCount) throw new UpstreamError('Dynatrace', 404, `métrica ${COUNT()} não encontrada neste ambiente (ajuste DT_AUTOMATION_METRIC)`);

  const [byStatus, byDay, bySigla, byTemplate] = await Promise.all([
    query(dt, `${COUNT()}${f}:splitBy("status"):sum:fold(sum)`, q.from, q.to, 'Inf'),
    query(dt, `${COUNT()}${f}:splitBy("status"):sum`, q.from, q.to, '1d'),
    query(dt, `${COUNT()}${f}:splitBy("sigla","status"):sum:fold(sum)`, q.from, q.to, 'Inf'),
    query(dt, `${COUNT()}${f}:splitBy("template"):sum:fold(sum)`, q.from, q.to, 'Inf'),
  ]);
  const dur = await query(dt, `${DURATION()}${f}:avg:fold(avg)`, q.from, q.to, 'Inf').catch(() => []);

  const st = (s: string) => sum(byStatus.filter((d) => d.dimensionMap.status === s).flatMap((d) => d.values));
  const total = sum(byStatus.flatMap((d) => d.values));
  const success = st('successful');
  const failed = st('failed');

  const dayMap = new Map<number, { total: number; failed: number }>();
  for (const s of byDay) {
    s.timestamps.forEach((t, i) => {
      const e = dayMap.get(t) ?? { total: 0, failed: 0 };
      e.total += s.values[i] ?? 0;
      if (s.dimensionMap.status === 'failed' || s.dimensionMap.status === 'error') e.failed += s.values[i] ?? 0;
      dayMap.set(t, e);
    });
  }

  const siglas = new Map<string, { name: string; success: number; failed: number; total: number }>();
  for (const s of bySigla) {
    const name = s.dimensionMap.sigla || 'N/A';
    const e = siglas.get(name) ?? { name, success: 0, failed: 0, total: 0 };
    const v = sum(s.values);
    e.total += v;
    if (s.dimensionMap.status === 'successful') e.success += v;
    if (s.dimensionMap.status === 'failed' || s.dimensionMap.status === 'error') e.failed += v;
    siglas.set(name, e);
  }

  return {
    kpis: {
      total,
      success,
      failed,
      errors: st('error'),
      canceled: st('canceled'),
      successPct: total ? Math.round((1000 * success) / total) / 10 : null,
      failedPct: total ? Math.round((1000 * failed) / total) / 10 : null,
      avgDurationSec: dur[0]?.values[0] != null ? Math.round(dur[0].values[0]!) : null,
    },
    days: [...dayMap].sort((a, b) => a[0] - b[0]).map(([t, v]) => ({ day: new Date(t - 3 * 3600_000).toISOString().slice(0, 10), ...v, success: v.total - v.failed })),
    topSiglas: [...siglas.values()].sort((a, b) => b.total - a.total).slice(0, 10),
    options: {
      siglas: [...siglas.keys()].sort(),
      templates: byTemplate.map((d) => d.dimensionMap.template).filter(Boolean).sort(),
    },
    metric: COUNT(),
    updatedAt: new Date().toISOString(),
  };
}
