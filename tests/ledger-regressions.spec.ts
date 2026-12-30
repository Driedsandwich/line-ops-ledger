import { expect, test, type Page } from '@playwright/test';

const draftKey = 'line-ops-ledger.line-drafts';
const historyKey = 'line-ops-ledger.line-history';
const existingLine = { id: 'home-line', lineName: '自宅用', carrier: 'au', phoneNumber: '07000001234' };
const existingHistory = {
  id: 'home-history',
  phoneNumber: existingLine.phoneNumber,
  carrier: 'au',
  status: '利用中',
  contractStartDate: '2024-01-01',
  memo: '保存済みの契約',
};

async function stored(page: Page, key: string) {
  return page.evaluate(storageKey => localStorage.getItem(storageKey), key);
}

async function seed(page: Page, drafts: unknown[], history: unknown[] = []) {
  await page.goto('/');
  await page.evaluate(([d, h, draftRows, historyRows]) => {
    localStorage.setItem(d, JSON.stringify({ schemaVersion: 8, items: draftRows }));
    localStorage.setItem(h, JSON.stringify({ schemaVersion: 3, items: historyRows }));
  }, [draftKey, historyKey, drafts, history] as const);
}

function lineRow(page: Page, name: string) {
  return page.locator('li[id^=draft-]').filter({ hasText: name });
}

async function record(page: Page, phone: string, date: string, memo: string) {
  await page.getByLabel('電話番号 *').fill(phone);
  await page.getByLabel('キャリア *').fill('au');
  await page.getByLabel('契約開始日 *').fill('2024-01-01');
  await page.locator('#history-form').locator('label:has-text("活動日") input').fill(date);
  await page.locator('#history-form').locator('label:has-text("活動メモ") textarea').fill(memo);
  await page.getByRole('button', { name: '履歴を保存する' }).click();
  await expect(page.getByText('契約履歴を保存しました。')).toBeVisible();
}

async function upload(page: Page, data: unknown) {
  await page.locator('input[type=file]').setInputFiles({
    name: 'ledger-backup.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  });
}

async function rejectNextWrite(page: Page, key: string) {
  await page.evaluate(key => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) {
        Storage.prototype.setItem = setItem;
        throw new DOMException('test quota failure', 'QuotaExceededError');
      }
      return setItem.call(this, name, value);
    };
  }, key);
}

test('stale line deletion cannot overwrite a newer edit', async ({ page, context }) => {
  const spare = { ...existingLine, id: 'spare-line', lineName: '予備回線', phoneNumber: '07000004321' };
  await seed(page, [existingLine, spare]);
  const stale = await context.newPage();
  await stale.goto('/lines');
  await expect(lineRow(stale, spare.lineName)).toBeVisible();
  await page.goto('/lines');
  await lineRow(page, existingLine.lineName).getByRole('button', { name: '編集する' }).click();
  await page.getByLabel('回線名 *').fill('自宅用を更新');
  await page.getByRole('button', { name: '更新する', exact: true }).click();
  await expect(lineRow(page, '自宅用を更新')).toBeVisible();
  const revised = await stored(page, draftKey);

  // Confirm the other tab can see the completed write while its screen still shows the old rows.
  await expect.poll(() => stored(stale, draftKey)).toBe(revised);
  await lineRow(stale, spare.lineName).getByRole('button', { name: '削除する' }).click();
  expect(await stored(stale, draftKey)).toBe(revised);
  await expect(stale.getByText(/別のタブ/)).toBeVisible({ timeout: 2000 });

  await stale.reload();
  await lineRow(stale, spare.lineName).getByRole('button', { name: '削除する' }).click();
  await expect(lineRow(stale, spare.lineName)).toHaveCount(0);
  await expect(lineRow(stale, '自宅用を更新')).toBeVisible();
});

test('failed line edit keeps the saved row, the typed fields, and a usable retry', async ({ page }) => {
  await seed(page, [existingLine]);
  await page.goto('/lines');
  const original = await stored(page, draftKey);
  await lineRow(page, existingLine.lineName).getByRole('button', { name: '編集する' }).click();
  await page.getByLabel('回線名 *').fill('自宅用・再試行');
  await rejectNextWrite(page, draftKey);

  const submit = page.getByRole('button', { name: '更新する', exact: true });
  await submit.click();
  expect.soft(await stored(page, draftKey)).toBe(original);
  await expect.soft(page.getByText(existingLine.lineName, { exact: true })).toBeVisible({ timeout: 2000 });
  await expect.soft(lineRow(page, '自宅用・再試行')).toHaveCount(0, { timeout: 2000 });
  await expect.soft(page.getByLabel('回線名 *')).toHaveValue('自宅用・再試行');
  await expect.soft(page.getByText(/保存できませんでした/)).toBeVisible({ timeout: 2000 });

  await submit.click();
  await expect(lineRow(page, '自宅用・再試行')).toBeVisible();
  await page.getByRole('button', { name: '操作を戻す' }).click();
  await expect(lineRow(page, '自宅用・再試行')).toHaveCount(0);
  await expect(lineRow(page, existingLine.lineName)).toBeVisible();
});

test('integrated restore rejects a history end date it cannot read and still accepts a legacy record', async ({ page }) => {
  await seed(page, [existingLine], [existingHistory]);
  await page.goto('/settings/backup');
  const originals = [await stored(page, draftKey), await stored(page, historyKey)];
  const legacy = { ...existingHistory, activityLogs: [], activityDate: '2024-01-04', activityMemo: '旧形式の記録' };
  const replacement = { ...existingLine, lineName: '復元先の名称' };

  await upload(page, { lineDrafts: [replacement], lineHistory: [{ ...legacy, contractEndDate: '2024-11-31' }] });
  await expect.soft(page.getByText('JSON バックアップの形式が不正です。')).toBeVisible({ timeout: 2000 });
  expect.soft([await stored(page, draftKey), await stored(page, historyKey)]).toEqual(originals);

  await upload(page, { lineDrafts: [replacement], lineHistory: [legacy] });
  await expect(page.getByText(/統合バックアップを復元しました/)).toBeVisible();
  await page.goto('/lines/history');
  await expect(page.locator('#history-timeline')).toContainText('旧形式の記録');
});

test('opening history does not rewrite a readable old row beside damaged data', async ({ page }) => {
  await seed(page, [], []);
  const { id: _id, ...withoutId } = existingHistory;
  const raw = JSON.stringify([withoutId, { ...existingHistory, phoneNumber: '123' }]);
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [historyKey, raw]);
  await page.goto('/lines/history');
  await expect(page.locator('#history-timeline')).toContainText(existingHistory.memo);
  expect(await stored(page, historyKey)).toBe(raw);
});

test('dashboard counts six qualifying lines and drills down to seven current lines', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2024-07-10T12:00:00Z'));
  const affected = Array.from({ length: 6 }, (_, index) => ({
    ...existingLine,
    id: 'ended-soon-' + index,
    lineName: '対象回線 ' + index,
    phoneNumber: '0700000100' + index,
    contractEndDate: '2024-07-25',
    status: index % 2 ? '利用中' : '解約予定',
  }));
  const good = { ...existingLine, id: 'good', lineName: '実績あり' };
  const cancelled = { ...affected[0], id: 'cancelled', lineName: '解約済みの例', status: '解約済み' };
  const activityLogs = ['通信実施', '通話実施', 'SMS送信'].map((activityType, index) => ({
    id: 'done-' + index, activityDate: '2024-07-09', activityType,
  }));
  await seed(page, [...affected, good, cancelled], [{ ...existingHistory, activityLogs }]);
  await page.reload();

  await expect.soft(page.getByText(/^実績不足 \d+件$/)).toHaveText('実績不足 6件', { timeout: 2000 });
  await expect.soft(page.getByText(/^契約終了警告 \d+件$/)).toHaveText('契約終了警告 6件', { timeout: 2000 });
  const deadline = page.locator('.dashboard-ring-card').filter({ has: page.getByText('期限警告', { exact: true }) });
  await expect.soft(deadline.locator('.dashboard-ring-card__metric')).toHaveText('6/7件', { timeout: 2000 });
  await page.getByRole('link', { name: '利用実績を確認', exact: true }).click();
  await expect(page).toHaveURL(/contractActiveOnly=true/);
  await expect(page.locator('li[id^=draft-]')).toHaveCount(7);
  await expect(lineRow(page, cancelled.lineName)).toHaveCount(0);
});

test('history review picks the saved full number and still supports a last-four-only line', async ({ page }) => {
  const suffixOnly = { id: 'short', lineName: '下4桁の回線', carrier: 'au', last4: '1234' };
  const fallback = { ...suffixOnly, id: 'fallback', lineName: '下4桁だけの予備', last4: '9876' };
  await seed(page, [suffixOnly, existingLine, fallback]);
  await page.goto('/lines/history');

  // Spaces are accepted by the number field, but the saved record uses digits only.
  await record(page, '070 0000 1234', '2024-01-08', '空白付きの入力');
  const prompt = page.locator('#history-form .notice').filter({ hasText: '次回確認日を' });
  await expect.soft(prompt).toContainText(existingLine.lineName, { timeout: 2000 });

  await record(page, '07000009876', '2024-01-09', '下4桁照合');
  await expect(prompt).toContainText(fallback.lineName);
});

test('new histories made after resetting the form keep distinct activity IDs on disk', async ({ page }) => {
  await page.goto('/lines/history');
  await record(page, '08000007891', '2024-01-10', '作業の記録');
  await page.getByRole('button', { name: '入力をリセット', exact: true }).click();
  await record(page, '08000007892', '2024-01-11', '次の作業');
  const raw = await stored(page, historyKey);
  const entries = JSON.parse(raw!).items as { activityLogs: { id: string; activityMemo: string }[] }[];
  expect(entries.map(entry => entry.activityLogs[0].activityMemo)).toEqual(['次の作業', '作業の記録']);
  expect(new Set(entries.map(entry => entry.activityLogs[0].id)).size).toBe(2);
  await page.reload();
  expect(await stored(page, historyKey)).toBe(raw);
});

test('two review suggestions applied on the same history screen keep both dates', async ({ page }) => {
  const spare = { ...existingLine, id: 'spare-line', lineName: '予備回線', phoneNumber: '07000004321' };
  await seed(page, [existingLine, spare]);
  await page.goto('/lines/history');
  await record(page, existingLine.phoneNumber, '2024-01-08', '最初の確認');
  const apply = page.getByRole('button', { name: '更新する', exact: true });
  await apply.click();
  const first = JSON.parse((await stored(page, draftKey))!).items;
  expect(first.map((item: { nextReviewDate: string }) => item.nextReviewDate)).toEqual(['2024-02-07', '']);
  await record(page, spare.phoneNumber, '2024-01-10', '次の確認');
  await apply.click();
  const both = JSON.parse((await stored(page, draftKey))!).items;
  expect(both.map((item: { nextReviewDate: string }) => item.nextReviewDate)).toEqual(['2024-02-07', '2024-02-09']);
});

test('primary ledger restore preserves the saved copy when a free option date is unreadable', async ({ page }) => {
  await seed(page, [existingLine], [existingHistory]);
  await page.goto('/settings/backup');
  const originals = [await stored(page, draftKey), await stored(page, historyKey)];
  await upload(page, [{ ...existingLine, freeOptionDeadline: '2024-06-31' }]);
  await expect.soft(page.getByText('JSON バックアップの形式が不正です。')).toBeVisible({ timeout: 2000 });
  expect([await stored(page, draftKey), await stored(page, historyKey)]).toEqual(originals);
});

test('a first-run sample button in an old tab cannot replace somebody’s saved history', async ({ page, context }) => {
  await page.goto('/');
  const sample = page.getByRole('button', { name: '確認用サンプルデータを読み込む' });
  await expect(sample).toBeVisible();
  const other = await context.newPage();
  await other.goto('/lines/history');
  await record(other, '08000007893', '2024-01-15', '自分で記録した活動');
  const original = await stored(other, historyKey);
  await expect.poll(() => stored(page, historyKey)).toBe(original);

  await sample.click();
  expect.soft(await stored(page, historyKey)).toBe(original);
  expect.soft(await stored(page, draftKey)).toBeNull();
  await expect(page.getByText(/保存済みの回線または履歴があるため/)).toBeVisible({ timeout: 2000 });
});

test('sample loading rolls the first write back if the history cannot be stored', async ({ page }) => {
  await seed(page, [], []);
  await page.reload();
  const originals = [await stored(page, draftKey), await stored(page, historyKey)];
  await rejectNextWrite(page, historyKey);
  const sample = page.getByRole('button', { name: '確認用サンプルデータを読み込む' });

  await sample.click();
  await expect(page.getByText('確認用サンプルデータの読み込みに失敗しました。')).toBeVisible();
  expect([await stored(page, draftKey), await stored(page, historyKey)]).toEqual(originals);
  await sample.click();
  await expect(page.getByText(/確認用サンプルデータを読み込みました/)).toBeVisible();
  expect(JSON.parse((await stored(page, draftKey))!).items.length).toBeGreaterThan(0);
  expect(JSON.parse((await stored(page, historyKey))!).items.length).toBeGreaterThan(0);
});
