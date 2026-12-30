import { useEffect, useRef, useState, type ReactElement } from 'react';
import { NavLink } from 'react-router';
import {
  ACTIVITY_TYPE_LABEL_MAX_LENGTH,
  ACTIVITY_TYPE_MAX_CUSTOM,
  BUILT_IN_ACTIVITY_TYPES,
  ACTIVITY_TYPES_STORAGE_KEY,
  loadCustomActivityTypes,
  saveCustomActivityTypes,
} from '../lib/activityTypeSettings';
import { COLLAPSED_MEMO_SECTIONS_STORAGE_KEY, loadCollapsedActivityMemoSections, saveCollapsedActivityMemoSections } from '../lib/collapsedActivityMemoSections';
import { CUSTOM_MEMO_TEMPLATES_STORAGE_KEY, loadCustomActivityMemoTemplates, saveCustomActivityMemoTemplates } from '../lib/customActivityMemoTemplates';
import { HIDDEN_MEMO_TEMPLATES_STORAGE_KEY, loadHiddenActivityMemoTemplates, saveHiddenActivityMemoTemplates } from '../lib/hiddenActivityMemoTemplates';
import {
  CURRENT_LINE_DRAFT_SCHEMA_VERSION,
  LINE_DRAFTS_STORAGE_KEY,
  lineDraftStore,
  type LineDraftStorageInfo,
} from '../lib/lineDrafts';
import { LINE_HISTORY_STORAGE_KEY, lineHistoryStore } from '../lib/lineHistory';
import { PINNED_MEMO_TEMPLATES_STORAGE_KEY, loadPinnedActivityMemoTemplates, savePinnedActivityMemoTemplates } from '../lib/pinnedActivityMemoTemplates';
import {
  getDefaultNotificationSettings,
  loadNotificationSettings,
  REVIEW_INTERVAL_DAYS_MAX,
  REVIEW_INTERVAL_DAYS_MIN,
  saveNotificationSettings,
  type NotificationRelaunchPolicy,
  type NotificationReminderWindow,
  type NotificationSettings,
} from '../lib/notificationSettings';
import {
  captureLocalStorageValues,
  readStoragePersistenceState,
  readUnreadableCopies,
  requestPersistentStorage,
  type StoragePersistenceState,
} from '../lib/storage';

const BACKUP_STORAGE_KEYS = [
  LINE_DRAFTS_STORAGE_KEY,
  LINE_HISTORY_STORAGE_KEY,
  CUSTOM_MEMO_TEMPLATES_STORAGE_KEY,
  PINNED_MEMO_TEMPLATES_STORAGE_KEY,
  HIDDEN_MEMO_TEMPLATES_STORAGE_KEY,
  COLLAPSED_MEMO_SECTIONS_STORAGE_KEY,
  ACTIVITY_TYPES_STORAGE_KEY,
];

const initialState: StoragePersistenceState = {
  supported: false,
  persisted: null,
  quotaEstimate: '確認中…',
  errorMessage: null,
};

const initialStorageInfo: LineDraftStorageInfo = {
  schemaVersion: CURRENT_LINE_DRAFT_SCHEMA_VERSION,
  itemCount: 0,
  updatedAt: null,
  format: 'empty',
};

function formatUpdatedAt(value: string | null): string {
  if (!value) {
    return '未保存';
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function formatStorageFormat(value: LineDraftStorageInfo['format']): string {
  switch (value) {
    case 'empty':
      return '未保存';
    case 'legacy-array':
      return '旧配列形式';
    case 'versioned-envelope':
      return 'versioned envelope';
    case 'invalid-data':
      return '不正データ';
    default:
      return '不明';
  }
}

function formatSchemaVersion(value: number | null): string {
  return value == null ? '不明' : `v${value}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isBackupCollection(value: unknown): boolean {
  return Array.isArray(value) || (isRecord(value) && Array.isArray(value.items));
}

function readStringArrayField(source: Record<string, unknown>, key: string): string[] {
  const value = source[key];
  return Array.isArray(value) && value.every((item) => typeof item === 'string') ? value : [];
}

function hasStringArrayField(source: Record<string, unknown>, key: string): boolean {
  const value = source[key];
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function buildActivityMemoPreferencesBackup(): Record<string, string[]> {
  return {
    customTemplates: loadCustomActivityMemoTemplates(),
    pinnedTemplates: loadPinnedActivityMemoTemplates(),
    hiddenTemplates: loadHiddenActivityMemoTemplates(),
    collapsedSections: loadCollapsedActivityMemoSections(),
  };
}

function importActivityMemoPreferencesBackup(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }

  if (
    !hasStringArrayField(value, 'customTemplates')
    || !hasStringArrayField(value, 'pinnedTemplates')
    || !hasStringArrayField(value, 'hiddenTemplates')
    || !hasStringArrayField(value, 'collapsedSections')
  ) {
    return false;
  }

  saveCustomActivityMemoTemplates(readStringArrayField(value, 'customTemplates'));
  savePinnedActivityMemoTemplates(readStringArrayField(value, 'pinnedTemplates'));
  saveHiddenActivityMemoTemplates(readStringArrayField(value, 'hiddenTemplates'));
  saveCollapsedActivityMemoSections(readStringArrayField(value, 'collapsedSections'));
  return true;
}

function importCustomActivityTypesBackup(value: unknown): string[] | null {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    return null;
  }

  const nextTypes = value
    .map((item) => item.trim())
    .filter((item) => item.length > 0 && item.length <= ACTIVITY_TYPE_LABEL_MAX_LENGTH)
    .slice(0, ACTIVITY_TYPE_MAX_CUSTOM);
  saveCustomActivityTypes(nextTypes);
  return nextTypes;
}

function formatReminderWindow(value: NotificationReminderWindow): string {
  switch (value) {
    case 'overdue':
      return '期限超過だけを対象にする';
    case 'today':
      return '今日期限までを対象にする';
    case 'within-3-days':
      return '3日以内までを対象にする';
    case 'within-7-days':
      return '7日以内までを対象にする';
    default:
      return '不明';
  }
}

function formatRelaunchPolicy(value: NotificationRelaunchPolicy): string {
  switch (value) {
    case 'none':
      return '再通知しない';
    case 'on-app-launch':
      return '次回起動時に再表示する';
    default:
      return '不明';
  }
}

export type SettingsSectionKey = 'storage' | 'backup' | 'notifications' | 'activity-types';

const SETTINGS_SECTIONS: Array<{ key: SettingsSectionKey; label: string; description: string }> = [
  { key: 'storage', label: 'ストレージ', description: '永続化状態と保存データ情報を確認します。' },
  { key: 'backup', label: 'バックアップ', description: '主台帳と履歴のエクスポート / 復元を行います。' },
  { key: 'notifications', label: '通知設定', description: '通知対象と確認間隔の最小方針を調整します。' },
  { key: 'activity-types', label: '活動種別', description: '履歴入力で使うカスタム活動種別を管理します。' },
];

export function SettingsPage({ section }: { section: SettingsSectionKey }): ReactElement {
  const [state, setState] = useState<StoragePersistenceState>(initialState);
  const [storageInfo, setStorageInfo] = useState<LineDraftStorageInfo>(initialStorageInfo);
  const [notificationSettings, setNotificationSettings] = useState<NotificationSettings>(() =>
    getDefaultNotificationSettings(),
  );
  const [loading, setLoading] = useState(true);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [customActivityTypes, setCustomActivityTypes] = useState<string[]>(() => loadCustomActivityTypes());
  const [newActivityType, setNewActivityType] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function refresh(): Promise<void> {
    setLoading(true);
    const nextState = await readStoragePersistenceState();
    lineDraftStore.ensureCurrentVersion();
    const nextStorageInfo = lineDraftStore.getInfo();
    const nextNotificationSettings = loadNotificationSettings();
    setState(nextState);
    setStorageInfo(nextStorageInfo);
    setNotificationSettings(nextNotificationSettings);
    setLoading(false);
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function handleRequestPersistence(): Promise<void> {
    const result = await requestPersistentStorage();

    if (result.errorMessage) {
      setActionMessage(`永続化要求に失敗: ${result.errorMessage}`);
    } else if (result.granted) {
      setActionMessage('永続化要求が許可されました。');
    } else {
      setActionMessage('永続化要求は利用可能ですが、この環境では許可されませんでした。');
    }

    await refresh();
  }

  function readUnreadableData(): Record<string, string> {
    const data: Record<string, string> = {
      ...readUnreadableCopies(LINE_DRAFTS_STORAGE_KEY),
      ...readUnreadableCopies(LINE_HISTORY_STORAGE_KEY),
    };
    const drafts = window.localStorage.getItem(LINE_DRAFTS_STORAGE_KEY);
    if (drafts && lineDraftStore.getInfo().format === 'invalid-data') data[LINE_DRAFTS_STORAGE_KEY] = drafts;
    const history = window.localStorage.getItem(LINE_HISTORY_STORAGE_KEY);
    if (history && lineHistoryStore.hasUnreadableRows()) data[LINE_HISTORY_STORAGE_KEY] = history;
    return data;
  }

  function handleExportUnreadable(): void {
    const url = URL.createObjectURL(new Blob([JSON.stringify(readUnreadableData(), null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'line-ops-ledger-unreadable-data.json';
    link.click();
    URL.revokeObjectURL(url);
  }

  function handleExportBackup(): void {
    try {
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const combined = {
        exportedAt: new Date().toISOString(),
        version: 3,
        lineDrafts: JSON.parse(lineDraftStore.exportJson()),
        lineHistory: JSON.parse(lineHistoryStore.exportJson()),
        activityMemoPreferences: buildActivityMemoPreferencesBackup(),
        customActivityTypes: loadCustomActivityTypes(),
      };
      const json = JSON.stringify(combined, null, 2);
      const filename = `line-ops-ledger-backup-${timestamp}.json`;
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
      setActionMessage(`統合バックアップをエクスポートしました: ${filename}`);
    } catch (error) {
      setActionMessage(error instanceof Error ? error.message : 'エクスポートに失敗しました。');
    }
  }

  async function handleImportFile(event: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    let restorePreviousValues: (() => void) | undefined;
    try {
      const raw = await file.text();
      const parsed: unknown = JSON.parse(raw);

      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        'lineDrafts' in parsed &&
        'lineHistory' in parsed
      ) {
        restorePreviousValues = captureLocalStorageValues(BACKUP_STORAGE_KEYS);
        const combined = parsed as { lineDrafts: unknown; lineHistory: unknown; activityMemoPreferences?: unknown; customActivityTypes?: unknown };
        if (!isBackupCollection(combined.lineDrafts) || !isBackupCollection(combined.lineHistory)) {
          throw new Error('JSON バックアップの形式が不正です。');
        }
        const importedHistory = lineHistoryStore.parseBackup(combined.lineHistory);
        const importedDrafts = lineDraftStore.importJson(JSON.stringify(combined.lineDrafts));
        lineHistoryStore.importJson(JSON.stringify(importedHistory));
        const importedActivityMemoPreferences = importActivityMemoPreferencesBackup(combined.activityMemoPreferences);
        const importedCustomActivityTypes = importCustomActivityTypesBackup(combined.customActivityTypes);
        restorePreviousValues = undefined;
        if (importedCustomActivityTypes) {
          setCustomActivityTypes(importedCustomActivityTypes);
        }
        await refresh();
        const importedSettingsLabels = [
          importedActivityMemoPreferences ? '活動メモ候補設定' : null,
          importedCustomActivityTypes ? '活動種別設定' : null,
        ].filter(Boolean);
        setActionMessage(
          importedSettingsLabels.length > 0
            ? `統合バックアップを復元しました（主台帳 ${importedDrafts.length} 件 / 履歴 ${importedHistory.length} 件 / ${importedSettingsLabels.join(' / ')}）。`
            : `統合バックアップを復元しました（主台帳 ${importedDrafts.length} 件 / 履歴 ${importedHistory.length} 件）。`,
        );
      } else {
        const result = lineDraftStore.importBackupJson(raw);
        await refresh();
        setActionMessage(`主台帳バックアップを復元しました（${result.importedCount} 件）。`);
      }
    } catch (error) {
      try {
        restorePreviousValues?.();
      } catch {
        setActionMessage('インポートに失敗し、復元前の保存内容に戻せませんでした。');
        return;
      }
      setActionMessage(error instanceof Error ? error.message : 'インポートに失敗しました。');
    } finally {
      event.target.value = '';
    }
  }

  function updateNotificationSettings(nextSettings: NotificationSettings): void {
    setNotificationSettings(nextSettings);
    saveNotificationSettings(nextSettings);
    setActionMessage('通知設定を保存しました。');
  }

  function handleAddActivityType(): void {
    const label = newActivityType.trim();
    if (!label) return;
    if (label.length > ACTIVITY_TYPE_LABEL_MAX_LENGTH) {
      setActionMessage(`活動種別は${ACTIVITY_TYPE_LABEL_MAX_LENGTH}文字以内で入力してください。`);
      return;
    }
    if ((BUILT_IN_ACTIVITY_TYPES as readonly string[]).includes(label) || customActivityTypes.includes(label)) {
      setActionMessage('同じ名前の活動種別がすでに存在します。');
      return;
    }
    if (customActivityTypes.length >= ACTIVITY_TYPE_MAX_CUSTOM) {
      setActionMessage(`カスタム活動種別は${ACTIVITY_TYPE_MAX_CUSTOM}件まで登録できます。`);
      return;
    }
    const next = [...customActivityTypes, label];
    setCustomActivityTypes(next);
    saveCustomActivityTypes(next);
    setNewActivityType('');
    setActionMessage(`「${label}」を活動種別に追加しました。`);
  }

  function handleRemoveActivityType(label: string): void {
    const next = customActivityTypes.filter((t) => t !== label);
    setCustomActivityTypes(next);
    saveCustomActivityTypes(next);
    setActionMessage(`「${label}」を削除しました。`);
  }

  const persistenceLabel = !state.supported
    ? '非対応'
    : state.persisted === true
      ? '有効'
      : state.persisted === false
        ? '未許可'
        : '未確認';
  const currentSection = SETTINGS_SECTIONS.find((item) => item.key === section) ?? SETTINGS_SECTIONS[0];
  const showStorageSection = section === 'storage';
  const showBackupSection = section === 'backup';
  const showNotificationSection = section === 'notifications';
  const showActivityTypesSection = section === 'activity-types';

  return (
    <div className="page">
      <header className="page__header">
        <div>
          <p className="eyebrow">Settings</p>
          <h2>{currentSection.label}</h2>
          <p className="page__lead">
            {currentSection.description}
          </p>
        </div>
      </header>

      <section className="card-grid card-grid--single">
        <article className="card">
          <div className="card__header">
            <h3>設定メニュー</h3>
            <span className="badge">{currentSection.label}</span>
          </div>
          <div className="button-row button-row--tight">
            {SETTINGS_SECTIONS.map((item) => (
              <NavLink
                key={item.key}
                to={`/settings/${item.key}`}
                className={({ isActive }: { isActive: boolean }) => (isActive ? 'button button--primary' : 'button')}
              >
                {item.label}
              </NavLink>
            ))}
          </div>
        </article>
      </section>

      <section className="card-grid card-grid--single">
        {showStorageSection ? (
        <article className="card">
          <div className="card__header">
            <h3>StorageManager API</h3>
            <span className={state.persisted ? 'badge badge--ok' : 'badge'}>{persistenceLabel}</span>
          </div>

          <dl className="definition-list">
            <div>
              <dt>API対応</dt>
              <dd>{state.supported ? '対応' : '非対応'}</dd>
            </div>
            <div>
              <dt>永続化状態</dt>
              <dd>{persistenceLabel}</dd>
            </div>
            <div>
              <dt>容量目安</dt>
              <dd>{loading ? '確認中…' : state.quotaEstimate}</dd>
            </div>
          </dl>

          {state.errorMessage ? <p className="notice notice--warn">{state.errorMessage}</p> : null}
          {actionMessage ? <p className="notice">{actionMessage}</p> : null}

          <div className="button-row">
            <button type="button" className="button button--primary" onClick={() => void handleRequestPersistence()}>
              persist を要求する
            </button>
            <button type="button" className="button" onClick={() => void refresh()}>
              再確認する
            </button>
          </div>
        </article>
        ) : null}

        {showStorageSection ? (
        <article className="card">
          <div className="card__header">
            <h3>保存データ情報</h3>
            <span className="badge">{formatSchemaVersion(storageInfo.schemaVersion)}</span>
          </div>

          <dl className="definition-list">
            <div>
              <dt>schema version</dt>
              <dd>{formatSchemaVersion(storageInfo.schemaVersion)}</dd>
            </div>
            <div>
              <dt>保存件数</dt>
              <dd>{storageInfo.itemCount}件</dd>
            </div>
            <div>
              <dt>最終更新時刻</dt>
              <dd>{formatUpdatedAt(storageInfo.updatedAt)}</dd>
            </div>
            <div>
              <dt>保存形式</dt>
              <dd>{formatStorageFormat(storageInfo.format)}</dd>
            </div>
          </dl>

          <p className="muted">
            読み込める旧配列形式の保存データは、この画面を開いた時点で現行の versioned envelope へ読み替えます。不正な行や特典を含む場合は、元の保存内容を保持します。
          </p>
          {Object.keys(readUnreadableData()).length > 0 ? (
            <>
              <p className="notice notice--warn">
                読み取れない行を含む元のデータがあります。通常のバックアップには入りません。ファイルに保存できます。
              </p>
              <div className="button-row">
                <button type="button" className="button" onClick={handleExportUnreadable}>
                  元のデータを保存
                </button>
              </div>
            </>
          ) : null}
        </article>
        ) : null}

        {showBackupSection ? (
        <article className="card">
          <div className="card__header">
            <h3>統合バックアップ</h3>
            <span className="badge">手動退避</span>
          </div>

          <p className="muted">
            回線台帳、契約履歴、活動メモ候補設定、活動種別設定をまとめて1ファイルに退避できます。復元時も一括で戻ります。旧形式（台帳のみ / 台帳＋履歴）の JSON も読み込めます。
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden-file-input"
            onChange={(event) => void handleImportFile(event)}
          />

          <div className="button-row">
            <button type="button" className="button button--primary" onClick={handleExportBackup}>
              バックアップをエクスポート
            </button>
            <button type="button" className="button" onClick={() => fileInputRef.current?.click()}>
              バックアップを復元
            </button>
          </div>

          {actionMessage ? <p className="notice">{actionMessage}</p> : null}
        </article>
        ) : null}

        {showNotificationSection ? (
        <article className="card">
          <div className="card__header">
            <h3>通知設定</h3>
            <span className={notificationSettings.enabled ? 'badge badge--ok' : 'badge'}>
              {notificationSettings.enabled ? '利用する' : '利用しない'}
            </span>
          </div>

          <form className="form-grid">
            <label className="field field--full">
              <span>通知を使うか</span>
              <select
                value={notificationSettings.enabled ? 'enabled' : 'disabled'}
                onChange={(event) =>
                  updateNotificationSettings({
                    ...notificationSettings,
                    enabled: event.target.value === 'enabled',
                  })
                }
              >
                <option value="disabled">使わない</option>
                <option value="enabled">使う</option>
              </select>
            </label>

            <label className="field">
              <span>通知対象の期限</span>
              <select
                value={notificationSettings.reminderWindow}
                onChange={(event) =>
                  updateNotificationSettings({
                    ...notificationSettings,
                    reminderWindow: event.target.value as NotificationReminderWindow,
                  })
                }
              >
                <option value="overdue">{formatReminderWindow('overdue')}</option>
                <option value="today">{formatReminderWindow('today')}</option>
                <option value="within-3-days">{formatReminderWindow('within-3-days')}</option>
                <option value="within-7-days">{formatReminderWindow('within-7-days')}</option>
              </select>
            </label>

            <label className="field">
              <span>再通知の扱い</span>
              <select
                value={notificationSettings.relaunchPolicy}
                onChange={(event) =>
                  updateNotificationSettings({
                    ...notificationSettings,
                    relaunchPolicy: event.target.value as NotificationRelaunchPolicy,
                  })
                }
              >
                <option value="none">{formatRelaunchPolicy('none')}</option>
                <option value="on-app-launch">{formatRelaunchPolicy('on-app-launch')}</option>
              </select>
            </label>

            <label className="field field--full">
              <span>活動後の次回確認日サジェスト（日数）</span>
              <input
                type="number"
                min={REVIEW_INTERVAL_DAYS_MIN}
                max={REVIEW_INTERVAL_DAYS_MAX}
                value={notificationSettings.reviewIntervalDays}
                onChange={(event) => {
                  const val = parseInt(event.target.value, 10);
                  if (!Number.isNaN(val) && val >= REVIEW_INTERVAL_DAYS_MIN && val <= REVIEW_INTERVAL_DAYS_MAX) {
                    updateNotificationSettings({ ...notificationSettings, reviewIntervalDays: val });
                  }
                }}
              />
              <span className="muted">活動を記録した後に「次回確認日を更新しますか？」で提案される日数です（1〜365日）。</span>
            </label>
          </form>

          <p className="muted">
            この MVP では、アプリを閉じている間の通知配信は保証しません。ここでは「どこまでを通知対象とみなすか」と
            「次回起動時に再表示するか」の最小方針だけを保存します。
          </p>
        </article>
        ) : null}

        {showActivityTypesSection ? (
        <article className="card">
          <div className="card__header">
            <h3>カスタム活動種別</h3>
            <span className="badge">{customActivityTypes.length}件</span>
          </div>

          <p className="muted">
            活動ログ記録時のプルダウンに表示する独自の種別を追加できます（最大{ACTIVITY_TYPE_MAX_CUSTOM}件）。
          </p>

          {customActivityTypes.length > 0 ? (
            <ul className="list">
              {customActivityTypes.map((label) => (
                <li key={label} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                  <span>{label}</span>
                  <button type="button" className="button button--sm" onClick={() => handleRemoveActivityType(label)}>
                    削除
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">カスタム種別はまだありません。</p>
          )}

          <div className="field" style={{ marginTop: '1rem' }}>
            <span>新しい種別名</span>
            <input
              type="text"
              value={newActivityType}
              maxLength={ACTIVITY_TYPE_LABEL_MAX_LENGTH}
              placeholder="例: データ速度確認"
              onChange={(event) => setNewActivityType(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                // 日本語の変換を確定する Enter では追加しない（keyCode 229 は Safari の確定直後の Enter）
                if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                event.preventDefault();
                handleAddActivityType();
              }}
            />
          </div>

          <div className="button-row">
            <button
              type="button"
              className="button button--primary"
              disabled={!newActivityType.trim() || customActivityTypes.length >= ACTIVITY_TYPE_MAX_CUSTOM}
              onClick={handleAddActivityType}
            >
              追加する
            </button>
          </div>
        </article>
        ) : null}
      </section>
    </div>
  );
}
