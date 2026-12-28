import { expect, test } from '@playwright/test';

test('history draft autosave failure warns without discarding the form', async ({ page }) => {
  await page.addInitScript(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'line-ops-ledger.history-form-draft' && value.includes('保存できない長いメモ')) {
        throw new DOMException('Mock storage quota exceeded', 'QuotaExceededError');
      }
      setItem.call(this, key, value);
    };
  });

  await page.goto('/lines/history');
  const memo = page.getByPlaceholder('例: au から LINEMO へ MNP など');
  const text = '保存できない長いメモ📱'.repeat(100);
  await memo.fill(text);
  const warning = page.getByRole('alert').filter({ hasText: '履歴入力の下書きを保存できませんでした。' });

  await expect.soft(memo).toHaveValue(text, { timeout: 2000 });
  await expect(warning).toBeVisible({ timeout: 2000 });

  await memo.fill('短いメモに変更 📱');
  await expect(warning).toBeHidden();
  await page.reload();
  await expect(memo).toHaveValue('短いメモに変更 📱');
});

test('switching to the requested line clears the discarded draft warning', async ({ page }) => {
  await page.goto('/lines/history');
  const memo = page.getByPlaceholder('例: au から LINEMO へ MNP など');
  await memo.fill('切り替え前の下書き');
  await page.evaluate(() => {
    localStorage.setItem('line-ops-ledger.line-drafts', JSON.stringify([
      { id: 'next', lineName: '切り替え先', carrier: '日本通信', phoneNumber: '08000000001' },
    ]));
  });
  await page.goto('/lines/history?quickActivityLineId=next');
  await expect(memo).toHaveValue('切り替え前の下書き');
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'line-ops-ledger.history-form-draft') {
        throw new DOMException('Mock storage quota exceeded', 'QuotaExceededError');
      }
      setItem.call(this, key, value);
    };
  });
  await memo.fill('未保存の編集');
  const warning = page.getByRole('alert').filter({ hasText: '履歴入力の下書き' });
  await expect(warning).toBeVisible();
  await page.getByRole('button', { name: 'この回線の記録に切り替える' }).click();
  await expect(memo).toHaveValue('');
  await expect(warning).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('line-ops-ledger.history-form-draft'))).toBeNull();
});
