export function mergeRecordsById<T extends { id: string; updatedAt?: string; createdAt?: string }>(
  localList: T[],
  remoteList: T[]
): T[] {
  const map = new Map<string, T>();
  for (const item of localList || []) {
    if (item && item.id) map.set(item.id, item);
  }
  for (const item of remoteList || []) {
    if (!item || !item.id) continue;
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
      continue;
    }
    const existingStamp = existing.updatedAt || existing.createdAt || '';
    const incomingStamp = item.updatedAt || item.createdAt || '';
    if (incomingStamp > existingStamp) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}
