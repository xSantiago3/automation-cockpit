import { STAGES, type Journey, type Showcase } from '../lib/journey';
import records from './evidence.json';
import { cases } from './engine';
export const clients = ['Cliente A', 'Cliente B', 'Cliente C'];
export const now = new Date();
export const stamp = (ms: number) => new Date(ms).toISOString();
export const day = 86400000;
const robots = STAGES.map((stage, i) => ({
  key: 'bot' + i,
  label: ['Sentinela', 'Triagem de incidentes', 'Diagnóstico RCA', 'Notificações', 'Remediação AWX', 'Validação de saúde'][i],
  stage,
  icon: ['radar', 'tags', 'search', 'message-square', 'wrench', 'circle-check'][i],
  desc: [
    'Monitora a saúde dos serviços',
    'Classifica e encaminha alertas',
    'Correlaciona sinais e dependências',
    'Prepara o aviso da ocorrência',
    'Aplica o playbook indicado',
    'Confere a recuperação da loja',
  ][i],
  minutesEach: [1, 3, 6, 2, 8, 3][i],
}));
export const tickets = Array.from({ length: 90 }, (_, d) => {
  const count = 7 + ((d * 37 + 11) % 19) + (d % 7 === 2 ? 11 : 0);
  return Array.from({ length: count }, (_, n) => {
    const index = (d * 23 + n) % cases.length;
    const [service, description] = cases[index];
    const number = 'INC' + (1001042 + d * 100 + n);
    const client = clients[(n + 2 * d + Math.floor(n / 6)) % clients.length];
    const durationMin = 3 + ((n * 7 + d * 29) % 32);
    const automated = (d + n) % 5 !== 4;
    const opened = now.getTime() - d * day - (n * 28 + 40) * 60000;
    const openedAt = stamp(opened),
      resolvedAt = stamp(opened + durationMin * 60000);
    const path = automated ? [0, 1, 2, 3, 4, 5] : [0, 1, 2, 3];
    return {
      index,
      number,
      client,
      description: new URLSearchParams(location.search).get('lang') === 'en' ? cases[index][2] : description,
      openedAt,
      resolvedAt,
      durationMin,
      automated,
      offender: service,
      path,
      category: 'Aplicação',
      group: 'SRE',
      priority: '1',
      state: 'Resolvido',
      contactType: 'Alerta',
      resolvedBy: automated ? 'AWX' : 'Analista',
      url: '/lab/?case=' + service + '&step=2',
      firstCall: automated,
      reassignments: automated ? 0 : 1,
      impactStart: openedAt,
      impactEnd: resolvedAt,
    };
  });
}).flat();
export type Ticket = (typeof tickets)[number];
export function journey(ticket: Ticket): Journey {
  const { index, path, openedAt, automated } = ticket;
  const { diagnosis, diff, playbook } = records[index];
  const texts = [
    ticket.description,
    'Prioridade 1 · SRE',
    diagnosis.hypothesis,
    'Prévia de alerta • sem envio',
    playbook + '.yml\n' + diff,
    'HTTP 200 · loja disponível',
  ];
  const totalMs = ticket.durationMin * 60000;
  const steps = path.map((i) => {
    const bot = robots[i],
      offsetMs = (totalMs * i) / 5;
    return {
      kind: 'robot' as const,
      at: stamp(Date.parse(openedAt) + offsetMs),
      offsetMs,
      durationMs: i === 5 ? 0 : totalMs / 5,
      stage: bot.stage,
      title: bot.label,
      actor: bot.label,
      icon: bot.icon,
      status: 'success' as const,
      text: texts[i],
      minutesSaved: bot.minutesEach,
    };
  });
  const summary = {
    totalMs,
    resolved: true,
    steps: steps.length,
    robotActions: steps.length,
    robots: steps.length,
    humanActions: 0,
    endToEnd: automated,
    minutesSaved: steps.reduce((v, s) => v + s.minutesSaved, 0),
    baseline: null,
  };
  return { incident: ticket, steps, summary, stages: steps.map((s) => s.stage) };
}
export function showcase(days: number, all: Ticket[]): Showcase {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - days + 1);
  const rows = all.filter((r) => Date.parse(r.openedAt) >= +start);
  const series = Array.from({ length: days }, (_, i) => {
    const date = new Date(now);
    date.setDate(date.getDate() - days + 1 + i);
    return { day: date.toLocaleDateString('sv-SE'), ...Object.fromEntries(STAGES.map((s) => [s, 0])) } as Record<string, number | string>;
  });
  const counts = robots.map(() => 0);
  const dates = new Map(series.map((r) => [r.day, r]));
  for (const r of rows) {
    const row = dates.get(new Date(r.openedAt).toLocaleDateString('sv-SE'));
    for (const i of r.path) {
      counts[i]++;
      if (row) row[STAGES[i]] = Number(row[STAGES[i]]) + 1;
    }
  }
  const stats = robots.map((bot, i) => ({
    ...bot,
    actions: counts[i],
    incidents: counts[i],
    success: counts[i],
    checked: 0,
    failed: 0,
    logged: 0,
    minutesSaved: counts[i] * bot.minutesEach,
  }));
  const actions = counts.reduce((a, b) => a + b, 0),
    minutesSaved = stats.reduce((a, b) => a + b.minutesSaved, 0);
  return {
    days,
    series,
    robots: stats,
    stages: STAGES,
    from: stamp(+now - days * day),
    to: now.toISOString(),
    truncated: false,
    kpis: {
      actions,
      minutesSaved,
      hoursSaved: Math.round(minutesSaved / 60),
      perDay: actions / days,
      robots: stats.length,
      incidents: rows.length,
      resolvedByAutomation: rows.filter((r) => r.automated).length,
    },
    highlights: rows
      .filter((r) => r.automated)
      .slice(0, 4)
      .map((r) => ({ ...r, at: r.openedAt, actions: r.path.length })),
    feed: rows.slice(0, 8).map((r, i) => {
      const bot = robots[i % r.path.length];
      return {
        number: r.number,
        at: r.openedAt,
        client: r.client,
        robot: bot.label,
        stage: bot.stage,
        icon: bot.icon,
        status: 'success',
        summary: r.description,
      };
    }),
    clients: clients
      .map((client) => {
        const selected = rows.filter((r) => r.client === client);
        return { client, incidents: selected.length, actions: selected.reduce((a, r) => a + r.path.length, 0) };
      })
      .filter((c) => c.incidents),
  };
}
export function availability(year: number, month: number, client: string) {
  const rows = tickets.filter(
    (r) =>
      r.client === client &&
      r.index % 2 === 0 &&
      new Date(r.openedAt).getFullYear() === year &&
      new Date(r.openedAt).getMonth() + 1 === month,
  );
  const days = Array.from({ length: new Date(year, month, 0).getDate() }, (_, i) => {
    const work = rows.filter((r) => new Date(r.openedAt).getDate() === i + 1);
    const downMin = work.reduce((a, r) => a + r.durationMin, 0);
    const future = new Date(year, month - 1, i + 1) > now;
    return { day: i + 1, opMin: future ? 0 : 1440, downMin, state: future ? 'future' : downMin ? 'impact' : 'ok', incidents: work.length };
  });
  const downtimeMin = days.reduce((a, r) => a + r.downMin, 0),
    period = days.reduce((a, r) => a + r.opMin, 0);
  const operationalPct = period ? 100 * (1 - downtimeMin / period) : null;
  return {
    client,
    days,
    rows,
    period,
    month,
    incidents: rows.length,
    offenders: [...new Set(rows.map((r) => r.offender))],
    hours: '24 × 7',
    downtimeMin,
    operationalPct,
    impactPct: operationalPct == null ? null : 100 - operationalPct,
    status: color(operationalPct),
  };
}
export function color(n: number | null) {
  return n == null ? 'none' : n >= 99.5 ? 'green' : n >= 97.5 ? 'amber' : 'red';
}
