import { useState } from 'react';

type Store<T> = {
  ensureCurrentVersion?: () => void;
  load: () => T[];
  save: (rows: T[]) => void;
};

function containsSameRows<T>(raw: string | null, schemaVersion: number, rows: T[]): boolean {
  if (raw === null) return rows.length === 0;

  try {
    const value = JSON.parse(raw);
    return value?.schemaVersion === schemaVersion
      && Object.keys(value).every((name) => ['schemaVersion', 'updatedAt', 'items'].includes(name))
      && JSON.stringify(value.items) === JSON.stringify(rows);
  } catch {
    return false;
  }
}

// A migration or an identical restore can rewrite the envelope without changing any rows.
export function useLedgerRows<T>(
  key: string, store: Store<T>, onError: (message: string) => void, schemaVersion: number, migrate = false,
) {
  function snapshot(rows: T[]) {
    return { rows, raw: window.localStorage.getItem(key) };
  }

  const [current, setCurrent] = useState(() => {
    if (migrate) store.ensureCurrentVersion?.();
    return snapshot(store.load());
  });

  function acceptSaved(rows: T[]): void {
    setCurrent(snapshot(rows));
  }

  function save(rows: T[]): boolean {
    try {
      const raw = window.localStorage.getItem(key);
      if (raw !== current.raw && !containsSameRows(raw, schemaVersion, current.rows)) {
        onError('別のタブで保存内容が変わりました。入力を控えてから再読み込みしてください。');
        return false;
      }
      store.save(rows);
      acceptSaved(rows);
      return true;
    } catch {
      onError('保存できませんでした。ブラウザの保存領域を確認して、もう一度お試しください。');
      return false;
    }
  }

  return [current.rows, acceptSaved, save] as const;
}
