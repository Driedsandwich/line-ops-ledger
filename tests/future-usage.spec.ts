import { expect, test } from '@playwright/test';

test.use({ timezoneId: 'America/New_York' });

test('usage badges and alerts count today and the 180-day boundary, but exclude future activity', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2024-11-03T04:30:00Z'));
  await page.addInitScript(() => {
    const base = { carrier: 'NTTドコモ', status: '利用中', contractStartDate: '2024-01-01' };
    const today = '2024-11-03';
    const drafts = [
      { ...base, id: 'future-line', lineName: '未来の活動だけ', phoneNumber: '09012345678' },
      { ...base, id: 'boundary-line', lineName: '境界の活動', phoneNumber: '09012345679' },
    ];
    const history = [
      {
        ...base, id: 'future-history', phoneNumber: drafts[0].phoneNumber,
        activityLogs: ['通信実施', '通話実施', 'SMS送信'].map((activityType, index) => ({
          id: `future-${index}`, activityType, activityDate: '2024-11-04',
        })),
      },
      {
        ...base, id: 'boundary-history', phoneNumber: drafts[1].phoneNumber,
        activityLogs: [
          { id: 'first-day', activityType: '通信実施', activityDate: '2024-05-07' },
          { id: 'today', activityType: '通話実施', activityDate: today },
          { id: 'too-old', activityType: 'SMS送信', activityDate: '2024-05-06' },
        ],
      },
    ];
    localStorage.setItem('line-ops-ledger.line-drafts', JSON.stringify({ schemaVersion: 8, items: drafts }));
    localStorage.setItem('line-ops-ledger.line-history', JSON.stringify({ schemaVersion: 3, items: history }));
  });

  await page.goto('/lines');
  const futureLine = page.locator('#draft-future-line');
  await expect.soft(futureLine.getByText('利用実績なし')).toBeVisible({ timeout: 2000 });
  await expect.soft(futureLine.getByText(/最終活動:/)).toHaveCount(0, { timeout: 2000 });
  const boundaryLine = page.locator('#draft-boundary-line');
  await expect(boundaryLine.getByText('通', { exact: true })).toHaveClass(/badge--ok/);
  await expect(boundaryLine.getByText('話', { exact: true })).toHaveClass(/badge--ok/);
  await expect(boundaryLine.getByText('S', { exact: true })).not.toHaveClass(/badge--ok/);

  await page.goto('/');
  await expect(page.getByText('実績不足 2件')).toBeVisible({ timeout: 2000 });
});

test('previous activity and timeline summary skip future dates but keep the log', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-03-01T04:55:00Z'));
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.setItem('line-ops-ledger.line-history', JSON.stringify([{
      id: 'history',
      phoneNumber: '08000000001',
      carrier: '日本通信',
      status: '利用中',
      contractStartDate: '2025-12-01',
      activityLogs: [
        { id: 'past', activityDate: '2026-02-27', activityMemo: '前回の確認' },
        { id: 'future', activityDate: '2026-03-01', activityMemo: '翌日の予定' },
      ],
    }]));
  });
  await page.goto('/lines/history');
  const timeline = page.locator('#history-timeline');
  await expect(timeline.getByText('翌日の予定')).toBeVisible();
  await expect(timeline.getByText('最終活動: 2026/02/27')).toBeVisible();
  await page.getByLabel('電話番号 *').fill('08000000001');
  await page.getByRole('button', { name: '前回活動日' }).click();
  await expect(page.locator('#history-form label:has-text("活動日") input')).toHaveValue('2026-02-27');
});
