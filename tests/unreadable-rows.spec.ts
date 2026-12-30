import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

const draftsKey = 'line-ops-ledger.line-drafts';
const historyKey = 'line-ops-ledger.line-history';

test('one row without a carrier does not hide the ledger, and adding a line keeps the original data', async ({ page }) => {
  const raw = JSON.stringify({
    schemaVersion: 7,
    items: [
      { id: 'a', lineName: '一つ目の回線', carrier: '日本通信' },
      { id: 'b', lineName: '会社名の無い回線' },
      { id: 'c', lineName: '三つ目の回線', carrier: 'NTTドコモ' },
    ],
  });
  await page.goto('/');
  await page.evaluate(({ key, value }) => localStorage.setItem(key, value), { key: draftsKey, value: raw });
  await page.goto('/lines');
  await expect(page.getByRole('listitem').filter({ hasText: '一つ目の回線' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: '三つ目の回線' })).toBeVisible();
  await expect(page.getByText('読める行だけを表示しています')).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), draftsKey)).toBe(raw);

  page.on('dialog', (dialog) => void dialog.accept());
  await page.getByRole('listitem').filter({ hasText: '三つ目の回線' }).getByRole('button', { name: '削除' }).click();
  const stored = await page.evaluate((key) => Object.entries(localStorage).filter(([name]) => name.startsWith(key)), draftsKey);
  expect(stored).toHaveLength(2);
  expect(stored.find(([name]) => name !== draftsKey)?.[1]).toBe(raw);
  expect(JSON.parse(stored.find(([name]) => name === draftsKey)![1]).items.map((item: { id: string }) => item.id)).toEqual(['a']);

  await page.goto('/settings/storage');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: '元のデータを保存' }).click();
  const saved = JSON.parse(await readFile((await (await download).path())!, 'utf8'));
  expect(Object.values(saved)).toEqual([raw]);
});

test('one unreadable history row does not hide the others, and saving keeps the original data', async ({ page }) => {
  const entry = { phoneNumber: '08000000001', carrier: '日本通信', status: '利用中', contractStartDate: '2026-01-10', contractEndDate: '', activityLogs: [], memo: '残るメモ' };
  const raw = JSON.stringify({ schemaVersion: 1, items: [{ id: 'a', ...entry }, { id: 'b', ...entry, contractStartDate: 42 }] });
  await page.goto('/');
  await page.evaluate(({ key, value }) => localStorage.setItem(key, value), { key: historyKey, value: raw });
  const module = '/src/lib/lineHistory.ts';
  const result = await page.evaluate(async (path) => {
    const { lineHistoryStore } = await import(path);
    const rows = lineHistoryStore.load();
    const unreadable = lineHistoryStore.hasUnreadableRows();
    lineHistoryStore.save(rows);
    return { ids: rows.map((row: { id: string }) => row.id), unreadable, after: lineHistoryStore.hasUnreadableRows() };
  }, module);
  expect(result).toEqual({ ids: ['a'], unreadable: true, after: false });
  const copies = await page.evaluate((key) => Object.entries(localStorage).filter(([name]) => name.startsWith(`${key}.`)), historyKey);
  expect(copies.map(([, value]) => value)).toEqual([raw]);
});

test('a readable ledger saves without a spare copy or a notice', async ({ page }) => {
  const raw = JSON.stringify([{ id: 'a', lineName: '普通の回線', carrier: '日本通信' }, { id: 'b', lineName: '消す回線', carrier: '日本通信' }]);
  await page.goto('/');
  await page.evaluate(({ key, value }) => localStorage.setItem(key, value), { key: draftsKey, value: raw });
  await page.goto('/lines');
  page.on('dialog', (dialog) => void dialog.accept());
  await page.getByRole('listitem').filter({ hasText: '消す回線' }).getByRole('button', { name: '削除' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: '消す回線' })).toHaveCount(0);
  await expect(page.getByText('読める行だけを表示しています')).toHaveCount(0);
  expect(await page.evaluate((key) => Object.keys(localStorage).filter((name) => name.startsWith(`${key}.`)), draftsKey)).toEqual([]);
});

test('a contract that starts at the end of a month clears on the last day of a shorter month', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async (path) => {
    const { calculateFiberDebtClearDate, calculateFiberRemainingDebt, calculateElapsedMonths } = await import(path);
    const clear = (start: string, months: number) => {
      const date = calculateFiberDebtClearDate(start, months) as Date;
      return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
    };
    return {
      dates: [clear('2026-01-31', 1), clear('2026-08-31', 6), clear('2027-12-31', 2), clear('2026-01-15', 24), clear('2026-01-31', 2)],
      onClearDate: calculateFiberRemainingDebt('2026-01-31', 1000, 1000, 1, new Date(2026, 1, 28)),
      dayBefore: calculateFiberRemainingDebt('2026-01-31', 1000, 1000, 1, new Date(2026, 1, 27)),
      ordinary: calculateElapsedMonths('2026-01-15', new Date(2026, 1, 14)),
    };
  }, '/src/lib/lineAnalytics.ts');
  expect(result).toEqual({
    dates: ['2026-2-28', '2027-2-28', '2028-2-29', '2028-1-15', '2026-3-31'],
    onClearDate: 0,
    dayBefore: 1000,
    ordinary: 0,
  });
});
