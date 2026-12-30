import { keepUnreadableCopy } from './storage';

export const LINE_STATUS_OPTIONS = ['利用中', '解約予定', '解約済み', 'MNP転出済み'] as const;
export const LINE_TYPE_OPTIONS = ['音声SIM', 'データSIM', 'ホームルーター', '光回線', '未分類'] as const;
export const PLANNED_EXIT_TYPE_OPTIONS = ['MNP転出', '解約', '未定'] as const;
export const BENEFIT_TYPE_OPTIONS = ['現金', 'ポイント', '商品券', 'その他'] as const;
export const FIBER_TRANSFER_TYPE_OPTIONS = ['転用', '事業者変更', '新規工事', '不明'] as const;
export const DEFAULT_LINE_TYPE = '未分類';
export const CURRENT_LINE_DRAFT_SCHEMA_VERSION = 8;
export const LINE_DRAFT_BACKUP_FILENAME_PREFIX = 'line-ops-ledger-backup';

export type LineStatus = (typeof LINE_STATUS_OPTIONS)[number];
export type LineType = (typeof LINE_TYPE_OPTIONS)[number];
export type PlannedExitType = (typeof PLANNED_EXIT_TYPE_OPTIONS)[number];
export type BenefitType = (typeof BENEFIT_TYPE_OPTIONS)[number];
export type FiberTransferType = (typeof FIBER_TRANSFER_TYPE_OPTIONS)[number];
export type LineDraftStorageFormat = 'empty' | 'legacy-array' | 'versioned-envelope' | 'invalid-data';

export type BenefitRecord = {
  id: string;
  benefitType: BenefitType;
  amount: number | null;
  deadlineDate: string;
  condition: string;
  receivedFlag: boolean;
  receivedDate: string;
  memo: string;
};

export type LineDraft = {
  id: string;
  lineName: string;
  carrier: string;
  lineType: LineType;
  monthlyCost: number | null;
  phoneNumber: string;
  last4: string;
  contractHolderNote: string;
  contractStartDate: string;
  contractEndDate: string;
  plannedExitDate: string;
  plannedExitType: PlannedExitType | '';
  plannedNextCarrier: string;
  mnpReservationNumber: string;
  mnpReservationExpiry: string;
  freeOptionDeadline: string;
  fiberTransferType: FiberTransferType | '';
  fiberIspName: string;
  fiberConstructionFee: number | null;
  fiberMonthlyDiscount: number | null;
  fiberConstructionFeeMonths: number | null;
  benefits: BenefitRecord[];
  contractHolder: string;
  serviceUser: string;
  paymentMethod: string;
  planName: string;
  deviceName: string;
  status: LineStatus;
  memo: string;
  nextReviewDate: string;
  createdAt: string;
};

type LineDraftEnvelope = {
  schemaVersion: number;
  updatedAt: string;
  items: LineDraft[];
};

export type LineDraftStorageInfo = {
  schemaVersion: number | null;
  itemCount: number;
  updatedAt: string | null;
  format: LineDraftStorageFormat;
};

export type ImportBackupResult = {
  importedCount: number;
};

export type LineDraftStore = {
  load: () => LineDraft[];
  save: (drafts: LineDraft[]) => void;
  ensureCurrentVersion: () => void;
  getInfo: () => LineDraftStorageInfo;
  exportBackupJson: () => string;
  buildBackupFilename: () => string;
  importBackupJson: (raw: string) => ImportBackupResult;
  exportJson: () => string;
  importJson: (raw: string) => LineDraft[];
  getMetadata: () => { schemaVersion: number; itemCount: number; updatedAt: string | null; storageFormat: string };
};

type BenefitRecordInput = {
  id?: string;
  benefitType?: BenefitType;
  amount?: string | number | null;
  deadlineDate?: string;
  condition?: string;
  receivedFlag?: boolean;
  receivedDate?: string;
  memo?: string;
};

type LineDraftInput = {
  lineName: string;
  carrier: string;
  lineType: LineType;
  monthlyCost: number | null;
  phoneNumber: string;
  last4: string;
  contractHolderNote: string;
  contractStartDate?: string;
  contractEndDate?: string;
  plannedExitDate?: string;
  plannedExitType?: PlannedExitType | '';
  plannedNextCarrier?: string;
  mnpReservationNumber?: string;
  mnpReservationExpiry?: string;
  freeOptionDeadline?: string;
  fiberTransferType?: FiberTransferType | '';
  fiberIspName?: string;
  fiberConstructionFee?: string | number | null;
  fiberMonthlyDiscount?: string | number | null;
  fiberConstructionFeeMonths?: string | number | null;
  benefits?: BenefitRecordInput[];
  contractHolder?: string;
  serviceUser?: string;
  paymentMethod?: string;
  planName?: string;
  deviceName?: string;
  status: LineStatus;
  memo: string;
  nextReviewDate: string;
};

type NormalizableLineDraftInput = Omit<
  Partial<LineDraft>,
  'benefits' | 'fiberConstructionFee' | 'fiberMonthlyDiscount' | 'fiberConstructionFeeMonths'
> & {
  lineName: string;
  carrier: string;
  fiberConstructionFee?: string | number | null;
  fiberMonthlyDiscount?: string | number | null;
  fiberConstructionFeeMonths?: string | number | null;
  benefits?: BenefitRecordInput[] | BenefitRecord[];
};

const STORAGE_KEY = 'line-ops-ledger.line-drafts';
export { STORAGE_KEY as LINE_DRAFTS_STORAGE_KEY };

function isLineStatus(value: string): value is LineStatus {
  return LINE_STATUS_OPTIONS.includes(value as LineStatus);
}

function isLineType(value: string): value is LineType {
  return LINE_TYPE_OPTIONS.includes(value as LineType);
}

function isPlannedExitType(value: string): value is PlannedExitType {
  return PLANNED_EXIT_TYPE_OPTIONS.includes(value as PlannedExitType);
}

function isBenefitType(value: string): value is BenefitType {
  return BENEFIT_TYPE_OPTIONS.includes(value as BenefitType);
}

function isFiberTransferType(value: string): value is FiberTransferType {
  return FIBER_TRANSFER_TYPE_OPTIONS.includes(value as FiberTransferType);
}

function createId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `line_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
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

function normalizeDraftCollection(inputs: unknown[]): { drafts: LineDraft[]; changed: boolean; invalid: boolean } {
  const seenDraftIds = new Set<string>();
  const draftsNeedingIds: Array<{ draft: LineDraft; index: number }> = [];
  let changed = false;
  const drafts: LineDraft[] = [];

  for (const [index, item] of inputs.entries()) {
    if (!item || typeof item !== 'object') {
      continue;
    }

    const raw = item as Record<string, unknown>;
    const rawIdValid = isValidRecordId(raw.id);
    const rawBenefits = Array.isArray(raw.benefits) ? raw.benefits : [];
    if (
      rawBenefits.some(
        (benefit) =>
          benefit
          && typeof benefit === 'object'
          && !isValidRecordId((benefit as Record<string, unknown>).id),
      )
    ) {
      changed = true;
    }

    let normalized: LineDraft | null = null;
    try {
      normalized = normalizeLineDraft(
        item as Partial<LineDraft> & { lineName: string; carrier: string },
      );
    } catch {
      // A missing or non-text field makes only this row unreadable, not the whole ledger.
    }
    if (!normalized) {
      continue;
    }

    if (!rawIdValid || seenDraftIds.has(normalized.id)) {
      draftsNeedingIds.push({ draft: normalized, index });
      changed = true;
    } else {
      seenDraftIds.add(normalized.id);
    }

    const seenBenefitIds = new Set<string>();
    normalized.benefits = normalized.benefits.map((benefit) => {
      if (seenBenefitIds.has(benefit.id)) {
        changed = true;
        const nextBenefit = { ...benefit, id: createUniqueId(seenBenefitIds) };
        seenBenefitIds.add(nextBenefit.id);
        return nextBenefit;
      }

      seenBenefitIds.add(benefit.id);
      return benefit;
    });

    drafts.push(normalized);
  }

  const invalid = drafts.length !== inputs.length || drafts.some((draft, index) => {
    const raw = inputs[index] as Partial<LineDraft>;
    const dates = [
      raw.contractStartDate, raw.contractEndDate, raw.plannedExitDate,
      raw.mnpReservationExpiry, raw.freeOptionDeadline, raw.nextReviewDate,
    ];
    if (dates.some((value) => value != null && (typeof value !== 'string' || (value.trim() && !normalizeReviewDate(value))))) {
      return true;
    }
    return raw.benefits != null && (!Array.isArray(raw.benefits) || raw.benefits.length !== draft.benefits.length);
  });
  for (const { draft, index } of draftsNeedingIds) {
    // Damaged data stays in storage, so its readable rows need the same IDs on every load.
    let id = invalid ? `line_recovered_${index + 1}` : createUniqueId(seenDraftIds);
    while (seenDraftIds.has(id)) {
      id += '_';
    }
    draft.id = id;
    seenDraftIds.add(id);
  }

  return { drafts, changed, invalid };
}

export function formatLocalDateInputValue(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function normalizeReviewDate(value: string | null | undefined): string {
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

export function normalizeMonthlyCost(value: string | number | null | undefined): number | null {
  if (value == null || value === '') {
    return null;
  }

  const normalized = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isInteger(normalized) || normalized < 0) {
    return null;
  }

  return normalized;
}

function normalizePositiveInteger(value: string | number | null | undefined): number | null {
  if (value == null || value === '') {
    return null;
  }

  const normalized = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isInteger(normalized) || normalized <= 0) {
    return null;
  }

  return normalized;
}

export function normalizePhoneNumber(value: string | null | undefined): string {
  if (!value) {
    return '';
  }

  const digits = String(value).replace(/\D/g, '');
  return digits.length >= 10 && digits.length <= 11 ? digits : '';
}

export function normalizeLast4(value: string | null | undefined): string {
  if (!value) {
    return '';
  }

  const digits = String(value).replace(/\D/g, '');
  return digits.length === 4 ? digits : '';
}

function normalizeLineDraft(input: NormalizableLineDraftInput): LineDraft | null {
  const lineName = input.lineName.trim();
  const carrier = input.carrier.trim();
  const lineType = isLineType(String(input.lineType ?? '')) ? (input.lineType as LineType) : DEFAULT_LINE_TYPE;
  const monthlyCost = normalizeMonthlyCost(input.monthlyCost ?? null);
  const phoneNumber = normalizePhoneNumber(input.phoneNumber);
  const last4 = phoneNumber ? normalizeLast4(phoneNumber) : normalizeLast4(input.last4);
  const contractHolderNote = (input.contractHolderNote ?? '').trim();
  const contractStartDate = normalizeReviewDate(input.contractStartDate);
  const contractEndDate = normalizeReviewDate(input.contractEndDate);
  const plannedExitDate = normalizeReviewDate(input.plannedExitDate);
  const plannedExitType = isPlannedExitType(String(input.plannedExitType ?? ''))
    ? (input.plannedExitType as PlannedExitType)
    : '';
  const plannedNextCarrier = (input.plannedNextCarrier ?? '').trim();
  const mnpReservationNumber = (input.mnpReservationNumber ?? '').trim();
  const mnpReservationExpiry = normalizeReviewDate(input.mnpReservationExpiry);
  const freeOptionDeadline = normalizeReviewDate(input.freeOptionDeadline);
  const fiberTransferType = isFiberTransferType(String(input.fiberTransferType ?? ''))
    ? (input.fiberTransferType as FiberTransferType)
    : '';
  const fiberIspName = (input.fiberIspName ?? '').trim();
  const fiberConstructionFee = normalizeMonthlyCost(input.fiberConstructionFee ?? null);
  const fiberMonthlyDiscount = normalizeMonthlyCost(input.fiberMonthlyDiscount ?? null);
  const fiberConstructionFeeMonths = normalizePositiveInteger(input.fiberConstructionFeeMonths ?? null);
  const benefits = Array.isArray(input.benefits)
    ? input.benefits
      .map((item) => (item && typeof item === 'object' ? normalizeBenefitRecord(item) : null))
      .filter((item): item is BenefitRecord => item != null)
    : [];
  const contractHolder = (input.contractHolder ?? '').trim();
  const serviceUser = (input.serviceUser ?? '').trim();
  const paymentMethod = (input.paymentMethod ?? '').trim();
  const planName = (input.planName ?? '').trim();
  const deviceName = (input.deviceName ?? '').trim();
  const status = isLineStatus(String(input.status ?? '')) ? (input.status as LineStatus) : '利用中';
  const memo = (input.memo ?? '').trim();
  const nextReviewDate = normalizeReviewDate(input.nextReviewDate);
  const createdAt = input.createdAt && !Number.isNaN(new Date(input.createdAt).getTime()) ? input.createdAt : new Date().toISOString();

  if (!lineName || !carrier) {
    return null;
  }

  return {
    id: normalizeRecordId((input as { id?: unknown }).id),
    lineName,
    carrier,
    lineType,
    monthlyCost,
    phoneNumber,
    last4,
    contractHolderNote,
    contractStartDate,
    contractEndDate,
    plannedExitDate,
    plannedExitType,
    plannedNextCarrier,
    mnpReservationNumber,
    mnpReservationExpiry,
    freeOptionDeadline,
    fiberTransferType,
    fiberIspName,
    fiberConstructionFee,
    fiberMonthlyDiscount,
    fiberConstructionFeeMonths,
    benefits,
    contractHolder,
    serviceUser,
    paymentMethod,
    planName,
    deviceName,
    status,
    memo,
    nextReviewDate,
    createdAt,
  };
}

function normalizeBenefitRecord(input: BenefitRecordInput | BenefitRecord): BenefitRecord | null {
  if (input.receivedFlag != null && typeof input.receivedFlag !== 'boolean') {
    return null;
  }

  const amountRaw = input.amount ?? null;
  const amountInputProvided = amountRaw != null && String(amountRaw).trim() !== '';
  const amount = normalizeMonthlyCost(amountRaw);
  if (amountInputProvided && amount == null) {
    return null;
  }

  const deadlineDateRaw = String(input.deadlineDate ?? '').trim();
  const deadlineDate = normalizeReviewDate(deadlineDateRaw);
  if (deadlineDateRaw && !deadlineDate) {
    return null;
  }

  const receivedDateRaw = String(input.receivedDate ?? '').trim();
  let receivedDate = normalizeReviewDate(receivedDateRaw);
  if (receivedDateRaw && !receivedDate) {
    return null;
  }

  const condition = String(input.condition ?? '').trim();
  const memo = String(input.memo ?? '').trim();
  const receivedFlag = Boolean(input.receivedFlag);
  const benefitType = isBenefitType(String(input.benefitType ?? '')) ? (input.benefitType as BenefitType) : '現金';

  const isBlank = amount == null && !deadlineDate && !condition && !receivedFlag && !receivedDate && !memo;
  if (isBlank) {
    return null;
  }

  if (receivedFlag && !receivedDate) {
    receivedDate = formatLocalDateInputValue(new Date());
  }
  if (!receivedFlag) {
    receivedDate = '';
  }

  return {
    id: normalizeRecordId((input as { id?: unknown }).id),
    benefitType,
    amount,
    deadlineDate,
    condition,
    receivedFlag,
    receivedDate,
    memo,
  };
}

function createEnvelope(drafts: LineDraft[]): LineDraftEnvelope {
  return {
    schemaVersion: CURRENT_LINE_DRAFT_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    items: drafts,
  };
}

function readRawStorage(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }

  return window.localStorage.getItem(STORAGE_KEY);
}

function writeEnvelope(drafts: LineDraft[]): void {
  if (typeof window === 'undefined') {
    return;
  }

  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(createEnvelope(drafts)));
}

function parseStoredDrafts(raw: string | null): { drafts: LineDraft[]; info: LineDraftStorageInfo; needsWrite: boolean } {
  if (raw === null) {
    return {
      drafts: [],
      info: {
        schemaVersion: CURRENT_LINE_DRAFT_SCHEMA_VERSION,
        itemCount: 0,
        updatedAt: null,
        format: 'empty',
      },
      needsWrite: false,
    };
  }

  try {
    const parsed = JSON.parse(raw) as unknown;

    if (Array.isArray(parsed)) {
      const collection = normalizeDraftCollection(parsed);

      return {
        drafts: collection.drafts,
        info: {
          schemaVersion: null,
          itemCount: collection.drafts.length,
          updatedAt: null,
          format: collection.invalid ? 'invalid-data' : 'legacy-array',
        },
        needsWrite: !collection.invalid && collection.changed,
      };
    }

    if (parsed && typeof parsed === 'object' && Array.isArray((parsed as LineDraftEnvelope).items)) {
      const envelope = parsed as LineDraftEnvelope;
      const collection = normalizeDraftCollection(envelope.items);

      return {
        drafts: collection.drafts,
        info: {
          schemaVersion: typeof envelope.schemaVersion === 'number' ? envelope.schemaVersion : null,
          itemCount: collection.drafts.length,
          updatedAt: typeof envelope.updatedAt === 'string' ? envelope.updatedAt : null,
          format: collection.invalid ? 'invalid-data' : 'versioned-envelope',
        },
        needsWrite: !collection.invalid && collection.changed,
      };
    }
  } catch {
    return {
      drafts: [],
      info: {
        schemaVersion: null,
        itemCount: 0,
        updatedAt: null,
        format: 'invalid-data',
      },
      needsWrite: false,
    };
  }

  return {
    drafts: [],
    info: {
      schemaVersion: null,
      itemCount: 0,
      updatedAt: null,
      format: 'invalid-data',
    },
    needsWrite: false,
  };
}

class LocalStorageLineDraftStore implements LineDraftStore {
  load(): LineDraft[] {
    const parsed = parseStoredDrafts(readRawStorage());
    if (parsed.needsWrite) {
      writeEnvelope(parsed.drafts);
    }
    return parsed.drafts;
  }

  save(drafts: LineDraft[]): void {
    const raw = readRawStorage();
    if (raw !== null && parseStoredDrafts(raw).info.format === 'invalid-data') {
      keepUnreadableCopy(STORAGE_KEY, raw);
    }
    writeEnvelope(drafts);
  }

  ensureCurrentVersion(): void {
    const parsed = parseStoredDrafts(readRawStorage());
    if (parsed.info.format === 'invalid-data') {
      return;
    }

    if (
      parsed.needsWrite
      || parsed.info.format !== 'versioned-envelope'
      || parsed.info.schemaVersion !== CURRENT_LINE_DRAFT_SCHEMA_VERSION
    ) {
      writeEnvelope(parsed.drafts);
    }
  }

  getInfo(): LineDraftStorageInfo {
    return parseStoredDrafts(readRawStorage()).info;
  }

  exportBackupJson(): string {
    return JSON.stringify(createEnvelope(this.load()), null, 2);
  }

  buildBackupFilename(): string {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    return `${LINE_DRAFT_BACKUP_FILENAME_PREFIX}-${timestamp}.json`;
  }

  importBackupJson(raw: string): ImportBackupResult {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error('JSON バックアップの形式が不正です。');
    }

    let items: unknown[] = [];
    if (Array.isArray(parsed)) {
      items = parsed;
    } else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as LineDraftEnvelope).items)) {
      items = (parsed as LineDraftEnvelope).items;
    } else {
      throw new Error('JSON バックアップの形式が不正です。');
    }

    let collection: ReturnType<typeof normalizeDraftCollection>;
    try {
      collection = normalizeDraftCollection(items);
    } catch {
      throw new Error('JSON バックアップの形式が不正です。');
    }
    if (collection.invalid) {
      throw new Error('JSON バックアップの形式が不正です。');
    }

    writeEnvelope(collection.drafts);
    return { importedCount: collection.drafts.length };
  }

  exportJson(): string {
    return this.exportBackupJson();
  }

  importJson(raw: string): LineDraft[] {
    this.importBackupJson(raw);
    return this.load();
  }

  getMetadata(): { schemaVersion: number; itemCount: number; updatedAt: string | null; storageFormat: string } {
    const info = this.getInfo();
    return {
      schemaVersion: info.schemaVersion ?? CURRENT_LINE_DRAFT_SCHEMA_VERSION,
      itemCount: info.itemCount,
      updatedAt: info.updatedAt,
      storageFormat: info.format,
    };
  }
}

export const lineDraftStore: LineDraftStore = new LocalStorageLineDraftStore();

export function createLineDraft(input: LineDraftInput): LineDraft {
  const normalized = normalizeLineDraft(input);
  if (!normalized) {
    throw new Error('invalid line draft');
  }
  return normalized;
}

export function updateLineDraft(draft: LineDraft, input: LineDraftInput): LineDraft {
  const normalized = normalizeLineDraft({
    ...draft,
    ...input,
    id: draft.id,
    createdAt: draft.createdAt,
  });

  if (!normalized) {
    throw new Error('invalid line draft');
  }

  return normalized;
}
