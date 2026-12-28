import { expect, test } from '@playwright/test';

const draftKey = 'line-ops-ledger.line-drafts';
const historyKey = 'line-ops-ledger.line-history';
const originalDraft = {
  id: 'original-line',
  lineName: '保存済み回線',
  carrier: 'NTTドコモ',
  phoneNumber: '09098765432',
  status: '利用中',
  contractStartDate: '2025-02-01',
};
const originalHistory = {
  id: 'original-history',
  phoneNumber: '09012345678',
  carrier: 'NTTドコモ',
  status: '利用中',
  contractStartDate: '2025-01-01',
  memo: '保存済み履歴',
};
const originalDrafts = JSON.stringify({ schemaVersion: 8, items: [originalDraft] });
const originalHistoryEntries = JSON.stringify({ schemaVersion: 3, items: [originalHistory] });

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await page.evaluate(
    (entries) => entries.forEach(([key, value]) => localStorage.setItem(key, value)),
    [[draftKey, originalDrafts], [historyKey, originalHistoryEntries]],
  );
});

for (const [name, contents] of [
  ['truncated JSON', '{"items": ['],
  ['a primary ledger backup', originalDrafts],
  ['an empty v8 ledger', JSON.stringify({ schemaVersion: 8, items: [] })],
  ['a malformed activity log', JSON.stringify([{ ...originalHistory, activityLogs: [{ activityMemo: '残す' }, 42] }])],
]) {
  test(`standalone history import rejects ${name} without clearing saved history`, async ({ page }) => {
    await page.goto('/lines/history');
    await page.locator('#history-form input[type=file]').setInputFiles({
      name: 'history.json',
      mimeType: 'application/json',
      buffer: Buffer.from(contents),
    });

    await expect.soft(page.getByText(/契約履歴 JSON の読み込みに失敗しました/)).toBeVisible({ timeout: 2000 });
    expect(await page.evaluate((key) => localStorage.getItem(key), historyKey)).toBe(originalHistoryEntries);
  });
}

for (const [invalidCollection, items] of [
  ['lineDrafts', [null]],
  ['lineHistory', [null]],
  ['benefits', [{ ...originalDraft, benefits: [{ amount: 900 }, null] }]],
] as const) {
  test(`integrated restore rejects an invalid ${invalidCollection} row before replacing either collection`, async ({ page }) => {
    const backup = {
      lineDrafts: { schemaVersion: 7, items: [{ ...originalDraft, lineName: '置換候補' }] },
      lineHistory: [{ ...originalHistory, memo: '置換候補' }],
      [invalidCollection === 'benefits' ? 'lineDrafts' : invalidCollection]: { items },
    };

    await page.goto('/settings/backup');
    await page.locator('input[type=file]').setInputFiles({
      name: 'backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(backup)),
    });

    await expect.soft(page.getByText('JSON バックアップの形式が不正です。')).toBeVisible({ timeout: 2000 });
    expect(await page.evaluate((keys) => keys.map((key) => localStorage.getItem(key)), [draftKey, historyKey]))
      .toEqual([originalDrafts, originalHistoryEntries]);
  });
}

test('standalone history import accepts a history export annotated with a line name', async ({ page }) => {
  await page.goto('/lines/history');
  await page.locator('#history-form input[type=file]').setInputFiles({
    name: 'line-history-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify([{
      ...originalHistory,
      id: 'annotated-history',
      lineName: '照合用の回線名',
      activityLogs: [{ id: 'activity', activityDate: '2025-02-01', activityMemo: '書き出した活動メモ📱' }],
    }])),
  });

  await expect(page.getByText('契約履歴を 1 件読み込みました。')).toBeVisible();
  await expect(page.locator('#history-timeline').getByText('書き出した活動メモ📱')).toBeVisible();
});

test('standalone history import still rejects an unversioned primary ledger', async ({ page }) => {
  await page.goto('/lines/history');
  await page.locator('#history-form input[type=file]').setInputFiles({
    name: 'line-drafts.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify([originalDraft])),
  });

  await expect(page.getByText(/契約履歴 JSON の読み込みに失敗しました/)).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), historyKey)).toBe(originalHistoryEntries);
});
