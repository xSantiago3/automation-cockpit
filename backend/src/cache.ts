const store = new Map<string, { expires: number; value: Promise<unknown> }>();

/** Memoiza uma chamada cara por `ttlMs`. Falhas não ficam em cache. `force` ignora o cache (botão Atualizar). */
export function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>, force = false): Promise<T> {
  const hit = store.get(key);
  if (!force && hit && hit.expires > Date.now()) return hit.value as Promise<T>;
  const value = fn().catch((e) => {
    store.delete(key);
    throw e;
  });
  store.set(key, { expires: Date.now() + ttlMs, value });
  return value;
}
