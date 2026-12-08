import { snow } from '../../clients/servicenow.js';
import { awx, type AwxList } from '../../clients/awx.js';
import { active as dtActive, dqlStr, dtConfigured, tenant as dtTenant, tenantsFor, type DtTenant } from '../../clients/dynatrace.js';
import { UpstreamError } from '../../clients/http.js';
import { config } from '../../config.js';
import { resolveClientIds, listClients } from '../snowClients.js';
import { monthly } from '../availability.js';
import { summary as mttrSummary } from '../mttr.js';
import { proposalForAgent } from '../proposal.js';

/** Ferramentas SOMENTE LEITURA usadas pelo agente (e pela Consulta de Sigla). */

type Json = Record<string, unknown>;
type Field = { value: string; display_value: string };

const OPEN_WINDOW_DAYS = 90; // ignora backlog antigo nunca fechado

async function companyFilter(client?: string) {
  if (!client) return '';
  const ids = await resolveClientIds([client]);
  return ids?.length ? `^companyIN${ids.join(',')}` : '^company=__nenhum__';
}

const v = (f: Field | undefined) => f?.display_value ?? '';

export async function listOpenIncidents(args: { client?: string; priorityMax?: number; limit?: number }) {
  const q =
    `active=true^stateIN1,2,3^opened_at>=javascript:gs.daysAgoStart(${OPEN_WINDOW_DAYS})` +
    (await companyFilter(args.client)) +
    (args.priorityMax ? `^priority<=${args.priorityMax}` : '') +
    '^ORDERBYpriority^ORDERBYDESCopened_at';
  const r = await snow.get<{ result: Record<string, Field>[] }>('/api/now/table/incident', {
    sysparm_query: q,
    sysparm_fields: 'number,short_description,priority,state,company,assignment_group,opened_at,contact_type,u_availability',
    sysparm_display_value: 'all',
    sysparm_exclude_reference_link: 'true',
    sysparm_limit: Math.min(args.limit ?? 20, 50),
  });
  const count = await snow.get<{ result: { stats: { count: string } } }>('/api/now/stats/incident', { sysparm_count: 'true', sysparm_query: q.split('^ORDERBY')[0] });
  return {
    total: Number(count.result.stats.count),
    janela: `abertos nos últimos ${OPEN_WINDOW_DAYS} dias`,
    incidentes: r.result.map((i) => ({
      numero: v(i.number),
      descricao: v(i.short_description),
      prioridade: v(i.priority),
      estado: v(i.state),
      cliente: v(i.company),
      grupo: v(i.assignment_group),
      aberto_em: v(i.opened_at),
      origem: v(i.contact_type),
      disponibilidade: v(i.u_availability),
    })),
  };
}

export async function listChanges(args: { client?: string; days?: number; limit?: number }) {
  const days = Math.min(args.days ?? 7, 60);
  const q = `start_date>=javascript:gs.daysAgoStart(${days})${await companyFilter(args.client)}^stateNOT IN-4^ORDERBYDESCstart_date`;
  const r = await snow.get<{ result: Record<string, Field>[] }>('/api/now/table/change_request', {
    sysparm_query: q,
    sysparm_fields: 'number,short_description,state,company,start_date,end_date,type,risk',
    sysparm_display_value: 'all',
    sysparm_exclude_reference_link: 'true',
    sysparm_limit: Math.min(args.limit ?? 20, 50),
  });
  return r.result.map((c) => ({ numero: v(c.number), descricao: v(c.short_description), estado: v(c.state), cliente: v(c.company), inicio: v(c.start_date), fim: v(c.end_date), tipo: v(c.type), risco: v(c.risk) }));
}

export async function recentAwxJobs(args: { hours?: number; status?: string; nameContains?: string }) {
  const since = new Date(Date.now() - Math.min(args.hours ?? 24, 24 * 14) * 3600_000).toISOString();
  const r = await awx.get<AwxList<{ id: number; name: string; status: string; started: string; elapsed: number; launch_type: string }>>('/api/v2/unified_jobs/', {
    created__gte: since,
    not__launch_type: 'workflow',
    status: args.status,
    name__icontains: args.nameContains,
    order_by: '-created',
    page_size: 30,
  });
  return { total: r.count, jobs: r.results.map((j) => ({ id: j.id, nome: j.name, status: j.status, inicio: j.started, duracao_s: Math.round(j.elapsed), tipo: j.launch_type })) };
}

export async function dynatraceProblems(args: { status?: 'OPEN' | 'CLOSED'; hours?: number; text?: string; tenant?: string; client?: string }) {
  if (!dtConfigured()) throw new UpstreamError('Dynatrace', 503, 'nenhum tenant configurado (DT_<CLIENTE>_URL/TOKEN)');
  const list = args.tenant ? [dtTenant(args.tenant)] : tenantsFor(args.client);
  const results = await Promise.allSettled(
    list.map(async (t) => {
      // Tenant dedicado ao cliente: tudo nele já é do cliente. Tenant compartilhado: filtra pelo nome do cliente.
      const text = args.text ?? (args.client && !t.clients.length ? args.client : undefined);
      const hours = Math.min(args.hours ?? 24, 24 * 30);
      if (t.mode === 'platform') return problemsDql(t, args.status ?? 'OPEN', hours, text);
      const sel = [`status("${args.status ?? 'OPEN'}")`];
      if (text) sel.push(`text("${text.replace(/"/g, '')}")`);
      const r = await t.client.get<{ totalCount: number; problems: Json[] }>('/api/v2/problems', {
        from: `now-${hours}h`,
        problemSelector: sel.join(','),
        pageSize: 30,
        fields: '+evidenceDetails',
      });
      return r.problems.map((p) => ({
        tenant: t.id,
        id: p.displayId as string,
        problemId: p.problemId as string,
        titulo: p.title as string,
        severidade: p.severityLevel as string,
        impacto: p.impactLevel as string,
        status: p.status as string,
        inicio: new Date(p.startTime as number).toISOString(),
        entidades: ((p.affectedEntities as Json[]) ?? []).map((e) => e.name as string).slice(0, 5),
        causa_raiz: ((p.rootCauseEntity as Json | null)?.name as string) ?? null,
      }));
    }),
  );
  const falhas = results.flatMap((r, i) => (r.status === 'rejected' ? [`${list[i].id}: ${(r.reason as Error).message}`] : []));
  if (falhas.length === list.length && list.length) throw new UpstreamError('Dynatrace', 502, falhas.join(' | '));
  const problemas = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])).sort((a, b) => b.inicio.localeCompare(a.inicio));
  return { total: problemas.length, tenants: list.map((t) => t.id), problemas, ...(falhas.length ? { falhas } : {}) };
}

/** Problems pelo Grail (tenant de plataforma). Cada problem tem várias versões: fica a mais recente. */
async function problemsDql(t: DtTenant, status: 'OPEN' | 'CLOSED', hours: number, text?: string) {
  const q = [
    `fetch dt.davis.problems, from:now()-${hours}h`,
    'filter not(dt.davis.is_duplicate)',
    'sort timestamp desc',
    'dedup event.id',
    `filter event.status == ${status === 'OPEN' ? '"ACTIVE"' : '"CLOSED"'}`,
    ...(text ? [`filter contains(event.name, ${dqlStr(text)}, caseSensitive:false) or in(${dqlStr(text)}, affected_entity_names)`] : []),
    'sort event.start desc',
    'limit 30',
    'fields display_id, event.id, event.name, event.category, dt.davis.impact_level, event.status, event.start, affected_entity_names, root_cause_entity_name',
  ].join(' | ');
  const rows = await t.dql<Json>(q);
  const arr = (v: unknown) => (Array.isArray(v) ? (v as string[]) : v == null ? [] : [String(v)]);
  return rows.map((p) => ({
    tenant: t.id,
    id: String(p.display_id ?? ''),
    problemId: String(p['event.id'] ?? ''),
    titulo: String(p['event.name'] ?? ''),
    severidade: String(p['event.category'] ?? ''),
    impacto: arr(p['dt.davis.impact_level']).join(', '),
    status: p['event.status'] === 'ACTIVE' ? 'OPEN' : 'CLOSED',
    inicio: new Date(String(p['event.start'])).toISOString(),
    entidades: arr(p.affected_entity_names).slice(0, 5),
    causa_raiz: (p.root_cause_entity_name as string) ?? null,
  }));
}

async function problemDetail(t: DtTenant, problemId: string): Promise<Json | null> {
  if (t.mode === 'platform') {
    const key = problemId.startsWith('P-') ? 'display_id' : 'event.id';
    const rows = await t.dql<Json>(`fetch dt.davis.problems, from:now()-30d | filter ${key} == ${dqlStr(problemId)} | sort timestamp desc | limit 1`);
    return rows[0] ?? null;
  }
  try {
    return await t.client.get<Json>(`/api/v2/problems/${encodeURIComponent(problemId)}`, { fields: '+evidenceDetails,+impactAnalysis' });
  } catch (e) {
    if (e instanceof UpstreamError && (e.status === 404 || e.status === 400)) return null;
    throw e;
  }
}

/** Sem tenant, procura o problem em todos os tenants configurados. */
export async function dynatraceProblem(args: { problemId: string; tenant?: string }) {
  if (!dtConfigured()) throw new UpstreamError('Dynatrace', 503, 'nenhum tenant configurado (DT_<CLIENTE>_URL/TOKEN)');
  for (const t of args.tenant ? [dtTenant(args.tenant)] : dtActive()) {
    const p = await problemDetail(t, args.problemId);
    if (p) return { tenant: t.id, ...p };
  }
  throw new UpstreamError('Dynatrace', 404, `problem ${args.problemId} não encontrado em nenhum tenant`);
}

export async function availabilityOf(args: { client?: string; year?: number; month?: number }) {
  const now = new Date();
  const r = await monthly(args.year ?? now.getFullYear(), args.month ?? now.getMonth() + 1, args.client ? [args.client] : undefined);
  return { geral_pct: r.overallPct, clientes: r.rows.slice(0, 25).map((x) => ({ cliente: x.client, operacional_pct: x.operationalPct, indisponivel_min: x.downtimeMin, incidentes: x.incidents, media_anual_pct: x.annualPct, status: x.status })) };
}

export async function mttrOf(args: { client?: string; year?: number; month?: number }) {
  const now = new Date();
  const r = await mttrSummary({ year: args.year ?? now.getFullYear(), month: args.month ?? now.getMonth() + 1, clients: args.client ? [args.client] : undefined });
  return { atual: r.current, anterior: r.previous, variacoes: r.changes, insights: r.insights.map((i) => i.text) };
}

export async function clients() {
  return (await listClients()).map((c) => ({ cliente: c.name, incidentes_12m: c.incidents }));
}

/* ---------------------------------------------------------- definição p/ LLM */

interface ToolDef {
  name: string;
  description: string;
  parameters: Json;
  run: (args: Json) => Promise<unknown>;
}

const clientParam = { client: { type: 'string', description: 'Nome exato do cliente (company do ServiceNow). Use list_clients para ver os nomes.' } };

export const TOOLS: ToolDef[] = [
  { name: 'list_clients', description: 'Lista os clientes (company) com incidentes nos últimos 12 meses.', parameters: { type: 'object', properties: {} }, run: () => clients() },
  {
    name: 'list_open_incidents',
    description: 'Incidentes abertos (New/In Progress/On Hold) no ServiceNow, abertos nos últimos 90 dias, ordenados por prioridade.',
    parameters: { type: 'object', properties: { ...clientParam, priorityMax: { type: 'integer', description: '1=crítico ... 5=muito baixo; filtra prioridade <= valor' }, limit: { type: 'integer' } } },
    run: (a) => listOpenIncidents(a as never),
  },
  {
    name: 'list_changes',
    description: 'Mudanças (change_request) com início nos últimos N dias.',
    parameters: { type: 'object', properties: { ...clientParam, days: { type: 'integer', description: 'padrão 7' }, limit: { type: 'integer' } } },
    run: (a) => listChanges(a as never),
  },
  {
    name: 'availability',
    description: 'Disponibilidade mensal por cliente (Mapa de Disponibilidade).',
    parameters: { type: 'object', properties: { ...clientParam, year: { type: 'integer' }, month: { type: 'integer' } } },
    run: (a) => availabilityOf(a as never),
  },
  {
    name: 'mttr',
    description: 'MTTR, FCR e taxa de automação do mês vs mês anterior.',
    parameters: { type: 'object', properties: { ...clientParam, year: { type: 'integer' }, month: { type: 'integer' } } },
    run: (a) => mttrOf(a as never),
  },
  {
    name: 'awx_recent_jobs',
    description: 'Execuções recentes no AWX (health checks e automações).',
    parameters: { type: 'object', properties: { hours: { type: 'integer', description: 'janela em horas (padrão 24)' }, status: { type: 'string', enum: ['successful', 'failed', 'error', 'running', 'canceled'] }, nameContains: { type: 'string' } } },
    run: (a) => recentAwxJobs(a as never),
  },
  {
    name: 'dynatrace_list_problems',
    description: 'Problems do Dynatrace (abertos por padrão) na janela informada, em todos os tenants configurados ou em um específico.',
    parameters: { type: 'object', properties: { status: { type: 'string', enum: ['OPEN', 'CLOSED'] }, hours: { type: 'integer' }, text: { type: 'string', description: 'filtro de texto no título/entidade' }, tenant: { type: 'string', description: 'id do tenant (um por cliente, ex.: cliente_a); omitido = todos' }, client: { type: 'string', description: 'nome do cliente: consulta só o tenant dele' } } },
    run: (a) => dynatraceProblems(a as never),
  },
  {
    name: 'dynatrace_get_problem',
    description: 'Detalhes de um problem do Dynatrace (evidências, impacto, causa raiz).',
    parameters: { type: 'object', properties: { problemId: { type: 'string' }, tenant: { type: 'string', description: 'id do tenant; omitido = procura em todos' } }, required: ['problemId'] },
    run: (a) => dynatraceProblem(a as never),
  },
  {
    name: 'consultar_proposta',
    description:
      'Onde uma proposta (número de 6 a 12 dígitos) está parada e por quê: fase atual no workflow, mapa de fases com semáforo, erros e avanços da jornada (Dynatrace) e incidentes/robôs do ServiceNow que citam a proposta.',
    parameters: { type: 'object', properties: { proposta: { type: 'string' }, cliente: { type: 'string', description: 'cliente do ServiceNow (opcional; sem ele procura em todos os tenants)' } }, required: ['proposta'] },
    run: (a) => proposalForAgent(a as never),
  },
];

export async function runTool(name: string, args: Json) {
  const t = TOOLS.find((x) => x.name === name);
  if (!t) throw new Error(`ferramenta desconhecida: ${name}`);
  return t.run(args ?? {});
}

export const integrationsSummary = () => ({
  servicenow: Boolean(config.snow.url),
  awx: awx.configured,
  dynatrace: dtConfigured(),
  dynatraceTenants: dtActive().map((t) => t.id),
});
