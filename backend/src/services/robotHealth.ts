import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { snow } from '../clients/servicenow.js';
import { cached } from '../cache.js';
import { MIN, parseSnow } from './incidents.js';

/**
 * Saúde dos robôs: detecta robô parado.
 * Para cada robô do catálogo (config/robots.json) olha a última work note "[<robô>]" no ServiceNow e o ritmo
 * normal dele nos últimos 30 dias. Está PARADO quando o silêncio passa do limite:
 *   max(maxSilenceHours do robô [padrão 24h], 4 × intervalo médio entre ações em 30 dias).
 * Se o robô corrige um erro do config/fixes.json, conta também os incidentes desse erro abertos esperando por ele.
 */

const HOUR = 60 * MIN;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../config');
const readJson = <T>(f: string, d: T): T => {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')) as T;
  } catch {
    return d;
  }
};

interface RobotDef {
  label?: string;
  stage?: string;
  icon?: string;
  maxSilenceHours?: number;
  /** false = não monitorar (robô desativado de propósito). */
  monitor?: boolean;
}

export interface RobotStatus {
  key: string;
  label: string;
  stage: string;
  icon: string;
  lastActionAt: string | null;
  silentHours: number | null;
  actions30d: number;
  thresholdHours: number;
  pendingIncidents: number | null;
  pendingCodes: string[];
  stalled: boolean;
  reason: string;
}

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>) {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k]);
    }
  }));
  return out;
}

export function robotsHealth(force = false) {
  return cached('robots:health', 10 * MIN, build, force);
}

async function build() {
  const cat = readJson<{ robots: Record<string, RobotDef>; default?: RobotDef }>('robots.json', { robots: {} });
  const fixes = readJson<{ fixes: { robot?: string; match: { codes?: string[] } }[] }>('fixes.json', { fixes: [] }).fixes;
  const entries = Object.entries(cat.robots).filter(([, d]) => d.monitor !== false);

  const list = await pool(entries, 4, async ([key, d]): Promise<RobotStatus> => {
    const codes = fixes.filter((f) => f.robot === key).flatMap((f) => f.match.codes ?? []);
    const [last, count, pending] = await Promise.all([
      snow.get<{ result: { sys_created_on: string }[] }>('/api/now/table/sys_journal_field', {
        sysparm_query: `name=incident^element=work_notes^valueLIKE[${key}]^sys_created_on>=javascript:gs.daysAgoStart(90)^ORDERBYDESCsys_created_on`,
        sysparm_fields: 'sys_created_on',
        sysparm_limit: 1,
      }),
      snow.get<{ result: { stats: { count: string } } }>('/api/now/stats/sys_journal_field', {
        sysparm_query: `name=incident^element=work_notes^valueLIKE[${key}]^sys_created_on>=javascript:gs.daysAgoStart(30)`,
        sysparm_count: 'true',
      }),
      codes.length
        ? snow.get<{ result: { stats: { count: string } } }>('/api/now/stats/incident', {
            sysparm_query: `stateIN1,2,3^${codes.map((c) => `short_descriptionLIKE${c}`).join('^OR')}`,
            sysparm_count: 'true',
          })
        : Promise.resolve(null),
    ]);
    const lastAt = parseSnow(last.result[0]?.sys_created_on);
    const silentMs = Number.isFinite(lastAt) ? Date.now() - lastAt : null;
    const actions30d = Number(count.result.stats.count || 0);
    const avgGapH = actions30d ? (30 * 24) / actions30d : Infinity;
    const thresholdHours = Math.round(Math.max(d.maxSilenceHours ?? cat.default?.maxSilenceHours ?? 24, Number.isFinite(avgGapH) ? 4 * avgGapH : 0));
    const silentHours = silentMs == null ? null : Math.round(silentMs / HOUR);
    const pendingIncidents = pending ? Number(pending.result.stats.count || 0) : null;

    let stalled = false;
    let reason = '';
    if (silentHours == null) {
      stalled = true;
      reason = 'nenhuma ação nos últimos 90 dias';
    } else if (silentHours > thresholdHours) {
      stalled = true;
      reason = `sem atuar há ${fmtH(silentHours)} (limite ${fmtH(thresholdHours)})`;
    } else if (pendingIncidents && silentHours > 24 && pendingIncidents > 0) {
      // Tem trabalho esperando e está quieto há mais de um dia.
      stalled = true;
      reason = `${pendingIncidents} incidente(s) aguardando e sem atuar há ${fmtH(silentHours)}`;
    }
    if (stalled && pendingIncidents) reason += ` · ${pendingIncidents} incidente(s) de ${codes.join('/')} aguardando`;

    return {
      key,
      label: d.label ?? key,
      stage: d.stage ?? cat.default?.stage ?? '',
      icon: d.icon ?? 'bot',
      lastActionAt: Number.isFinite(lastAt) ? new Date(lastAt).toISOString() : null,
      silentHours,
      actions30d,
      thresholdHours,
      pendingIncidents,
      pendingCodes: codes,
      stalled,
      reason,
    };
  });

  const stalled = list.filter((r) => r.stalled).sort((a, b) => (b.pendingIncidents ?? 0) - (a.pendingIncidents ?? 0) || (b.silentHours ?? 1e9) - (a.silentHours ?? 1e9));
  return { checkedAt: new Date().toISOString(), stalled: stalled.length, robots: [...stalled, ...list.filter((r) => !r.stalled)] };
}

function fmtH(h: number) {
  return h >= 48 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${h}h`;
}
