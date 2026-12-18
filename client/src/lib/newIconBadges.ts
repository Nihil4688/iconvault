export function newIconStorageKey(projectId: string): string {
  return `project:${projectId}:newIconIds`;
}

export function readNewIconIds(key: string): Set<string> {
  try {
    const stored: unknown = JSON.parse(window.sessionStorage.getItem(key) ?? "[]");
    return new Set(Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

export function writeNewIconIds(key: string, ids: Set<string>) {
  try {
    if (ids.size === 0) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, JSON.stringify([...ids]));
  } catch {
    // The markers still apply until this component is closed.
  }
}

export function clearNewIconBadges(projectId: string) {
  writeNewIconIds(newIconStorageKey(projectId), new Set());
}
