/**
 * Remembers scroll offsets of scrollable views (e.g. the Home grid) so that
 * going Back from a video or channel puts the user exactly where they were.
 */
const store = new Map<string, number>();

export function saveScroll(key: string, top: number): void {
  store.set(key, Math.max(0, Math.round(top)));
}

export function readScroll(key: string): number {
  return store.get(key) ?? 0;
}

export function clearScroll(key: string): void {
  store.delete(key);
}
