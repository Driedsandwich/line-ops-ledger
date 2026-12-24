import fs from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';

const routes = ['/', '/lines', '/lines/history', '/settings/storage', '/settings/backup', '/settings/notifications', '/settings/activity-types'];
const navLinks = ['/', '/lines', '/lines/history', '/settings/storage', '/settings/backup', '/settings/notifications', '/settings/activity-types'];
const draftStorageKey = 'line-ops-ledger.line-drafts';
const historyStorageKey = 'line-ops-ledger.line-history';
const notificationSettingsStorageKey = 'line-ops-ledger.notification-settings';
const themeStorageKey = 'line-ops-ledger.ui-theme';
const sidebarStorageKey = 'line-ops-ledger.sidebar-collapsed';
const seededDraftSeed = [
  {
    id: 'draft-test-1',
    lineName: '導線テスト回線',
    carrier: 'docomo',
    phoneNumber: '090-1111-2222',
    status: '利用中',
  },
];
const intentHistoryMatrix = [
  { intent: 'plannedAction', label: '今後のアクション' },
  { intent: 'contractEnd', label: '契約終了' },
  { intent: 'mnpDeadline', label: 'MNP期限' },
  { intent: 'freeOptionDeadline', label: '無料オプション期限' },
  { intent: 'benefitDeadline', label: '特典期限' },
  { intent: 'fiberDebt', label: '光回線残債' },
  { intent: 'notificationTarget', label: '次回確認日' },
  { intent: 'usageShortage', label: '利用実績不足' },
  { intent: 'inactiveLine', label: '長期未活動' },
];

async function seedDraftLocalStorage(page: Page) {
  await page.evaluate(
    ({ key, value }) => {
      window.localStorage.setItem(key, JSON.stringify(value));
    },
    { key: draftStorageKey, value: seededDraftSeed },
  );
}

async function clearDraftLocalStorage(page: Page) {
  await page.evaluate((key) => {
    window.localStorage.removeItem(key);
  }, draftStorageKey);
}

async function seedDraftLocalStorageWithPhoneFormats(page: Page, phoneNumber: string) {
  await page.evaluate(
    ({ key, value }) => {
      window.localStorage.setItem(key, JSON.stringify(value));
    },
    {
      key: draftStorageKey,
      value: [
        {
          id: 'draft-test-1',
          lineName: '導線テスト回線',
          carrier: 'docomo',
          phoneNumber,
          status: '利用中',
        },
      ],
    },
  );
}

for (const route of routes) {
  test(`side panel reachable on ${route} (360x812)`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 812 });
    await page.goto(route, { waitUntil: 'domcontentloaded' });

    await expect(page.locator('#side-nav-メイン')).toBeVisible();
    await expect(page.locator('#side-nav-履歴')).toBeVisible();
    await expect(page.locator('#side-nav-設定')).toBeVisible();

    for (const href of navLinks) {
      const anchor = page.locator(`nav a[href="${href}"]`).first();
      await expect(anchor, `missing link ${href}`).toBeAttached();
      await anchor.scrollIntoViewIfNeeded();
      await expect(anchor).toBeVisible();

      if (route === href) {
        await expect(anchor).toHaveClass(/nav__item--active/);
      }

      if (route !== href) {
        await anchor.click();
        const path = new URL(page.url()).pathname;
        expect(path).toBe(href);

        const clicked = page.locator(`nav a[href="${href}"]`).first();
        await expect(clicked).toHaveClass(/nav__item--active/);
      }

      await expect(page.locator('main')).toBeVisible();

      if (route !== href) {
        await page.goto(route, { waitUntil: 'domcontentloaded' });
      }
    }
  });
}

test('display theme, collapsible sidebar, and lines filter toggles remain usable', async ({ page }) => {
  await page.addInitScript(
    ({ themeKey, sidebarKey }) => {
      if (window.sessionStorage.getItem('display-controls-test-initialized') === 'true') {
        return;
      }

      window.localStorage.setItem(themeKey, 'light');
      window.localStorage.removeItem(sidebarKey);
      window.sessionStorage.setItem('display-controls-test-initialized', 'true');
    },
    { themeKey: themeStorageKey, sidebarKey: sidebarStorageKey },
  );
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/lines', { waitUntil: 'domcontentloaded' });

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'ダーク表示' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect.poll(() => page.evaluate((key) => window.localStorage.getItem(key), themeStorageKey)).toBe('dark');

  await page.getByRole('button', { name: 'ライト表示' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  const navItemHeights = await page.locator('.nav__item').evaluateAll((items) => items.map((item) => item.getBoundingClientRect().height));
  expect(Math.max(...navItemHeights)).toBeLessThanOrEqual(48);

  await page.getByRole('button', { name: 'ナビを閉じる' }).click();
  await expect(page.getByRole('button', { name: 'ナビを開く' })).toBeVisible();
  await expect(page.locator('.sidebar')).toBeHidden();
  await expect.poll(() => page.evaluate((key) => window.localStorage.getItem(key), sidebarStorageKey)).toBe('true');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: 'ナビを開く' })).toBeVisible();
  await expect(page.locator('.sidebar')).toBeHidden();

  await page.getByRole('button', { name: 'ナビを開く' }).click();
  await expect(page.getByRole('navigation', { name: 'サイドナビゲーション' })).toBeVisible();

  const filterToggleGeometry = await page.locator('.filter-toggle-row').evaluate((container) => {
    const labels = Array.from(container.querySelectorAll('.checkbox-row--switch'));
    return labels.map((label) => {
      const input = label.querySelector('input[type="checkbox"]');
      const labelRect = label.getBoundingClientRect();
      const inputRect = input?.getBoundingClientRect();

      return {
        labelHeight: labelRect.height,
        labelTop: labelRect.top,
        inputCenterOffset: inputRect ? Math.abs((inputRect.top + inputRect.height / 2) - (labelRect.top + labelRect.height / 2)) : null,
      };
    });
  });
  expect(filterToggleGeometry).toHaveLength(2);
  for (const geometry of filterToggleGeometry) {
    expect(geometry.labelHeight).toBeLessThanOrEqual(46);
    expect(geometry.inputCenterOffset).not.toBeNull();
    expect(geometry.inputCenterOffset ?? 99).toBeLessThanOrEqual(2);
  }
  expect(Math.abs(filterToggleGeometry[0].labelTop - filterToggleGeometry[1].labelTop)).toBeLessThanOrEqual(2);
});

test('history deep link with quickActivity seeds history context and phone input', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/');
  await seedDraftLocalStorage(page);

  await page.goto('/lines/history?quickActivity=090-1111-2222', { waitUntil: 'domcontentloaded' });

  await expect(page.locator('h3:has-text("開いている文脈")')).toBeVisible();
  await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('09011112222');
});

test.describe('Asia/Tokyo local date boundary', () => {
  test.use({ timezoneId: 'Asia/Tokyo' });

  test('history deep link with quickActivity uses local date for activity date near midnight', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-06-09T15:30:00.000Z'));
    await page.setViewportSize({ width: 360, height: 812 });
    await page.goto('/');
    await seedDraftLocalStorage(page);

    await page.goto('/lines/history?quickActivity=090-1111-2222', { waitUntil: 'domcontentloaded' });

    await expect(page.locator('h3:has-text("開いている文脈")')).toBeVisible();
    await expect(page.locator('article#history-form label:has-text("活動日") input')).toHaveValue('2026-06-10');
  });

  test('received benefit without received date is normalized to local date near midnight', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-06-09T15:30:00.000Z'));
    await page.setViewportSize({ width: 360, height: 812 });
    await page.goto('/');
    await page.evaluate((key) => {
      window.localStorage.setItem(key, JSON.stringify([
        {
          id: 'draft-benefit-local-date',
          lineName: '特典受領日境界テスト',
          carrier: 'docomo',
          lineType: '音声SIM',
          status: '利用中',
          benefits: [
            {
              id: 'benefit-local-date',
              benefitType: '現金',
              amount: 16000,
              receivedFlag: true,
            },
          ],
        },
      ]));
    }, draftStorageKey);

    await page.goto('/lines', { waitUntil: 'domcontentloaded' });
    await page.locator('li', { hasText: '特典受領日境界テスト' }).first().getByRole('button', { name: '詳細を開く' }).click();

    await expect(page.locator('#draft-draft-benefit-local-date-benefits')).toContainText('受取日: 2026/06/10');
  });

  test('dashboard inactive line threshold uses local today near midnight', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-06-09T15:30:00.000Z'));
    await page.setViewportSize({ width: 360, height: 812 });
    await page.goto('/');
    await page.evaluate(
      ({ draftKey, historyKey }) => {
        window.localStorage.setItem(draftKey, JSON.stringify([
          {
            id: 'draft-dashboard-inactive-local-date',
            lineName: 'Dashboard未活動境界テスト',
            carrier: 'docomo',
            lineType: '音声SIM',
            phoneNumber: '090-3333-4444',
            status: '利用中',
          },
        ]));
        window.localStorage.setItem(historyKey, JSON.stringify([
          {
            id: 'history-dashboard-inactive-local-date',
            phoneNumber: '090-3333-4444',
            carrier: 'docomo',
            status: '利用中',
            contractStartDate: '2025-01-01',
            activityLogs: [
              {
                id: 'activity-dashboard-inactive-local-date',
                activityDate: '2026-03-12',
                activityType: '通信実施',
                activityMemo: '90日前境界',
              },
            ],
          },
        ]));
      },
      { draftKey: draftStorageKey, historyKey: historyStorageKey },
    );

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    await expect(page.locator('.dashboard-ring-card', { hasText: '実績不足' })).toContainText('未活動あり');
    await expect(page.locator('.dashboard-ring-card', { hasText: '実績不足' })).toContainText('1/1件');
  });
});

test('history deep link with unformatted stored phone still normalizes against formatted quickActivity', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/');
  await seedDraftLocalStorageWithPhoneFormats(page, '09011112222');

  await page.goto('/lines/history?quickActivity=090-1111-2222', { waitUntil: 'domcontentloaded' });

  await expect(page.locator('h3:has-text("開いている文脈")')).toBeVisible();
  await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('09011112222');
});

test('lines with invalid notificationReason keeps notification target filter as all reasons', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/');
  await page.evaluate(
    ({ draftKey, settingsKey }) => {
      window.localStorage.setItem(draftKey, JSON.stringify([
        {
          id: 'draft-invalid-notification-reason',
          lineName: '通知理由不正query境界テスト',
          carrier: 'docomo',
          lineType: '音声SIM',
          status: '利用中',
          nextReviewDate: '2026-01-01',
        },
      ]));
      window.localStorage.setItem(settingsKey, JSON.stringify({
        enabled: true,
        reminderWindow: 'within-7-days',
        relaunchPolicy: 'on-app-launch',
        reviewIntervalDays: 30,
      }));
    },
    { draftKey: draftStorageKey, settingsKey: notificationSettingsStorageKey },
  );

  await page.goto('/lines?notificationTargetOnly=true&notificationReason=invalid', { waitUntil: 'domcontentloaded' });

  await expect(page.getByRole('button', { name: '通知対象のみ: ON' })).toBeVisible();
  await expect(page.getByRole('button', { name: '通知対象合計 1' })).toHaveClass(/button--primary/);
  await expect(page.getByRole('button', { name: '期限超過 1' })).not.toHaveClass(/button--primary/);
  await expect(page.locator('li', { hasText: '通知理由不正query境界テスト' })).toContainText('通知理由: 期限超過');
});

test('history deep link with quickActivity + historyIntent shows context label', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/');
  await seedDraftLocalStorage(page);

  await page.goto('/lines/history?quickActivity=090-1111-2222&historyIntent=safeExit', { waitUntil: 'domcontentloaded' });

  await expect(page.locator('h3:has-text("開いている文脈")')).toBeVisible();
  await expect(
    page.locator('h3:has-text("開いている文脈")')
      .locator('..')
      .locator('span.badge', { hasText: '解約可能推奨日' }),
  ).toBeVisible();
  await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('09011112222');
});

for (const item of intentHistoryMatrix) {
  test(`history deep link with quickActivity + historyIntent=${item.intent} shows intent label`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 812 });
    await page.goto('/');
    await seedDraftLocalStorage(page);

    await page.goto(`/lines/history?quickActivity=090-1111-2222&historyIntent=${item.intent}`, { waitUntil: 'domcontentloaded' });

    await expect(page.locator('h3:has-text("開いている文脈")')).toBeVisible();
    await expect(
      page
        .locator('h3:has-text("開いている文脈")')
        .locator('..')
        .locator('span.badge', { hasText: item.label }),
    ).toBeVisible();
    await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('09011112222');
  });
}

test('history deep link with unknown quickActivity and historyIntent keeps context with empty draft form', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/');
  await clearDraftLocalStorage(page);

  await page.goto('/lines/history?quickActivity=090-9999-0000&historyIntent=plannedAction', { waitUntil: 'domcontentloaded' });

  await expect(page.locator('h3:has-text("開いている文脈")')).toBeVisible();
  await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('');
  await expect(
    page
      .locator('h3:has-text("開いている文脈")')
      .locator('..')
      .locator('span.badge', { hasText: '今後のアクション' }),
  ).toBeVisible();
});

test('history deep link with invalid historyIntent falls back to default context label', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/');
  await seedDraftLocalStorage(page);

  await page.goto('/lines/history?quickActivity=090-1111-2222&historyIntent=invalidValue', { waitUntil: 'domcontentloaded' });

  await expect(page.locator('h3:has-text("開いている文脈")')).toBeVisible();
  await expect(
    page
      .locator('h3:has-text("開いている文脈")')
      .locator('..')
      .locator('span.badge', { hasText: '履歴記録' }),
  ).toBeVisible();
  await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('09011112222');
});

test('history deep link with unknown quickActivity and no historyIntent does not show context card', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/');
  await clearDraftLocalStorage(page);

  await page.goto('/lines/history?quickActivity=090-9999-0000', { waitUntil: 'domcontentloaded' });

  await expect(page.locator('h3:has-text("開いている文脈")')).toHaveCount(0);
  await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('');
});

test('history deep link with historyIntent only shows context without phone preset', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/');

  await page.goto('/lines/history?historyIntent=usageShortage', { waitUntil: 'domcontentloaded' });

  await expect(page.locator('h3:has-text("開いている文脈")')).toBeVisible();
  await expect(
    page
      .locator('h3:has-text("開いている文脈")')
      .locator('..')
      .locator('span.badge', { hasText: '利用実績不足' }),
  ).toBeVisible();
  await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('');
});

test('history deep link with malformed quickActivity falls back to intent-only context', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/');

  await page.goto('/lines/history?quickActivity=%20-%20&historyIntent=benefitDeadline', { waitUntil: 'domcontentloaded' });

  await expect(page.locator('h3:has-text("開いている文脈")')).toBeVisible();
  await expect(
    page
      .locator('h3:has-text("開いている文脈")')
      .locator('..')
      .locator('span.badge', { hasText: '特典期限' }),
  ).toBeVisible();
  await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('');
});

test('history deep link with malformed quickActivity and no intent shows only empty context', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/');

  await page.goto('/lines/history?quickActivity=%20-%20', { waitUntil: 'domcontentloaded' });

  await expect(page.locator('h3:has-text("開いている文脈")')).toHaveCount(0);
  await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('');
});

test('history deep link with unknown quickActivity and invalid historyIntent does not show context card', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/');
  await clearDraftLocalStorage(page);

  await page.goto('/lines/history?quickActivity=090-9999-0000&historyIntent=invalidValue', { waitUntil: 'domcontentloaded' });

  await expect(page.locator('h3:has-text("開いている文脈")')).toHaveCount(0);
  await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('');
});

test('history deep link with spaced quickActivity normalizes to digits and seeds phone input', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/');
  await seedDraftLocalStorage(page);

  await page.goto('/lines/history?quickActivity=090%201111%202222', { waitUntil: 'domcontentloaded' });

  await expect(page.locator('h3:has-text("開いている文脈")')).toBeVisible();
  await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('09011112222');
});

test('history page without deep-link parameters does not show context card', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/lines/history');

  await expect(page.locator('h3:has-text("開いている文脈")')).toHaveCount(0);
  await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('');
});

test('history page without deep-link parameters does not show context card even when draft exists', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/');
  await seedDraftLocalStorage(page);

  await page.goto('/lines/history');

  await expect(page.locator('h3:has-text("開いている文脈")')).toHaveCount(0);
  await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('');
});

async function readStoredItems(page: Page, key: string): Promise<Array<Record<string, unknown>>> {
  return page.evaluate((storageKey) => {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return parsed as Array<Record<string, unknown>>;
    }
    if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)) {
      return (parsed as { items: Array<Record<string, unknown>> }).items;
    }
    return [];
  }, key);
}

function searchOf(page: Page): URLSearchParams {
  return new URL(page.url()).searchParams;
}

test('lines quick activity link uses a line reference without phone digits', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/');
  await seedDraftLocalStorage(page);

  await page.goto('/lines');
  await page.locator('li', { hasText: '導線テスト回線' }).first().getByRole('button', { name: '活動を記録' }).click();

  await expect(page).toHaveURL(/quickActivityLineId=draft-test-1/);
  const params = searchOf(page);
  expect(params.get('quickActivityLineId')).toBe('draft-test-1');
  expect(params.has('quickActivity')).toBe(false);
  expect(page.url()).not.toContain('09011112222');
  expect(page.url()).not.toContain('090-1111-2222');
  await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('09011112222');
});

test('dashboard quick activity link uses a line reference without phone digits', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/');
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await page.getByRole('button', { name: '確認用サンプルデータを読み込む' }).click();
  await expect(page.getByText(/確認用サンプルデータを読み込みました/)).toBeVisible();

  const historyLink = page.locator('section[aria-label="Actionable Alerts"] a', { hasText: '履歴で記録' }).first();
  await expect(historyLink).toBeVisible();
  await historyLink.click();

  await expect(page).toHaveURL(/quickActivityLineId=/);
  const params = searchOf(page);
  expect(params.has('quickActivity')).toBe(false);
  expect(params.get('quickActivityLineId')).toBeTruthy();
  expect(page.url()).not.toContain('quickActivity=');
  const phoneInput = page.locator('input[placeholder="例: 09012345678"]');
  await expect(phoneInput).toHaveValue(/^\d{10,11}$/);
  const phone = await phoneInput.inputValue();
  expect(new URL(page.url()).search).not.toContain(phone);
});

test('legacy quickActivity link is replaced with a line reference and drops phone digits', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/');
  await seedDraftLocalStorage(page);

  await page.goto('/lines/history?quickActivity=090-1111-2222&historyIntent=safeExit', { waitUntil: 'domcontentloaded' });

  await expect.poll(() => searchOf(page).get('quickActivityLineId')).toBe('draft-test-1');
  const params = searchOf(page);
  expect(params.has('quickActivity')).toBe(false);
  expect(params.get('historyIntent')).toBe('safeExit');
  expect(page.url()).not.toContain('09011112222');
  expect(page.url()).not.toContain('090-1111-2222');
  await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('09011112222');
});

test('legacy quickActivity link without a match is replaced and keeps other context', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/');
  await seedDraftLocalStorage(page);

  await page.goto('/lines/history?quickActivity=090-9999-0000&historyIntent=plannedAction', { waitUntil: 'domcontentloaded' });

  await expect.poll(() => searchOf(page).has('quickActivity')).toBe(false);
  const params = searchOf(page);
  expect(params.has('quickActivityLineId')).toBe(false);
  expect(params.get('historyIntent')).toBe('plannedAction');
  expect(page.url()).not.toContain('09099990000');
  expect(page.url()).not.toContain('090-9999-0000');
  await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('');
  await expect(
    page.locator('h3:has-text("開いている文脈")').locator('..').locator('span.badge', { hasText: '今後のアクション' }),
  ).toBeVisible();
});

test('draft without an id keeps the same id from lines to history', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/');
  await page.evaluate((key) => {
    window.localStorage.setItem(key, JSON.stringify([
      {
        lineName: 'IDなし回線',
        carrier: 'docomo',
        lineType: '音声SIM',
        phoneNumber: '090-1111-2222',
        status: '利用中',
      },
    ]));
  }, draftStorageKey);

  await page.goto('/lines');
  await expect(page.locator('li', { hasText: 'IDなし回線' })).toBeVisible();
  const firstId = (await readStoredItems(page, draftStorageKey))[0]?.id;
  expect(typeof firstId).toBe('string');
  expect(String(firstId).length).toBeGreaterThan(0);

  await page.reload();
  const secondId = (await readStoredItems(page, draftStorageKey))[0]?.id;
  expect(secondId).toBe(firstId);

  await page.locator('li', { hasText: 'IDなし回線' }).first().getByRole('button', { name: '活動を記録' }).click();
  await expect.poll(() => searchOf(page).get('quickActivityLineId')).toBe(firstId);
  await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('09011112222');
});

test('historyIntent constructor falls back to the default context', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/lines/history?historyIntent=constructor', { waitUntil: 'domcontentloaded' });

  await expect(page.locator('h3:has-text("開いている文脈")')).toHaveCount(0);
  await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('');
});

test('editing a history entry with a special activity type keeps the form usable', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/');
  await page.evaluate((key) => {
    window.localStorage.setItem(key, JSON.stringify([
      {
        id: 'history-special-type',
        phoneNumber: '09011112222',
        carrier: 'docomo',
        status: '利用中',
        contractStartDate: '2025-01-01',
        activityLogs: [
          {
            id: 'activity-special-type',
            activityDate: '2026-06-10',
            activityType: 'constructor',
            activityMemo: '種別確認',
          },
        ],
        memo: '',
        createdAt: '2026-06-10T00:00:00.000Z',
      },
    ]));
  }, historyStorageKey);

  await page.goto('/lines/history');
  await page.locator('article#history-timeline .button-row button', { hasText: '編集する' }).first().click();

  await expect(page.locator('article#history-form')).toBeVisible();
  await expect(page.locator('article#history-form label:has-text("活動種別") select')).toHaveValue('constructor');
  await expect(page.locator('article#history-form label:has-text("活動メモ") textarea')).toHaveValue('種別確認');
});

test('backup import normalizes duplicate ids and keeps each record independent', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/');
  await page.evaluate(() => window.localStorage.clear());

  const backupDir = '/tmp/line-ops-ledger-sidepanel';
  fs.mkdirSync(backupDir, { recursive: true });
  const backupPath = path.join(backupDir, `duplicate-${Date.now()}.json`);
  const backup = {
    lineDrafts: {
      schemaVersion: 8,
      updatedAt: new Date().toISOString(),
      items: [
        {
          id: 'dup-line',
          lineName: '重複回線A',
          carrier: 'docomo',
          lineType: '音声SIM',
          status: '利用中',
          phoneNumber: '09011112222',
        },
        {
          id: 'dup-line',
          lineName: '重複回線B',
          carrier: 'au',
          lineType: '音声SIM',
          status: '利用中',
          phoneNumber: '09033334444',
        },
      ],
    },
    lineHistory: {
      schemaVersion: 3,
      updatedAt: new Date().toISOString(),
      items: [
        {
          id: 'dup-history',
          phoneNumber: '09011112222',
          carrier: 'docomo',
          status: '利用中',
          contractStartDate: '2025-01-01',
          activityLogs: [
            {
              id: 'dup-log',
              activityDate: '2026-06-10',
              activityType: '利用実績確認',
              activityMemo: '重複履歴A',
            },
          ],
          memo: '',
          createdAt: '2026-06-10T00:00:00.000Z',
        },
        {
          id: 'dup-history',
          phoneNumber: '09033334444',
          carrier: 'au',
          status: '利用中',
          contractStartDate: '2025-01-01',
          activityLogs: [
            {
              id: 'dup-log',
              activityDate: '2026-06-10',
              activityType: '利用実績確認',
              activityMemo: '重複履歴B',
            },
          ],
          memo: '',
          createdAt: '2026-06-10T00:00:00.000Z',
        },
      ],
    },
  };
  fs.writeFileSync(backupPath, JSON.stringify(backup), 'utf8');

  await page.goto('/settings/backup');
  await page.getByRole('button', { name: 'バックアップを復元' }).click();
  await page.locator('input.hidden-file-input').setInputFiles(backupPath);
  await expect(page.getByText(/統合バックアップを復元しました/)).toBeVisible();

  await page.goto('/lines');
  await expect(page.locator('li', { hasText: '重複回線A' })).toBeVisible();
  await expect(page.locator('li', { hasText: '重複回線B' })).toBeVisible();
  const draftItems = await readStoredItems(page, draftStorageKey);
  const draftIds = draftItems.map((item) => item.id);
  expect(draftIds.every((id) => typeof id === 'string' && String(id).length > 0)).toBe(true);
  expect(new Set(draftIds).size).toBe(2);

  await page.locator('li', { hasText: '重複回線A' }).first().getByRole('button', { name: '削除する' }).click();
  await expect(page.locator('li', { hasText: '重複回線A' })).toHaveCount(0);
  await expect(page.locator('li', { hasText: '重複回線B' })).toBeVisible();

  await page.goto('/lines/history');
  await page.getByLabel('表示期間').selectOption('all');
  await expect(page.locator('article#history-timeline')).toContainText('重複履歴A');
  await expect(page.locator('article#history-timeline')).toContainText('重複履歴B');
  const historyItems = await readStoredItems(page, historyStorageKey);
  expect(historyItems).toHaveLength(2);
  const historyIds = historyItems.map((item) => item.id);
  expect(new Set(historyIds).size).toBe(2);
  const logIds = historyItems.flatMap((item) => {
    const logs = Array.isArray(item.activityLogs) ? item.activityLogs as Array<Record<string, unknown>> : [];
    return logs.map((log) => log.id);
  });
  expect(logIds.every((id) => typeof id === 'string' && String(id).length > 0)).toBe(true);
  expect(new Set(logIds).size).toBe(2);

  const entryA = page
    .locator('article#history-timeline .detail-panel', { has: page.getByRole('button', { name: '削除する' }) })
    .filter({ hasText: '重複履歴A' });
  await entryA.first().getByRole('button', { name: '削除する' }).click();
  await expect(page.locator('article#history-timeline')).not.toContainText('重複履歴A');
  await expect(page.locator('article#history-timeline')).toContainText('重複履歴B');
});

test('quick activity link keeps an in-progress history draft until switching lines', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/');
  await seedDraftLocalStorage(page);

  const draftMemo = `入力途中下書き-${Date.now().toString().slice(-6)}`;
  await page.goto('/lines/history');
  await page.getByLabel('電話番号 *').fill('09033334444');
  await page.getByLabel('契約開始日 *').fill('2025-02-01');
  await page.locator('article#history-form label:has-text("活動メモ") textarea').fill(draftMemo);
  await page.waitForFunction(
    ({ key, memo }) => window.localStorage.getItem(key)?.includes(memo) === true,
    { key: 'line-ops-ledger.history-form-draft', memo: draftMemo },
  );

  await page.goto('/lines/history?quickActivityLineId=draft-test-1', { waitUntil: 'domcontentloaded' });

  await expect(page.getByText('入力途中の下書きがあります')).toBeVisible();
  await expect(page.locator('article#history-form label:has-text("活動メモ") textarea')).toHaveValue(draftMemo);
  await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('09033334444');

  await page.getByRole('button', { name: /この回線の記録に切り替える/ }).click();
  await expect(page.getByText('入力途中の下書きがあります')).toHaveCount(0);
  await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('09011112222');
  await expect(page.locator('article#history-form label:has-text("活動メモ") textarea')).toHaveValue('');
});

test('quick activity auto fill without edits is not kept as an in-progress draft', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/');
  await page.evaluate((key) => {
    window.localStorage.setItem(key, JSON.stringify([
      {
        id: 'draft-a',
        lineName: 'A回線',
        carrier: 'docomo',
        lineType: '音声SIM',
        phoneNumber: '09011112222',
        status: '利用中',
      },
      {
        id: 'draft-b',
        lineName: 'B回線',
        carrier: 'au',
        lineType: '音声SIM',
        phoneNumber: '09033334444',
        status: '利用中',
      },
    ]));
  }, draftStorageKey);

  await page.goto('/lines/history?quickActivityLineId=draft-a', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('09011112222');
  await expect
    .poll(() => page.evaluate((key) => window.localStorage.getItem(key), 'line-ops-ledger.history-form-draft'))
    .toBeNull();

  await page.goto('/lines');
  await page.goto('/lines/history?quickActivityLineId=draft-b', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('入力途中の下書きがあります')).toHaveCount(0);
  await expect(page.locator('input[placeholder="例: 09012345678"]')).toHaveValue('09033334444');
});

test('custom activity type is added only by a plain enter after text conversion ends', async ({ page, context }) => {
  await page.setViewportSize({ width: 360, height: 812 });
  await page.goto('/settings/activity-types');
  const input = page.getByPlaceholder('例: データ速度確認');
  const readStoredTypes = () => page.evaluate(() => window.localStorage.getItem('line-ops-ledger.activity-types') ?? '');
  await input.click();

  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: 'そくど', selectionStart: 3, selectionEnd: 3 });
  await expect(input).toHaveValue('そくど');
  await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', windowsVirtualKeyCode: 13, key: 'Enter', code: 'Enter' });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', windowsVirtualKeyCode: 13, key: 'Enter', code: 'Enter' });
  await page.waitForTimeout(100);
  await expect(input).toHaveValue('そくど');
  expect(await readStoredTypes()).not.toContain('そくど');

  await cdp.send('Input.insertText', { text: '速度' });
  await expect(input).toHaveValue('速度');
  await page.waitForTimeout(100);
  await input.press('Enter');
  await expect(input).toHaveValue('');
  expect(JSON.parse(await readStoredTypes())).toEqual(['速度']);
});
