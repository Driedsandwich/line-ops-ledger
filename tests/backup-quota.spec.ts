import { expect, test } from '@playwright/test';

test('integrated restore keeps every previous value if a late storage write exceeds quota', async ({ page }) => {
  const draft = { id: 'line', lineName: '保存済み回線', carrier: 'NTTドコモ' };
  const history = {
    id: 'history',
    phoneNumber: '09012345678',
    carrier: 'NTTドコモ',
    status: '利用中',
    contractStartDate: '2025-01-01',
  };
  const storage = {
    'line-ops-ledger.line-drafts': JSON.stringify({ schemaVersion: 8, items: [draft] }),
    'line-ops-ledger.line-history': JSON.stringify({ schemaVersion: 3, items: [history] }),
    'line-ops-ledger.custom-activity-memo-templates': JSON.stringify(['保存済み候補']),
    'line-ops-ledger.pinned-activity-memo-templates': null,
    'line-ops-ledger.hidden-activity-memo-templates': JSON.stringify(['保存済み非表示']),
    'line-ops-ledger.collapsed-activity-memo-sections': JSON.stringify(['recent']),
    'line-ops-ledger.activity-types': JSON.stringify(['保存済み活動']),
  };

  await page.addInitScript((values) => {
    for (const [key, value] of Object.entries(values)) {
      if (value !== null) localStorage.setItem(key, value);
    }
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'line-ops-ledger.activity-types' && value.includes('復元候補の活動')) {
        throw new DOMException('Mock storage quota exceeded', 'QuotaExceededError');
      }
      setItem.call(this, key, value);
    };
  }, storage);

  await page.goto('/settings/backup');
  await page.locator('input[type=file]').setInputFiles({
    name: 'backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({
      lineDrafts: { items: [{ ...draft, lineName: '復元候補の回線' }] },
      lineHistory: [{ ...history, memo: '復元候補の履歴' }],
      customActivityTypes: ['復元候補の活動'],
      activityMemoPreferences: {
        customTemplates: ['復元候補'],
        pinnedTemplates: ['復元候補'],
        hiddenTemplates: [],
        collapsedSections: [],
      },
    })),
  });

  await expect(page.getByText(/Mock storage quota exceeded/)).toBeVisible();
  expect(await page.evaluate((keys) =>
    Object.fromEntries(keys.map((key) => [key, localStorage.getItem(key)])),
  Object.keys(storage))).toEqual(storage);
});
