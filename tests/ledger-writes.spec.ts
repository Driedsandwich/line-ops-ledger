import { expect, test, type Page } from '@playwright/test';

const lines = 'line-ops-ledger.line-drafts';
const history = 'line-ops-ledger.line-history';

async function names(page: Page) {
  return page.evaluate(key => JSON.parse(localStorage.getItem(key)!).items.map((row: { lineName: string }) => row.lineName), lines);
}

async function add(page: Page, name: string) {
  await page.getByLabel('回線名 *').fill(name);
  await page.getByRole('button', { name: '保存する', exact: true }).click();
}

test('an old tab cannot discard a newer line with a save or Undo', async ({ page, context }) => {
  const other = await context.newPage();
  await page.goto('/lines');
  await other.goto('/lines');
  await other.getByLabel('回線名 *').fill('未保存');
  await add(page, '一件目');
  await other.getByRole('button', { name: '保存する', exact: true }).click();
  expect.soft(await names(page)).toEqual(['一件目']);
  await expect.soft(other.getByLabel('回線名 *')).toHaveValue('未保存');
  await expect.soft(other.getByText(/別のタブ/)).toBeVisible();
  await other.reload();
  await add(other, '二件目');
  await page.getByRole('button', { name: '操作を戻す' }).click();
  expect(await names(page)).toEqual(['二件目', '一件目']);
});

test('a failed save does not add a phantom line to the next successful save', async ({ page }) => {
  await page.goto('/lines');
  await page.evaluate(key => {
    const set = Storage.prototype.setItem;
    let once = true;
    Storage.prototype.setItem = function (k, value) {
      if (k === key && once) {
        once = false;
        throw new DOMException('quota', 'QuotaExceededError');
      }
      set.call(this, k, value);
    };
  }, lines);
  await add(page, '失敗');
  expect.soft(await names(page)).toEqual([]);
  await expect.soft(page.locator('li[id^=draft-]')).toHaveCount(0);
  await add(page, '成功');
  expect(await names(page)).toEqual(['成功']);
});

test('consecutive activity saves have their own IDs and preserve both review updates', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(key => {
    const items = ['09000000001', '09000000002'].map((phoneNumber, i) => ({
      id: String(i), lineName: '回線' + i, carrier: 'au', phoneNumber,
    }));
    localStorage.setItem(key, JSON.stringify({ schemaVersion: 8, items }));
  }, lines);
  await page.goto('/lines/history');
  for (const phone of ['09000000001', '09000000002']) {
    await page.getByLabel('電話番号 *').fill(phone);
    await page.getByLabel('キャリア *').fill('au');
    await page.getByLabel('契約開始日 *').fill('2024-01-01');
    await page.locator('#history-form label:has-text("活動日") input').fill('2024-02-28');
    await page.getByRole('button', { name: '履歴を保存する' }).click();
    await page.getByRole('button', { name: '更新する', exact: true }).click();
  }
  const data = await page.evaluate(([d, h]) => ({
    dates: JSON.parse(localStorage.getItem(d)!).items.map((row: { nextReviewDate: string }) => row.nextReviewDate),
    ids: JSON.parse(localStorage.getItem(h)!).items.map((row: { activityLogs: { id: string }[] }) => row.activityLogs[0].id),
  }), [lines, history]);
  expect.soft(data.dates).toEqual(['2024-03-29', '2024-03-29']);
  expect(new Set(data.ids).size).toBe(2);
});

test('dashboard counts every current line, including those below the five displayed alerts', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2024-02-29T12:00:00Z'));
  await page.goto('/');
  const items = Array.from({ length: 8 }, (_, i) => ({
    id: String(i), lineName: '回線' + i, carrier: 'au', status: i < 6 ? (i % 2 ? '利用中' : '解約予定') : '解約済み',
    contractEndDate: '2024-03-01',
  }));
  await page.evaluate(({ key, items }) => {
    localStorage.setItem(key, JSON.stringify({ schemaVersion: 8, items }));
  }, { key: lines, items });
  await page.reload();
  const count = items.filter(row => row.status !== '解約済み').length;
  await expect(page.getByText(/^実績不足 \d+件$/)).toHaveText(`実績不足 ${count}件`);
  await expect(page.getByText(/^契約終了警告 \d+件$/)).toHaveText(`契約終了警告 ${count}件`);
});

test('a formatted phone number suggests the exact line before any shared last four digits', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(key => {
    localStorage.setItem(key, JSON.stringify([
      { id: 'old', lineName: '下四桁のみ', carrier: 'au', last4: '0001' },
      { id: 'exact', lineName: '完全一致', carrier: 'au', phoneNumber: '09000000001' },
    ]));
  }, lines);
  await page.goto('/lines/history');
  await page.getByLabel('電話番号 *').fill('090-0000-0001');
  await page.getByLabel('キャリア *').fill('au');
  await page.getByLabel('契約開始日 *').fill('2024-01-01');
  await page.locator('#history-form label:has-text("活動日") input').fill('2024-02-28');
  await page.getByRole('button', { name: '履歴を保存する' }).click();
  await expect(page.locator('#history-form .notice').filter({ hasText: '次回確認日を' })).toContainText('完全一致');
});
