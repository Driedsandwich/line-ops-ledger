import { expect, test } from '@playwright/test';

test('opening storage settings preserves unreadable legacy ledger data', async ({ page }) => {
  const storageKey = 'line-ops-ledger.line-drafts';
  const raw = JSON.stringify({
    schemaVersion: 7,
    items: [
      { id: 'old-line', lineName: '旧台帳の回線', carrier: 'NTTドコモ' },
      { id: 'damaged-line', lineName: '項目が壊れた回線', carrier: 42 },
    ],
  });

  await page.goto('/');
  await page.evaluate(({ key, value }) => localStorage.setItem(key, value), { key: storageKey, value: raw });
  await page.goto('/settings/storage');

  const format = page.getByText('保存形式', { exact: true }).locator('..');
  await expect(page.getByText('確認中…', { exact: true })).toHaveCount(0);
  expect.soft(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBe(raw);
  await expect(format).toContainText('不正データ', { timeout: 2000 });
});

test('loading a partially readable ledger keeps the original rows during migration', async ({ page }) => {
  const storageKey = 'line-ops-ledger.line-drafts';
  const line = { lineName: '移行前の回線', carrier: '日本通信' };
  await page.goto('/');
  for (const value of [
    [line, null],
    { schemaVersion: 7, items: [{ ...line, benefits: [{ amount: 900 }, null] }] },
  ]) {
    const raw = JSON.stringify(value);
    await page.evaluate(({ key, raw }) => localStorage.setItem(key, raw), { key: storageKey, raw });
    await page.goto('/lines');
    await expect(page.locator('li', { hasText: line.lineName })).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBe(raw);
    await page.goto('/settings/storage');
    await expect(page.getByText('不正データ', { exact: true })).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBe(raw);
  }
});
