import { keepUnreadableCopy } from './storage';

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
  hasUnreadableRows: () => boolean;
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

function normalizeActivityLogs(input: LegacyLineHistoryEntry) {
  const logs = Array.isArray(input.activityLogs)
    ? input.activityLogs
        .map((log) => log && typeof log === 'object' ? normalizeActivityLog(log) : null)
        .filter((log): log is LineHistoryActivityLog => log != null)
    : [];
  if (logs.length > 0) {
    return { logs, usesLegacyActivity: false };
  }

  const legacyLog = normalizeActivityLog({
    activityDate: input.activityDate,
    activityType: input.activityType,
    activityMemo: input.activityMemo,
  });

  return { logs: legacyLog ? [legacyLog] : [], usesLegacyActivity: legacyLog !== null };
}

function normalizeLineHistoryEntry(
  input: LegacyLineHistoryEntry,
): { entry: LineHistoryEntry; usesLegacyActivity: boolean } | null {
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

  const { logs, usesLegacyActivity } = normalizeActivityLogs(input);
  const entry: LineHistoryEntry = {
    id,
    phoneNumber,
    carrier,
    status,
    contractStartDate,
    contractEndDate,
    activityLogs: logs,
    memo,
    createdAt,
  };
  return { entry, usesLegacyActivity };
}

function isInvalidOptionalDate(value: unknown): boolean {
  return value != null && (typeof value !== 'string' || (value.trim() !== '' && !normalizeDate(value)));
}

function hasUnreadableFields(input: LegacyLineHistoryEntry, entry: LineHistoryEntry, usesLegacyActivity: boolean): boolean {
  const { activityLogs } = input;
  if (typeof input.carrier !== 'string' || isInvalidOptionalDate(input.contractEndDate)) {
    return true;
  }
  if (activityLogs == null || (Array.isArray(activityLogs) && activityLogs.length === 0)) {
    return isInvalidOptionalDate(input.activityDate);
  }
  if (!Array.isArray(activityLogs) || activityLogs.length !== entry.activityLogs.length
    || activityLogs.some((log) => !log || typeof log !== 'object' || Array.isArray(log) || isInvalidOptionalDate(log.activityDate))) {
    return true;
  }
  if (!usesLegacyActivity) return false;

  // A single blank placeholder is compatible with a recoverable legacy activity.
  // A date on its own does not establish that the placeholder was a legacy log.
  const [legacyLog] = entry.activityLogs;
  return isInvalidOptionalDate(input.activityDate) || (!legacyLog.activityType && !legacyLog.activityMemo);
}

function normalizeHistoryCollection(inputs: unknown[]): { entries: LineHistoryEntry[]; changed: boolean; invalid: boolean } {
  const seenEntryIds = new Set<string>();
  const seenLogIds = new Set<string>();
  const entriesNeedingIds: Array<{ entry: LineHistoryEntry; index: number }> = [];
  let changed = false;
  let invalid = false;
  const entries: LineHistoryEntry[] = [];

  for (const [index, item] of inputs.entries()) {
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
    let normalized: ReturnType<typeof normalizeLineHistoryEntry> = null;
    try {
      normalized = normalizeLineHistoryEntry(item as LegacyLineHistoryEntry);
    } catch {
      // A missing or non-text field makes only this row unreadable, not the whole history.
    }
    if (!normalized) {
      continue;
    }

    const { entry, usesLegacyActivity } = normalized;
    if (usesLegacyActivity) {
      changed = true;
    }
    if (hasUnreadableFields(item as LegacyLineHistoryEntry, entry, usesLegacyActivity)) {
      invalid = true;
    }
    if (!rawIdValid || seenEntryIds.has(entry.id)) {
      entriesNeedingIds.push({ entry, index });
      changed = true;
    } else {
      seenEntryIds.add(entry.id);
    }

    entry.activityLogs = entry.activityLogs.map((log) => {
      if (seenLogIds.has(log.id)) {
        changed = true;
        const nextLog = { ...log, id: createUniqueId(seenLogIds) };
        seenLogIds.add(nextLog.id);
        return nextLog;
      }

      seenLogIds.add(log.id);
      return log;
    });

    entries.push(entry);
  }

  invalid ||= entries.length !== inputs.length;
  for (const { entry, index } of entriesNeedingIds) {
    // Reopening an unfinished edit needs the same ID when the original rows cannot be rewritten.
    let id = invalid ? `history_recovered_${index + 1}` : createUniqueId(seenEntryIds);
    while (seenEntryIds.has(id)) {
      id += '_';
    }
    entry.id = id;
    seenEntryIds.add(id);
  }

  return { entries, changed: changed && !invalid, invalid };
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

function parseStoredEntries(raw: string | null): { entries: LineHistoryEntry[]; changed: boolean; invalid: boolean } {
  if (raw) {
    try {
      const items = getHistoryItems(JSON.parse(raw));
      if (items) {
        return normalizeHistoryCollection(items);
      }
    } catch {
      // Fall through: the stored text is not JSON.
    }
  }

  return { entries: [], changed: false, invalid: Boolean(raw) };
}

function parseLineHistoryBackup(value: unknown): LineHistoryEntry[] {
  const items = getHistoryItems(value);
  const version = value && typeof value === 'object' && 'schemaVersion' in value ? value.schemaVersion : null;
  if (!items || (typeof version === 'number' && version > CURRENT_LINE_HISTORY_SCHEMA_VERSION)) {
    throw new Error('JSON バックアップの形式が不正です。');
  }

  let collection: ReturnType<typeof normalizeHistoryCollection>;
  try {
    collection = normalizeHistoryCollection(items);
  } catch {
    throw new Error('JSON バックアップの形式が不正です。');
  }
  if (collection.invalid) {
    throw new Error('JSON バックアップの形式が不正です。');
  }
  const { entries } = collection;
  const invalidRow = entries.some((entry, index) => {
    const item = items[index] as LegacyLineHistoryEntry;
    return 'lineName' in item && !Array.isArray(item.activityLogs) && entry.activityLogs.length === 0;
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

  return next.entry;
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

  hasUnreadableRows(): boolean {
    return parseStoredEntries(window.localStorage.getItem(STORAGE_KEY)).invalid;
  },

  save(entries: LineHistoryEntry[]): void {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw && parseStoredEntries(raw).invalid) {
      keepUnreadableCopy(STORAGE_KEY, raw);
    }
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
