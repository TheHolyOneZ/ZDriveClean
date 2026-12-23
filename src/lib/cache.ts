const entries = new Map<string, Promise<unknown>>();

export function cached<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = entries.get(key);
  if (hit) return hit as Promise<T>;
  const next = load();
  entries.set(key, next);
  next.catch(() => entries.delete(key));
  return next;
}

export const clearCache = () => entries.clear();
