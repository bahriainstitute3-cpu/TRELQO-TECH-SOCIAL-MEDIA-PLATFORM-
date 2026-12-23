export type PageCursor = { created_at: string; id: string };

export function pageCursor<T extends PageCursor>(items: readonly T[]): PageCursor | null {
  const last = items[items.length - 1];
  return last ? { created_at: last.created_at, id: last.id } : null;
}

export function mergePageById<T extends { id: string }>(existing: readonly T[], incoming: readonly T[]): T[] {
  const items = new Map(existing.map(item => [item.id, item]));
  for (const item of incoming) items.set(item.id, item);
  return [...items.values()];
}

export function hasNextPage<T>(items: readonly T[], pageSize: number): boolean {
  return Number.isInteger(pageSize) && pageSize > 0 && items.length === pageSize;
}
