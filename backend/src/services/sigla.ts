import { snow } from '../clients/servicenow.js';
import { dtConfigured, tenantsFor } from '../clients/dynatrace.js';
import { cached } from '../cache.js';
import { listClients } from './snowClients.js';
import { monthly } from './availability.js';
import { summary as mttrSummary } from './mttr.js';
import { listTemplates } from './automations.js';
import { dynatraceProblems, listChanges, listOpenIncidents } from './agent/tools.js';

/**
 * Consulta de Sigla: aqui a "sigla" é o cliente (company do ServiceNow).
 * O painel é determinístico (regras fixas, sem LLM). RCA fica desativado: será um agente separado.
 */

export type Health = 'healthy' | 'attention' | 'critical' | 'nodata';
const RANK: Record<Health, number> = { critical: 3, attention: 2, healthy: 1, nodata: 0 };
const worst = (list: Health[]) => list.reduce<Health>((a, b) => (RANK[b] > RANK[a] ? b : a), 'nodata');

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
/** "Healthcheck - Cliente A (Portal)" casa com "Cliente A"; "Cliente B" com "Cliente B Brasil". */
const matchesClient = (sigla: string, client: string) => {
  const a = norm(sigla.replace(/\(.*?\)/g, ''));
  const b = norm(client);
  return Boolean(a) && (a.includes(b) || b.includes(a));
};

interface Component {
  id: string;
  title: string;
  status: Health;
  summary: string;
  metrics: { label: string; value: string; status?: Health }[];
  source: string;
}

interface Action {
  priority: 1 | 2 | 3;
  text: string;
  ref?: string;
}

const fmtMin = (min: number | null) => {
  if (min == null) return '—';
  const h = Math.floor(min / 60);
  return h ? `${h}h ${min % 60}min` : `${min}min`;
};

export async function siglaDashboard(client: string) {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const settle = <T>(p: Promise<T>) => p.then((v) => ({ ok: true as const, v })).catch((e: Error) => ({ ok: false as const, e: e.message }));

  const [inc, chg, avail, mttr, tpls, probs] = await Promise.all([
    settle(listOpenIncidents({ client, limit: 50 })),
    settle(listChanges({ client, days: 7, limit: 50 })),
    settle(monthly(year, month, [client])),
    settle(mttrSummary({ year, month, clients: [client] })),
    settle(listTemplates()),
    tenantsFor(client).length ? settle(dynatraceProblems({ status: 'OPEN', hours: 72, client })) : Promise.resolve({ ok: false as const, e: dtConfigured() ? 'Tenant Dynatrace deste cliente não configurado (DT_<TENANT>_URL/TOKEN/CLIENTS)' : 'Dynatrace não configurado (DT_<CLIENTE>_URL/TOKEN)' }),
  ]);

  const components: Component[] = [];
  const actions: Action[] = [];

  // Incidentes
  if (inc.ok) {
    const byP = (p: string) => inc.v.incidentes.filter((i) => i.prioridade.startsWith(p)).length;
    const p1 = byP('1');
    const p2 = byP('2');
    const st: Health = p1 ? 'critical' : p2 || inc.v.total > 20 ? 'attention' : 'healthy';
    components.push({
      id: 'incidents',
      title: 'Incidentes (ServiceNow)',
      status: st,
      summary: `${inc.v.total} incidente(s) aberto(s) — ${p1} crítico(s), ${p2} alto(s).`,
      metrics: [
        { label: 'Abertos (90d)', value: String(inc.v.total) },
        { label: 'Críticos (P1)', value: String(p1), status: p1 ? 'critical' : 'healthy' },
        { label: 'Altos (P2)', value: String(p2), status: p2 ? 'attention' : 'healthy' },
        { label: 'Eventos automáticos', value: String(inc.v.incidentes.filter((i) => i.origem === 'Automatic Event').length) },
      ],
      source: 'incident (active, New/In Progress/On Hold, últimos 90 dias)',
    });
    for (const i of inc.v.incidentes.filter((x) => /^[12]/.test(x.prioridade)).slice(0, 4)) {
      actions.push({ priority: i.prioridade.startsWith('1') ? 1 : 2, text: `Tratar ${i.numero} (${i.prioridade}): ${i.descricao}`, ref: i.numero });
    }
  } else components.push({ id: 'incidents', title: 'Incidentes (ServiceNow)', status: 'nodata', summary: inc.e, metrics: [], source: 'incident' });

  // Disponibilidade
  if (avail.ok && avail.v.rows[0]) {
    const r = avail.v.rows[0];
    const st: Health = r.status === 'red' ? 'critical' : r.status === 'amber' ? 'attention' : r.status === 'green' ? 'healthy' : 'nodata';
    components.push({
      id: 'availability',
      title: 'Disponibilidade (mês)',
      status: st,
      summary: `${r.operationalPct ?? '—'}% operacional no mês, ${fmtMin(r.downtimeMin)} indisponível.`,
      metrics: [
        { label: 'Operacional (mês)', value: `${r.operationalPct ?? '—'}%`, status: st },
        { label: 'Média anual', value: `${r.annualPct ?? '—'}%` },
        { label: 'Tempo indisponível', value: fmtMin(r.downtimeMin) },
        { label: 'Incidentes c/ indisponibilidade', value: String(r.incidents) },
      ],
      source: 'Mapa de Disponibilidade',
    });
    if (st !== 'healthy') actions.push({ priority: st === 'critical' ? 1 : 2, text: `Disponibilidade do mês em ${r.operationalPct}% — abaixo da meta de ${avail.v.thresholds.green}%. Revisar incidentes de indisponibilidade.` });
  } else components.push({ id: 'availability', title: 'Disponibilidade (mês)', status: 'nodata', summary: avail.ok ? 'Sem dados no mês.' : avail.e, metrics: [], source: 'Mapa de Disponibilidade' });

  // MTTR
  if (mttr.ok) {
    const d = mttr.v.changes.mttrPct;
    const st: Health = mttr.v.current.mttrMin == null ? 'nodata' : d != null && d > 25 ? 'attention' : 'healthy';
    components.push({
      id: 'mttr',
      title: 'Eficiência (MTTR)',
      status: st,
      summary: `MTTR ${fmtMin(mttr.v.current.mttrMin)} no mês${d != null ? ` (${d > 0 ? '+' : ''}${d}% vs mês anterior)` : ''}.`,
      metrics: [
        { label: 'MTTR atual', value: fmtMin(mttr.v.current.mttrMin) },
        { label: 'MTTR anterior', value: fmtMin(mttr.v.previous.mttrMin) },
        { label: 'FCR', value: `${mttr.v.current.fcrPct ?? '—'}%` },
        { label: 'Automação', value: `${mttr.v.current.automationPct ?? '—'}%` },
      ],
      source: 'Eficiência operacional',
    });
    if (st === 'attention') actions.push({ priority: 3, text: `MTTR subiu ${d}% em relação ao mês anterior.` });
  } else components.push({ id: 'mttr', title: 'Eficiência (MTTR)', status: 'nodata', summary: mttr.e, metrics: [], source: 'Eficiência operacional' });

  // Mudanças 7d
  if (chg.ok) {
    components.push({
      id: 'changes',
      title: 'Mudanças (7d)',
      status: 'healthy',
      summary: chg.v.length ? `${chg.v.length} mudança(s) com início nos últimos 7 dias.` : 'Nenhuma mudança nos últimos 7 dias.',
      metrics: [
        { label: 'Mudanças (7d)', value: String(chg.v.length) },
        { label: 'Risco alto', value: String(chg.v.filter((c) => /high|alto/i.test(c.risco)).length) },
      ],
      source: 'change_request',
    });
  } else components.push({ id: 'changes', title: 'Mudanças (7d)', status: 'nodata', summary: chg.e, metrics: [], source: 'change_request' });

  // Health check (AWX)
  if (tpls.ok) {
    const hc = tpls.v.filter((t) => t.isHealthCheck && matchesClient(t.sigla, client));
    const failed = hc.filter((t) => t.lastStatus === 'failed' || t.lastStatus === 'error');
    components.push({
      id: 'healthcheck',
      title: 'Health Check (AWX)',
      status: !hc.length ? 'nodata' : failed.length ? 'attention' : 'healthy',
      summary: !hc.length ? 'Nenhum template de health check associado a este cliente.' : failed.length ? `${failed.length} health check(s) com falha na última execução.` : 'Última execução com sucesso.',
      metrics: hc.map((t) => ({ label: t.name, value: t.lastStatus ?? '—', status: t.lastStatus === 'successful' ? ('healthy' as const) : t.lastStatus ? ('attention' as const) : ('nodata' as const) })),
      source: 'AWX job templates',
    });
    for (const t of failed) actions.push({ priority: 2, text: `Health check "${t.name}" falhou na última execução (job #${t.lastJobId}).`, ref: `#${t.lastJobId}` });
  } else components.push({ id: 'healthcheck', title: 'Health Check (AWX)', status: 'nodata', summary: tpls.e, metrics: [], source: 'AWX' });

  // Alertas Dynatrace
  const alerts = probs.ok ? probs.v.problemas : [];
  components.push({
    id: 'alerts',
    title: 'Alertas (Dynatrace)',
    status: !probs.ok ? 'nodata' : alerts.length ? 'attention' : 'healthy',
    summary: !probs.ok ? probs.e : alerts.length ? `${alerts.length} problem(s) aberto(s) relacionados ao cliente.` : 'Nenhum problem aberto relacionado.',
    metrics: probs.ok ? [{ label: 'Problems abertos (72h)', value: String(alerts.length) }] : [],
    source: `Dynatrace Problems API${probs.ok ? ` · tenant ${probs.v.tenants.join(', ')}` : ''}`,
  });
  for (const p of ['Infraestrutura (hosts)', 'Serviços', 'Kubernetes', 'SLO / SLI', 'Monitoração sintética']) {
    components.push({ id: norm(p), title: p, status: 'nodata', summary: dtConfigured() ? 'Mapeamento cliente → entidades do Dynatrace ainda não definido.' : 'Dynatrace não configurado.', metrics: [], source: 'Dynatrace' });
  }

  const overall = worst(components.map((c) => c.status));
  const reason = components.filter((c) => c.status === overall && overall !== 'healthy').map((c) => c.title).join(', ');
  actions.sort((a, b) => a.priority - b.priority);

  return {
    client,
    status: overall,
    headline: overall === 'healthy' ? 'Nenhum componente em atenção ou crítico.' : overall === 'nodata' ? 'Sem dados suficientes.' : `${overall === 'critical' ? 'Crítico' : 'Atenção'}: ${reason}.`,
    actions: actions.slice(0, 8),
    components,
    alerts: alerts.map((a) => ({ ...a, rcaEnabled: false })),
    openIncidents: inc.ok ? inc.v.incidentes.slice(0, 15) : [],
    generatedAt: new Date().toISOString(),
  };
}

/** Ranking de todos os clientes por status (sem Dynatrace, para ser rápido). */
export function siglaRanking(force = false) {
  return cached(
    'sigla:ranking',
    5 * 60_000,
    async () => {
      const now = new Date();
      const [clients, avail, tpls] = await Promise.all([listClients(), monthly(now.getFullYear(), now.getMonth() + 1), listTemplates().catch(() => [])]);
      const stats = await snow.get<{ result: { stats: { count: string }; groupby_fields: { field: string; value: string; display_value: string }[] }[] }>('/api/now/stats/incident', {
        sysparm_count: 'true',
        sysparm_group_by: 'company,priority',
        sysparm_display_value: 'all',
        sysparm_query: 'active=true^stateIN1,2,3^opened_at>=javascript:gs.daysAgoStart(90)',
      });
      const open = new Map<string, { total: number; p1: number; p2: number }>();
      for (const r of stats.result) {
        const name = (r.groupby_fields.find((f) => f.field === 'company')?.display_value ?? '').trim();
        const p = r.groupby_fields.find((f) => f.field === 'priority')?.value;
        const e = open.get(name) ?? { total: 0, p1: 0, p2: 0 };
        const n = Number(r.stats.count);
        e.total += n;
        if (p === '1') e.p1 += n;
        if (p === '2') e.p2 += n;
        open.set(name, e);
      }
      const rows = clients.map((c) => {
        const o = open.get(c.name) ?? { total: 0, p1: 0, p2: 0 };
        const a = avail.rows.find((r) => r.client === c.name);
        const hc = tpls.filter((t) => t.isHealthCheck && matchesClient(t.sigla, c.name));
        const hcFailed = hc.filter((t) => t.lastStatus === 'failed' || t.lastStatus === 'error').length;
        const reasons: { status: Health; text: string }[] = [];
        if (o.p1) reasons.push({ status: 'critical', text: `${o.p1} incidente(s) crítico(s) aberto(s)` });
        if (a?.status === 'red') reasons.push({ status: 'critical', text: `Disponibilidade do mês ${a.operationalPct}%` });
        if (o.p2) reasons.push({ status: 'attention', text: `${o.p2} incidente(s) alto(s) aberto(s)` });
        if (a?.status === 'amber') reasons.push({ status: 'attention', text: `Disponibilidade do mês ${a.operationalPct}%` });
        if (hcFailed) reasons.push({ status: 'attention', text: `${hcFailed} health check(s) com falha` });
        const status: Health = reasons.length ? worst(reasons.map((r) => r.status)) : 'healthy';
        return {
          client: c.name,
          status,
          reason: reasons.length ? reasons.map((r) => r.text).join(' • ') : 'Nenhum componente em atenção ou crítico.',
          openIncidents: o.total,
          availabilityPct: a?.operationalPct ?? null,
          coverage: { servicenow: true, awx: hc.length > 0, dynatrace: tenantsFor(c.name).length > 0 },
        };
      });
      rows.sort((a, b) => RANK[b.status] - RANK[a.status] || b.openIncidents - a.openIncidents);
      return { rows, generatedAt: new Date().toISOString() };
    },
    force,
  );
}

