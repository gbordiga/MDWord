export interface TabViewPosition {
  visualScrollTop?: number;
  visualSelection?: { from: number; to: number };
  sourceScrollTop?: number;
  sourceSelection?: { anchor: number; head: number };
}

const positions = new Map<string, TabViewPosition>();

export function getTabViewPosition(tabId: string): TabViewPosition | undefined {
  return positions.get(tabId);
}

export function setTabViewPosition(tabId: string, patch: Partial<TabViewPosition>): void {
  const prev = positions.get(tabId);
  positions.set(tabId, prev ? { ...prev, ...patch } : { ...patch });
}

export function clearTabViewPosition(tabId: string): void {
  positions.delete(tabId);
}
