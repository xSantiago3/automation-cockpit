import topology from './topology.json' with { type: 'json' };
export const links: Record<string, string[]> = topology;
export function impact(origin: string) {
  const affected = new Set([origin]);
  for (const id of affected)
    for (const [caller, deps] of Object.entries(links))
      if (deps.includes(id)) affected.add(caller);
  return [...affected];
}
export const cases = [
  [
    'payments',
    'Pagamentos indisponíveis',
    'Payments down',
    'pool exhausted · 5/5',
    'DB_POOL',
    '5',
    '40',
    87,
    4800,
    'restore_pool',
  ],
  [
    'postgres',
    'Banco lento',
    'Slow database',
    'query timeout · 3100ms',
    'INDEX_ENABLED',
    'false',
    'true',
    34,
    3100,
    'restore_index',
  ],
  [
    'gateway',
    'Deploy com falha',
    'Failed deployment',
    'upstream 502 · release v42',
    'RELEASE',
    'v42',
    'v41',
    95,
    2200,
    'rollback',
  ],
  [
    'orders',
    'Memória esgotada',
    'Memory exhausted',
    'OOMKilled · 256Mi',
    'LIMIT',
    '256Mi',
    '512Mi',
    73,
    3800,
    'resize',
  ],
  [
    'redis',
    'Cache inacessível',
    'Cache unreachable',
    'ECONNREFUSED · 6380',
    'REDIS_PORT',
    '6380',
    '6379',
    61,
    2500,
    'restore_cache',
  ],
  [
    'queue',
    'Fila acumulada',
    'Queue backlog',
    'lag=1840 · consumers=0',
    'WORKERS',
    '0',
    '3',
    15,
    6900,
    'scale_workers',
  ],
] as const;
export const phases = [
  'ready',
  'alert',
  'rca',
  'review',
  'running',
  'failed',
  'healthy',
] as const;
export type Phase = (typeof phases)[number];
export function run(state: Phase, fail = false): Phase {
  switch (state) {
    case 'ready':
      return 'alert';
    case 'alert':
      return 'rca';
    case 'rca':
      return 'review';
    case 'review':
    case 'failed':
      return 'running';
    case 'running':
      return fail ? 'failed' : 'healthy';
    case 'healthy':
      return 'ready';
  }
}
