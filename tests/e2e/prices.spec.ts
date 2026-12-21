import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * Прайс: дата, попередження про старі ціни, оновлення цін у браузері з Apps Script
 * (src/scripts/prices-live.ts). URL Apps Script підміняється через window.rkGasUrl.
 */
const MOCK = 'https://gas.test/exec';
const built = JSON.parse(readFileSync('content/prices.json', 'utf8'));
const CABLE = '/service/pryiom-kabeliu';
const row = (page: Page, id: string) => page.locator(`main [data-price-id="${id}"]`).first();
const stale = (page: Page) => page.locator('[data-prices-stale]').first();

type Item = { id: string; price: number | null; price_from: number | null; price_to: number | null } & Record<
  string,
  unknown
>;
/** Внутрішній формат (content/prices.json) → відповідь Apps Script за контрактом API. */
const toApi = (items: Item[], updatedAt: string) => ({
  ok: true,
  updatedAt,
  groups: [],
  items: items.map(({ price_from, price_to, visible: _v, ...i }) => ({
    ...i,
    priceFrom: price_from,
    priceTo: price_to,
  })),
});

async function withGas(page: Page, body: unknown, status = 200) {
  await page.addInitScript((url) => ((window as { rkGasUrl?: string }).rkGasUrl = url), MOCK);
  await page.route(`${MOCK}?action=prices`, (r) =>
    r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }),
  );
}

test.describe('Прайс', () => {
  test('посріблені проводи — «Договірна»', async ({ page }) => {
    await page.goto(CABLE);
    await expect(row(page, 'cable-16')).toContainText('Посріблені проводи');
    await expect(row(page, 'cable-16')).toContainText('Договірна');
    await expect(page.getByRole('heading', { name: 'Посріблені проводи' })).toBeVisible();
  });

  test('свіжі ціни — без попередження; старші за 14 днів — «Уточнюйте…»', async ({ page }) => {
    const d = new Date(`${built.updatedAt}T12:00:00+02:00`);
    await page.clock.setFixedTime(new Date(d.getTime() + 3 * 86_400_000));
    await page.goto('/price');
    await expect(stale(page)).toBeHidden();

    await page.clock.setFixedTime(new Date(d.getTime() + 20 * 86_400_000));
    await page.reload();
    await expect(stale(page)).toBeVisible();
    await expect(stale(page)).toHaveText('Уточнюйте актуальну ціну за телефоном');
  });

  test('новіший прайс з таблиці оновлює числа й дату', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2030-01-02T10:00:00+02:00'));
    const items = structuredClone(built.items);
    items.find((i: { id: string }) => i.id === 'cable-01').price_from = 95;
    Object.assign(
      items.find((i: { id: string }) => i.id === 'cable-02'),
      {
        price_from: null,
        price_to: null,
        note: { uk: 'За аналізом', ru: 'По анализу' },
      },
    );
    await withGas(page, toApi(items, '2030-01-01T09:30:00+02:00'));
    await page.goto(CABLE);
    await expect(row(page, 'cable-01').locator('[data-price-cell]')).toHaveText('95–200 грн/кг');
    await expect(row(page, 'cable-02').locator('[data-price-cell]')).toHaveText('За аналізом');
    await expect(page.locator('[data-prices-date]').first()).toHaveText('Ціни оновлено: 01.01.2030');
    await expect(stale(page)).toBeHidden();
  });

  test('помилка або старіша дата з таблиці — лишаються ціни зі збірки', async ({ page }) => {
    await withGas(
      page,
      toApi(
        built.items.map((i: Item) => ({ ...i, price: 1, price_from: null, price_to: null })),
        '2020-01-01T09:30:00+02:00',
      ),
    );
    await page.goto('/ru' + CABLE);
    await page.waitForTimeout(2500);
    await expect(row(page, 'cable-01').locator('[data-price-cell]')).toHaveText('80–200 грн/кг');

    await page.unrouteAll();
    await page.route(`${MOCK}?action=prices`, (r) => r.fulfill({ status: 500, body: 'oops' }));
    await page.evaluate(() => sessionStorage.clear());
    await page.reload();
    await page.waitForTimeout(2500);
    await expect(row(page, 'cable-01').locator('[data-price-cell]')).toHaveText('80–200 грн/кг');
  });
});
