import sampleData from '../../test-data.json';
import { LINE_DRAFTS_STORAGE_KEY, lineDraftStore, type LineDraft } from './lineDrafts';
import { LINE_HISTORY_STORAGE_KEY, lineHistoryStore, type LineHistoryEntry } from './lineHistory';
import { captureLocalStorageValues } from './storage';

type SampleDataBundle = {
  lineDrafts: {
    items: Array<Record<string, unknown>>;
    [key: string]: unknown;
  };
  lineHistory: Array<Record<string, unknown>>;
};

export type SampleDataImportResult = {
  drafts: LineDraft[];
  historyEntries: LineHistoryEntry[];
  draftCount: number;
  historyCount: number;
};

function formatLocalDate(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDays(value: Date, amount: number): string {
  const next = new Date(value);
  next.setDate(next.getDate() + amount);
  return formatLocalDate(next);
}

function cloneBundle(bundle: SampleDataBundle): SampleDataBundle {
  return JSON.parse(JSON.stringify(bundle)) as SampleDataBundle;
}

function getDraftItem(bundle: SampleDataBundle, id: string): Record<string, unknown> | null {
  const item = bundle.lineDrafts.items.find((entry) => String(entry.id ?? '') === id);
  return item ?? null;
}

function applyFixtureAdjustments(bundle: SampleDataBundle): SampleDataBundle {
  const adjusted = cloneBundle(bundle);
  const today = new Date();

  const benefitDraft = getDraftItem(adjusted, 'd-003');
  const benefitEntries = benefitDraft?.benefits;
  if (benefitDraft && Array.isArray(benefitEntries) && benefitEntries[0] && typeof benefitEntries[0] === 'object') {
    (benefitEntries[0] as Record<string, unknown>).deadlineDate = addDays(today, 2);
  }

  const deadlineDraft = getDraftItem(adjusted, 'd-017');
  if (deadlineDraft) {
    deadlineDraft.mnpReservationNumber = '1234567';
    deadlineDraft.mnpReservationExpiry = addDays(today, 2);
    deadlineDraft.freeOptionDeadline = addDays(today, -1);
  }

  const plannedActionDraft = getDraftItem(adjusted, 'd-025');
  if (plannedActionDraft) {
    plannedActionDraft.plannedExitDate = addDays(today, 15);
    plannedActionDraft.plannedExitType = 'MNP転出';
    plannedActionDraft.plannedNextCarrier = 'povo';
  }

  return adjusted;
}

function isEmptyCollection(raw: string | null): boolean {
  if (raw === null) return true;

  try {
    const value: unknown = JSON.parse(raw);
    const items = value && typeof value === 'object' && 'items' in value ? value.items : value;
    return Array.isArray(items) && items.length === 0;
  } catch {
    return false;
  }
}

export function importBundledSampleData(): SampleDataImportResult {
  const keys = [LINE_DRAFTS_STORAGE_KEY, LINE_HISTORY_STORAGE_KEY];
  if (!keys.every((key) => isEmptyCollection(window.localStorage.getItem(key)))) {
    throw new Error('保存済みの回線または履歴があるため、確認用サンプルデータを読み込めません。');
  }

  const restore = captureLocalStorageValues(keys);
  try {
    const bundle = applyFixtureAdjustments(sampleData as SampleDataBundle);
    const drafts = lineDraftStore.importJson(JSON.stringify(bundle.lineDrafts));
    const historyEntries = lineHistoryStore.importJson(JSON.stringify(bundle.lineHistory));

    return {
      drafts,
      historyEntries,
      draftCount: drafts.length,
      historyCount: historyEntries.length,
    };
  } catch {
    try {
      restore();
    } catch {
      throw new Error('確認用サンプルデータの読み込みに失敗し、読み込み前の保存内容に戻せませんでした。');
    }
    throw new Error('確認用サンプルデータの読み込みに失敗しました。');
  }
}
