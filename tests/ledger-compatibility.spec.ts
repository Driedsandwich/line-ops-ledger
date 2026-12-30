import { expect, test } from '@playwright/test';

const draftKey = 'line-ops-ledger.line-drafts';
const historyKey = 'line-ops-ledger.line-history';
const formDraftKey = 'line-ops-ledger.history-form-draft';
const phone = '09012341234';
const line = {
  id: 'legacy-line',
  lineName: '家族回線',
  carrier: 'NTTドコモ',
  phoneNumber: phone,
  contractStartDate: '2025-07-01',
  nextReviewDate: '2026-06-16',
  createdAt: '2025-07-01T01:00:00Z',
};
const history = {
  phoneNumber: phone,
  carrier: 'NTTドコモ',
  status: '利用中',
  contractStartDate: line.contractStartDate,
};

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-06-15T01:00:00Z'));
});

test('review date can be updated after another tab only migrates the ledger format', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(([key, saved]) => localStorage.setItem(key, JSON.stringify([saved])), [draftKey, line] as const);
  await page.goto('/lines/history');
  await page.getByLabel('電話番号 *').fill(phone);
  await page.getByLabel('キャリア *').fill(line.carrier);
  await page.getByLabel('契約開始日 *').fill(line.contractStartDate);
  await page.locator('#history-form label:has-text("活動日") input').fill('2026-06-10');
  await page.getByRole('button', { name: '履歴を保存する' }).click();

  const suggestion = page.locator('#history-form .notice').filter({ hasText: '次回確認日を' });
  const suggestedDate = await suggestion.locator('strong').innerText();

  const settings = await context.newPage();
  await settings.goto('/settings/storage');
  await expect(settings.getByRole('heading', { name: '保存データ情報' })).toBeVisible();
  await expect.poll(() => page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).schemaVersion, draftKey)).toBe(8);

  await suggestion.getByRole('button', { name: '更新する' }).click();
  await expect(page.getByText(`「${line.lineName}」の次回確認日を ${suggestedDate} に更新しました。`)).toBeVisible({ timeout: 2500 });
  const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).items, draftKey);
  expect(saved).toMatchObject([{ ...line, nextReviewDate: suggestedDate }]);
});

test('a readable old history without an ID keeps its restored edit', async ({ page }) => {
  const old = { ...history, activityLogs: [{ activityDate: '2026-06-11', activityMemo: '開通を確認した' }] };
  const initial = JSON.stringify([old, { ...history, phoneNumber: '000' }]);
  await page.goto('/');
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [historyKey, initial]);
  await page.goto('/lines/history');
  const timeline = page.locator('#history-timeline');
  await expect(timeline).toContainText('開通を確認した');
  expect(await page.evaluate((key) => localStorage.getItem(key), historyKey)).toBe(initial);

  const memo = page.locator('#history-form label:has-text("活動メモ") textarea');
  await timeline.getByRole('button', { name: '編集する' }).click();
  await memo.fill('編集中で閉じた');
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), formDraftKey)).toContain('編集中で閉じた');
  await page.reload();
  await expect(memo).toHaveValue('編集中で閉じた');
  await page.getByRole('button', { name: '履歴を更新する' }).click();
  await expect(page.getByText('契約履歴を更新しました。')).toBeVisible({ timeout: 2500 });
  await expect(timeline).toContainText('編集中で閉じた');
});

test('a stored legacy activity is visible when its newer log array only contains a blank placeholder', async ({ page }) => {
  const old = {
    ...history,
    id: 'old-history',
    activityDate: '2026-06-11',
    activityType: '通話実施',
    activityMemo: '旧形式の通話メモ',
    activityLogs: [{}],
  };
  const initial = JSON.stringify([old]);
  await page.goto('/');
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [historyKey, initial]);
  await page.goto('/lines/history');

  await expect(page.locator('#history-timeline')).toContainText(old.activityMemo, { timeout: 2500 });
  await page.locator('input[type=file]').setInputFiles({
    name: 'old-history.json',
    mimeType: 'application/json',
    buffer: Buffer.from(initial),
  });
  await expect(page.getByText('契約履歴を 1 件読み込みました。')).toBeVisible({ timeout: 2500 });
  const saved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)!).items, historyKey);
  expect(saved).toMatchObject([{
    activityLogs: [{ activityDate: old.activityDate, activityType: old.activityType, activityMemo: old.activityMemo }],
  }]);
});
