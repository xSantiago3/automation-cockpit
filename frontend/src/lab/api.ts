import { availability, clients, color, journey, now, showcase, stamp, tickets, type Ticket } from './dataset';
import { jobApi } from './jobs';
import { impact, links } from './engine';
type Params = Record<string, string | number | undefined>;
function metrics(rows: Ticket[], from: Date, to: Date) {
  const a = rows.filter((r) => r.automated).length;
  const total = rows.length;
  return {
    from: from.toISOString(),
    to: to.toISOString(),
    total,
    resolved: total,
    automated: a,
    manual: total - a,
    mttrMin: total ? Math.round(rows.reduce((v, r) => v + r.durationMin, 0) / total) : null,
    fcrPct: total ? Math.round((a * 100) / total) : null,
    automationPct: total ? Math.round((a * 100) / total) : null,
  };
}
export function demo(path: string, q: Params = {}, body?: unknown): unknown {
  const generatedAt = stamp(Date.now()),
    year = Number(q.year || now.getFullYear()),
    month = Number(q.month || now.getMonth() + 1);
  const picked = clients.filter((c) => !q.clients || String(q.clients).split('|').includes(c));
  const rows = tickets.filter((r) => picked.includes(r.client));
  if (path === '/api/clients')
    return clients.map((name, i) => ({ name, ids: [String(i)], incidents: tickets.filter((r) => r.client === name).length }));
  if (path === '/api/robots/health')
    return {
      checkedAt: generatedAt,
      stalled: 0,
      robots: showcase(30, tickets).robots.map((r) => ({
        ...r,
        actions30d: r.actions,
        stalled: false,
        pendingCodes: [],
        thresholdHours: 24,
        silentHours: 0,
        lastActionAt: generatedAt,
      })),
    };
  if (path === '/api/journey/showcase') return showcase(Number(q.days || 30), rows);
  if (path === '/api/journey/search')
    return rows.filter((r) => (r.number + ' ' + r.description).toLowerCase().includes(String(q.q).toLowerCase())).slice(0, 12);
  if (path.startsWith('/api/journey/incident/')) {
    const t = tickets.find((r) => r.number === path.split('/').pop());
    if (!t) throw Error('Incidente fora da amostra.');
    return journey(t);
  }
  if (path.startsWith('/api/availability/')) {
    const months = Array.from({ length: year === now.getFullYear() ? now.getMonth() + 1 : 12 }, (_, i) => i + 1);
    const meta = { year, month, months, partialWeight: 0.5, thresholds: { green: 99.5, amber: 97.5 }, updatedAt: generatedAt };
    if (path.endsWith('/day'))
      return availability(year, month, String(q.client))
        .rows.filter((r) => new Date(r.openedAt).getDate() === Number(q.day))
        .map((r) => ({ ...r, availability: 'total', start: r.openedAt, end: r.resolvedAt, estimated: false, active: false }));
    const data = picked.map((client) => {
      const all = months.map((m) => availability(year, m, client));
      const annualPct = 100 * (1 - all.reduce((a, r) => a + r.downtimeMin, 0) / all.reduce((a, r) => a + r.period, 0));
      return {
        ...all[month - 1],
        client,
        annualPct,
        annualStatus: color(annualPct),
        months: all.map((r) => ({ month: r.month, pct: r.operationalPct, status: r.status })),
      };
    });
    if (path.endsWith('/annual')) return { ...meta, rows: data.map((r) => ({ ...r, status: r.annualStatus })) };
    const overallPct = data.reduce((a, r) => a + (r.operationalPct ?? 100), 0) / data.length;
    return { ...meta, rows: data, overallPct, overallStatus: color(overallPct) };
  }
  if (path.startsWith('/api/mttr/') || path === '/api/reports/closures') {
    const period = (i: number) => new Date(year, month - 1 + i, 1);
    const range = (from: Date, to: Date) => rows.filter((r) => Date.parse(r.openedAt) >= +from && Date.parse(r.openedAt) < +to);
    const block = (i: number) => metrics(range(period(i), period(i + 1)), period(i), new Date(+period(i + 1) - 1));
    if (path.endsWith('closures'))
      return {
        months: Array.from({ length: 12 }, (_, i) => {
          const { automated, manual } = block(i - 11);
          return {
            label: period(i - 11).toLocaleDateString('pt-BR', { month: 'short' }),
            all: { automated, manual },
            alerts: { automated, manual },
            incidents: { automated: 0, manual: 0 },
          };
        }),
      };
    if (path.endsWith('options')) return { groups: [{ name: 'SRE', count: rows.length }], priorities: [{ value: '1', label: 'P1' }] };
    const current = block(0),
      previous = block(-1);
    const sel = q.period === 'previous' ? -1 : 0;
    const subset = range(period(sel), period(sel + 1));
    if (path.endsWith('incidents'))
      return subset.filter((r) =>
        q.kind === 'automated' ? r.automated : q.kind === 'fcr' ? r.firstCall : q.kind === 'offender' ? r.offender === q.value : true,
      );
    if (path.endsWith('trend')) {
      const split = q.granularity === 'fortnight' ? 2 : 1;
      const count = Number(q.months || 6) * split;
      return {
        points: Array.from({ length: count }, (_, i) => {
          const offset = Math.floor(i / split) - count / split + 1;
          const start = period(offset);
          if (split === 2 && i % 2) start.setDate(16);
          const end = period(offset + 1);
          if (split === 2 && !(i % 2)) {
            end.setMonth(end.getMonth() - 1);
            end.setDate(16);
          }
          const m = metrics(range(start, end), start, end);
          return {
            label: start.toLocaleDateString('pt-BR', { month: 'short', day: 'numeric' }),
            mttrMin: m.mttrMin,
            trendMin: m.mttrMin,
            count: m.total,
          };
        }),
        slopeMinPerBlock: 0,
      };
    }
    const change = (a: number | null, b: number | null) => (a == null || !b ? null : Math.round((a / b - 1) * 100));
    return {
      current,
      previous,
      changes: {
        mttrPct: change(current.mttrMin, previous.mttrMin),
        totalPct: change(current.total, previous.total),
        fcrPp: (current.fcrPct ?? 0) - (previous.fcrPct ?? 0),
        automationPp: (current.automationPct ?? 0) - (previous.automationPct ?? 0),
      },
      insights: [],
      byCategory: [
        {
          category: 'Aplicação',
          current: current.mttrMin,
          previous: previous.mttrMin,
          currentCount: current.total,
          previousCount: previous.total,
        },
      ],
      byOffender: [...new Set(subset.map((r) => r.offender))].map((offender) => {
        const m = metrics(
          subset.filter((r) => r.offender === offender),
          period(0),
          period(1),
        );
        return { offender, mttrMin: m.mttrMin, count: m.total };
      }),
    };
  }
  if (path.startsWith('/api/agent/')) {
    if (path.endsWith('info')) return { llmConfigured: false };
    if (path.endsWith('chat')) {
      const text = String((body as { message: string }).message).toLowerCase();
      const id = Object.keys(links).find((k) => text.includes(k));
      const answer = id
        ? '**Impacto de ' + id + '** · ' + impact(id).join(' ← ')
        : text.includes('incidente')
          ? tickets
              .slice(0, 6)
              .map((r) => r.number + ' · ' + r.description)
              .join('\n\n')
          : text.includes('cliente')
            ? clients.join(' · ')
            : text.includes('status')
              ? 'Loja disponível. Dez serviços no grafo de demonstração.'
              : 'Consulte /incidentes, /clientes, /status ou o impacto de um serviço. Exemplo: e se o Redis cair?';
      return { answer, mode: 'command', threadId: 'demo', steps: [] };
    }
    if (path.endsWith('ranking'))
      return {
        generatedAt,
        rows: clients.map((client) => ({
          client,
          status: 'healthy',
          reason: 'Serviços disponíveis',
          openIncidents: 0,
          availabilityPct: availability(year, month, client).operationalPct,
          coverage: { servicenow: true, awx: true, dynatrace: true },
        })),
      };
    return {
      generatedAt,
      client: q.client,
      status: 'healthy',
      headline: 'Serviços disponíveis',
      alerts: [],
      openIncidents: [],
      actions: [],
      components: ['ServiceNow', 'AWX', 'Dynatrace'].map((title) => ({
        id: title,
        title,
        status: 'healthy',
        summary: 'Simulação',
        metrics: [{ label: 'Incidentes em aberto', value: '0' }],
        source: title,
      })),
    };
  }
  if (path.startsWith('/api/proposal/')) {
    const proposta = path.split('/').pop()!;
    const r = tickets.find((r) => r.number.slice(3) === proposta);
    if (!r) return { found: false, proposta, message: 'Use a proposta de exemplo 1001042.', incidents: [], notes: [] };
    const main = { severity: 'ok', text: 'Processamento concluído após recuperação de ' + r.offender, at: r.resolvedAt };
    return {
      found: true,
      proposta,
      client: r.client,
      tenant: 'LAB',
      dynatraceUrl: '/graph/',
      status: { code: 'OK', label: 'Concluída' },
      current: null,
      map: null,
      macros: [],
      findings: [main],
      main,
      fix: null,
      timeline: [],
      stats: { events: 1, polling: 0, errors: 0, first: r.openedAt, lastActivity: r.resolvedAt, truncated: false },
      incidents: [r],
      notes: [],
    };
  }
  return jobApi(path, q, body !== undefined);
}
