export const LINE_HISTORY_STATUS_OPTIONS = ['利用中', '解約予定', '解約済み', 'MNP転出済み'] as const;
export const CURRENT_LINE_HISTORY_SCHEMA_VERSION = 3;

export type LineHistoryStatus = (typeof LINE_HISTORY_STATUS_OPTIONS)[number];

export type LineHistoryActivityLog = {
  id: string;
  activityDate: string;
  activityType: string;
  activityMemo: string;
};

export type LineHistoryEntry = {
  id: string;
  phoneNumber: string;
  carrier: string;
  status: LineHistoryStatus;
  contractStartDate: string;
  contractEndDate: string;
  activityLogs: LineHistoryActivityLog[];
  memo: string;
  createdAt: string;
};

type LegacyLineHistoryEntry = Omit<Partial<LineHistoryEntry>, 'activityLogs'> & {
  activityDate?: string;
  activityType?: string;
  activityMemo?: string;
  activityLogs?: Array<Partial<LineHistoryActivityLog>>;
};

type LineHistoryEnvelope = {
  schemaVersion: number;
  updatedAt: string;
  items: LineHistoryEntry[];
};

type LineHistoryInput = {
  phoneNumber: string;
  carrier: string;
  status: LineHistoryStatus;
  contractStartDate: string;
  contractEndDate?: string;
  activityLogs?: Array<{
    id?: string;
    activityDate?: string;
    activityType?: string;
    activityMemo?: string;
  }>;
  memo?: string;
};

export type LineHistoryStore = {
  load: () => LineHistoryEntry[];
  save: (entries: LineHistoryEntry[]) => void;
  exportJson: () => string;
  parseBackup: (value: unknown) => LineHistoryEntry[];
  importJson: (raw: string) => LineHistoryEntry[];
};

const STORAGE_KEY = 'line-ops-ledger.line-history';
export { STORAGE_KEY as LINE_HISTORY_STORAGE_KEY };

function createId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `line_history_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function isValidRecordId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function normalizeRecordId(value: unknown): string {
  return isValidRecordId(value) ? value.trim() : createId();
}

function createUniqueId(seen: Set<string>): string {
  let id = createId();
  while (seen.has(id)) {
    id = createId();
  }
  return id;
}

function isLineHistoryStatus(value: string): value is LineHistoryStatus {
  return LINE_HISTORY_STATUS_OPTIONS.includes(value as LineHistoryStatus);
}

function normalizeDate(value: string | null | undefined): string {
  if (!value) {
    return '';
  }

  const trimmed = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return '';
  }

  const date = new Date(`${trimmed}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    return '';
  }

  const [year, month, day] = trimmed.split('-').map((part) => Number(part));
  const isSameDate =
    date.getFullYear() === year && date.getMonth() + 1 === month && date.getDate() === day;

  return isSameDate ? trimmed : '';
}

function normalizePhoneNumber(value: string | null | undefined): string {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 11 ? digits : '';
}

function normalizeActivityLog(input: {
  id?: string;
  activityDate?: string;
  activityType?: string;
  activityMemo?: string;
}): LineHistoryActivityLog | null {
  const activityDate = normalizeDate(input.activityDate);
  const activityType = String(input.activityType ?? '').trim();
  const activityMemo = String(input.activityMemo ?? '').trim();

  if (!activityDate && !activityType && !activityMemo) {
    return null;
  }

  return {
    id: normalizeRecordId((input as { id?: unknown }).id),
    activityDate,
    activityType,
    activityMemo,
  };
}

function normalizeActivityLogs(input: LegacyLineHistoryEntry): LineHistoryActivityLog[] {
  const logsFromArray = Array.isArray(input.activityLogs)
    ? input.activityLogs
        .map((log) => normalizeActivityLog(log))
        .filter((log): log is LineHistoryActivityLog => log != null)
    : [];

  if (logsFromArray.length > 0) {
    return logsFromArray;
  }

  const legacyLog = normalizeActivityLog({
    activityDate: input.activityDate,
    activityType: input.activityType,
    activityMemo: input.activityMemo,
  });

  return legacyLog ? [legacyLog] : [];
}

function normalizeLineHistoryEntry(input: LegacyLineHistoryEntry): LineHistoryEntry | null {
  const phoneNumber = normalizePhoneNumber(input.phoneNumber);
  const carrier = String(input.carrier ?? '').trim();
  const status = isLineHistoryStatus(String(input.status ?? '')) ? (input.status as LineHistoryStatus) : null;
  const contractStartDate = normalizeDate(input.contractStartDate);
  const contractEndDate = normalizeDate(input.contractEndDate);
  const memo = String(input.memo ?? '').trim();
  const createdAt = String(input.createdAt ?? '').trim() || new Date().toISOString();
  const id = normalizeRecordId((input as { id?: unknown }).id);

  if (!phoneNumber || !carrier || !status || !contractStartDate) {
    return null;
  }

  return {
    id,
    phoneNumber,
    carrier,
    status,
    contractStartDate,
    contractEndDate,
    activityLogs: normalizeActivityLogs(input),
    memo,
    createdAt,
  };
}

function normalizeHistoryCollection(inputs: unknown[]): { entries: LineHistoryEntry[]; changed: boolean } {
  const seenEntryIds = new Set<string>();
  const seenLogIds = new Set<string>();
  let changed = false;
  const entries: LineHistoryEntry[] = [];

  for (const item of inputs) {
    if (!item || typeof item !== 'object') {
      continue;
    }

    const raw = item as Record<string, unknown>;
    const rawIdValid = isValidRecordId(raw.id);
    const rawLogs = Array.isArray(raw.activityLogs) ? raw.activityLogs : null;
    if (
      rawLogs
      && rawLogs.some(
        (log) => log && typeof log === 'object' && !isValidRecordId((log as Record<string, unknown>).id),
      )
    ) {
      changed = true;
    }
    if (
      (!rawLogs || rawLogs.length === 0)
      && Boolean(raw.activityDate || raw.activityType || raw.activityMemo)
    ) {
      changed = true;
    }

    const normalized = normalizeLineHistoryEntry(item as LegacyLineHistoryEntry);
    if (!normalized) {
      continue;
    }

    if (!rawIdValid || seenEntryIds.has(normalized.id)) {
      normalized.id = createUniqueId(seenEntryIds);
      changed = true;
    }
    seenEntryIds.add(normalized.id);

    normalized.activityLogs = normalized.activityLogs.map((log) => {
      if (seenLogIds.has(log.id)) {
        changed = true;
        const nextLog = { ...log, id: createUniqueId(seenLogIds) };
        seenLogIds.add(nextLog.id);
        return nextLog;
      }

      seenLogIds.add(log.id);
      return log;
    });

    entries.push(normalized);
  }

  return { entries, changed };
}

function getHistoryItems(value: unknown): unknown[] | null {
  if (Array.isArray(value)) {
    return value;
  }

  if (value && typeof value === 'object' && 'items' in value && Array.isArray(value.items)) {
    return value.items;
  }

  return null;
}

function parseStoredEntries(raw: string | null): { entries: LineHistoryEntry[]; changed: boolean } {
  if (raw) {
    try {
      const items = getHistoryItems(JSON.parse(raw));
      if (items) {
        return normalizeHistoryCollection(items);
      }
    } catch {
      return { entries: [], changed: false };
    }
  }

  return { entries: [], changed: false };
}

function parseLineHistoryBackup(value: unknown): LineHistoryEntry[] {
  const items = getHistoryItems(value);
  const version = value && typeof value === 'object' && 'schemaVersion' in value ? value.schemaVersion : null;
  if (!items || (typeof version === 'number' && version > CURRENT_LINE_HISTORY_SCHEMA_VERSION)) {
    throw new Error('JSON バックアップの形式が不正です。');
  }

  let entries: LineHistoryEntry[];
  try {
    ({ entries } = normalizeHistoryCollection(items));
  } catch {
    throw new Error('JSON バックアップの形式が不正です。');
  }
  if (entries.length !== items.length) {
    throw new Error('JSON バックアップの形式が不正です。');
  }
  const invalidRow = entries.some((entry, index) => {
    const item = items[index] as LegacyLineHistoryEntry;
    const logs = item.activityLogs;
    const looksLikeLedgerRow = 'lineName' in item && !Array.isArray(logs) && entry.activityLogs.length === 0;
    return looksLikeLedgerRow || (logs != null && (
      !Array.isArray(logs) || logs.some((log) => !log || typeof log !== 'object')
      || (logs.length > 0 && logs.length !== entry.activityLogs.length)
    ));
  });
  if (invalidRow) {
    throw new Error('JSON バックアップの形式が不正です。');
  }

  return entries;
}

function saveEntries(entries: LineHistoryEntry[]): void {
  if (typeof window === 'undefined') {
    return;
  }

  const envelope: LineHistoryEnvelope = {
    schemaVersion: CURRENT_LINE_HISTORY_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    items: entries,
  };

  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(envelope));
}

export function createLineHistoryEntry(input: LineHistoryInput): LineHistoryEntry {
  const next = normalizeLineHistoryEntry({
    id: createId(),
    phoneNumber: input.phoneNumber,
    carrier: input.carrier,
    status: input.status,
    contractStartDate: input.contractStartDate,
    contractEndDate: input.contractEndDate,
    activityLogs: input.activityLogs,
    memo: input.memo,
    createdAt: new Date().toISOString(),
  });

  if (!next) {
    throw new Error('INVALID_LINE_HISTORY_ENTRY');
  }

  return next;
}

export const lineHistoryStore: LineHistoryStore = {
  load(): LineHistoryEntry[] {
    if (typeof window === 'undefined') {
      return [];
    }

    const parsed = parseStoredEntries(window.localStorage.getItem(STORAGE_KEY));
    if (parsed.changed) {
      saveEntries(parsed.entries);
    }
    return parsed.entries;
  },

  save(entries: LineHistoryEntry[]): void {
    saveEntries(entries);
  },

  exportJson(): string {
    return JSON.stringify(this.load(), null, 2);
  },

  parseBackup: parseLineHistoryBackup,

  importJson(raw: string): LineHistoryEntry[] {
    const entries = parseLineHistoryBackup(JSON.parse(raw));
    saveEntries(entries);
    return entries;
  },
};
