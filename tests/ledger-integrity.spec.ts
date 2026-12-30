import { expect, test } from '@playwright/test';
import { lineDraftStore, LINE_DRAFTS_STORAGE_KEY } from '../src/lib/lineDrafts';
import { createLineHistoryEntry, lineHistoryStore, LINE_HISTORY_STORAGE_KEY } from '../src/lib/lineHistory';

const line = { lineName: '回線', carrier: 'au' };
const entry = { phoneNumber: '09000000001', carrier: 'au', status: '利用中', contractStartDate: '2024-01-01' } as const;

function withStorage(run: (values: Map<string, string>) => void): void {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage } });
  try {
    run(values);
  } finally {
    Reflect.deleteProperty(globalThis, 'window');
  }
}

test('unreadable fields cannot be silently converted by an import or automatic migration', () => {
  const cases = [
    [lineDraftStore, LINE_DRAFTS_STORAGE_KEY, line, [
      { nextReviewDate: '2025-02-29' },
      { benefits: [{ amount: 1, receivedFlag: 'false' }] },
    ]],
    [lineHistoryStore, LINE_HISTORY_STORAGE_KEY, entry, [
      { carrier: { name: 'au' } },
      { activityLogs: [{ activityDate: '2025-02-29', activityMemo: '記録' }] },
      { activityDate: '2024-01-01', activityLogs: [{}] },
      { activityLogs: [42] },
    ]],
  ] as const;
  withStorage((values) => {
    for (const [store, key, valid, faults] of cases) {
      for (const fault of [...faults, null]) {
        const bad = fault && { ...valid, ...fault };
        const original = JSON.stringify([valid]);
        values.set(key, original);
        expect.soft(() => store.importJson(JSON.stringify([bad]))).toThrow();
        expect.soft(values.get(key)).toBe(original);

        // The valid legacy row needs an ID. Generating it must not erase a damaged neighbour.
        const mixed = JSON.stringify([valid, bad]);
        values.set(key, mixed);
        expect.soft(store.load().length).toBeGreaterThan(0);
        expect.soft(values.get(key)).toBe(mixed);
      }
      expect(store.importJson(JSON.stringify([valid]))).toHaveLength(1);
      expect(store.importJson('[]')).toHaveLength(0);
    }
  });
});

test('short seeded history sequence keeps the same rows through save, export and rejected import', () => {
  withStorage(() => {
    let seed = 12292026;
    let rows: string[] = [];
    let backup: string[] = [];
    let file = '[]';
    for (let i = 0; i < 64; i++) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      const current = lineHistoryStore.load();
      switch ((seed >>> 0) % 6) {
        case 0:
          file = lineHistoryStore.exportJson();
          backup = [...rows];
          break;
        case 1:
          lineHistoryStore.importJson(file);
          rows = [...backup];
          break;
        case 2:
          lineHistoryStore.save(current.slice(1));
          rows.shift();
          break;
        case 3:
          expect(() => lineHistoryStore.importJson(JSON.stringify([
            ...current, { ...entry, activityLogs: [{ activityDate: '2025-02-29', activityMemo: String(i) }] },
          ]))).toThrow();
          break;
        default:
          lineHistoryStore.save([createLineHistoryEntry({ ...entry, memo: String(i) }), ...current]);
          rows.unshift(String(i));
      }
      expect(lineHistoryStore.load().map(row => row.memo), `step ${i}`).toEqual(rows);
    }
  });
});
