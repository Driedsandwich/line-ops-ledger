import { expect, test } from '@playwright/test';

test.use({ timezoneId: 'Asia/Tokyo' });

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2026-03-01T14:59:00Z') });
  await page.goto('/');
  await page.evaluate(() => {
    const base = { carrier: '日本通信', status: '利用中', contractStartDate: '2025-12-01' };
    const drafts = [
      { ...base, id: 'newer', lineName: '翌日に活動がある回線', phoneNumber: '08000000001' },
      { ...base, id: 'older', lineName: '前回に活動がある回線', phoneNumber: '08000000002' },
    ];
    const history = [
      { ...base, id: 'newer-history', phoneNumber: drafts[0].phoneNumber, activityLogs: [
        { id: 'future', activityDate: '2026-03-02', activityType: '通信実施', activityMemo: '翌日の通信' },
        { id: 'past', activityDate: '2026-02-27', activityType: '通話実施', activityMemo: '前回の通話' },
        { id: 'sms', activityDate: '2026-02-27', activityType: 'SMS送信' },
      ] },
      { ...base, id: 'older-history', phoneNumber: drafts[1].phoneNumber, activityLogs: [
        { id: 'older', activityDate: '2026-02-28', activityType: '通信実施' },
      ] },
    ];
    localStorage.setItem('line-ops-ledger.line-drafts', JSON.stringify({ schemaVersion: 8, items: drafts }));
    localStorage.setItem('line-ops-ledger.line-history', JSON.stringify({ schemaVersion: 3, items: history }));
  });
});

test('history suggestions and the timeline agree after local midnight', async ({ page }) => {
  await page.goto('/lines/history');
  await page.getByLabel('電話番号 *').fill('08000000001');
  await expect(page.getByRole('heading', { name: '直近履歴候補: 日本通信' })).toBeVisible();

  await page.clock.fastForward('02:00');
  await page.getByPlaceholder('例: au から LINEMO へ MNP など').fill('深夜の入力');

  await expect.soft(page.locator('#history-form').getByText(/最終活動 2026\/03\/02/)).toBeVisible();
  await expect(page.locator('#history-timeline').getByText('最終活動: 2026/03/02')).toBeVisible();
});

test('usage badges and sorting update when an open lines page crosses local midnight', async ({ page }) => {
  await page.goto('/lines?sort=latestActivityAsc&usagePriority=communication');
  const rows = page.locator('li[id^=draft-]');
  await expect(rows).toHaveCount(2);

  await page.clock.fastForward('02:00');

  await expect.soft(rows.first()).toHaveAttribute('id', 'draft-older');
  await expect(page.locator('#draft-newer').getByText('通', { exact: true })).toHaveClass(/badge--ok/);
});

test('dashboard usage alerts update when the open page crosses local midnight', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText(/^実績不足 [12]件$/)).toBeVisible();

  await page.clock.fastForward('02:00');

  await expect(page.getByText('実績不足 1件', { exact: true })).toBeVisible();
});
