import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import prices from '../../content/prices.json' with { type: 'json' };
import metals from '../../content/metal_prices.json' with { type: 'json' };

/** Сторінки цін на метали: позиції з прайсу, калькулятор, форма, розмітка, посилання. */
const acceptNecessary = (page: import('@playwright/test').Page) =>
  page
    .locator('[data-consent="necessary"]')
    .click({ timeout: 2000 })
    .catch(() => {});
const digits = (s: string | null) => (s ?? '').replace(/\s/g, ' ');

for (const m of metals) {
  for (const lang of ['uk', 'ru'] as const) {
    const path = `${lang === 'ru' ? '/ru' : ''}/${m.slug}`;
    test(`${path}: позиції прайсу, дата, OfferCatalog, axe`, async ({ page }) => {
      const res = await page.goto(path);
      expect(res!.status()).toBe(200);
      await acceptNecessary(page);
      await expect(page.locator('h1')).toHaveText(m[lang].h1);
      await expect(page.locator('main [data-prices-date]').first()).toContainText(/\d{2}\.\d{2}\.\d{4}/);
      const want = (m.tables as { match: { ids?: string[]; group?: string }[] }[])
        .flatMap((x) => x.match)
        .flatMap((x) =>
          prices.items.filter((i) => i.visible && (x.ids ? x.ids.includes(i.id) : i.group === x.group)),
        )
        .map((i) => i.id);
      expect(want.length).toBeGreaterThan(0);
      const got = await page
        .locator('main table [data-price-id]')
        .evaluateAll((r) => r.map((x) => (x as HTMLElement).dataset.priceId));
      expect(got.sort()).toEqual(want.sort());
      const ld = await page
        .locator('script[type="application/ld+json"]')
        .evaluateAll((s) => s.flatMap((x) => JSON.parse(x.textContent!)));
      const catalog = ld.find((x) => x['@type'] === 'OfferCatalog');
      expect(
        catalog.itemListElement.flatMap((g: { itemListElement: unknown[] }) => g.itemListElement),
      ).toHaveLength(want.length);
      const { violations } = await new AxeBuilder({ page }).analyze();
      const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
        ),
      ).toBe(true);
    });
  }
}

test('калькулятор: вага × ціна, діапазон, кома, порожня вага; форма отримує групу й вагу', async ({
  page,
}) => {
  await page.goto('/tsina-kabeliu');
  await acceptNecessary(page);
  const calc = page.locator('[data-price-calc]');
  const result = calc.locator('[data-calc-result]');
  const row = prices.items.find((i) => i.id === 'cable-01')!;
  const sum = (kg: number, p: number) => new Intl.NumberFormat('uk-UA').format(Math.round(kg * p));
  await calc.locator('[data-calc-item]').selectOption('cable-01');
  await calc.locator('[data-calc-weight]').fill('250,5');
  expect(digits(await result.textContent())).toBe(
    digits(`${sum(250.5, row.price_from!)}–${sum(250.5, row.price_to!)} грн`),
  );
  await calc.locator('[data-calc-weight]').fill('');
  await expect(result).toHaveText('Вкажіть вагу');
  await calc.locator('[data-calc-weight]').fill('300');
  await calc.locator('[data-calc-lead]').click();
  const dialog = page.locator('#lead-dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('select[name=group]')).toHaveValue('pryiom-kabeliu');
  await expect(dialog.locator('input[name=weight]')).toHaveValue('300 кг');
});

test('калькулятор бере свіжі ціни з таблиці', async ({ page }) => {
  const MOCK = 'https://gas.test/exec';
  await page.addInitScript((url) => ((window as { rkGasUrl?: string }).rkGasUrl = url), MOCK);
  await page.route(`${MOCK}?action=prices`, (r) =>
    r.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true,
        updatedAt: '2030-01-02T09:00:00+02:00',
        items: [{ id: 'metal-02', price: 1000, priceFrom: null, priceTo: null, note: { uk: '', ru: '' } }],
      }),
    }),
  );
  await page.goto('/tsina-midi');
  await acceptNecessary(page);
  await page.locator('[data-calc-item]').selectOption('metal-02');
  await expect
    .poll(async () => digits(await page.locator('[data-calc-result]').textContent()))
    .toBe('100 000 грн');
});

test('без JS: таблиця є, калькулятора й кнопки до нього немає', async ({ browser }) => {
  const ctx = await browser.newContext({ javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.goto('/tsina-midi');
  await expect(page.locator('[data-price-calc]')).toBeHidden();
  await expect(page.locator('a[href="#calc"]')).toBeHidden();
  await expect(page.getByText('Мідь фосфориста').locator('visible=true').first()).toBeVisible();
  await ctx.close();
});

test('посилання: /price — на всі чотири, послуги — на свої', async ({ page }) => {
  await page.goto('/price');
  await expect(page.locator('[data-metal-links] a')).toHaveCount(metals.length);
  await page.goto('/service/pryiom-kabeliu');
  await expect(page.locator('[data-metal-links] a')).toHaveAttribute('href', '/tsina-kabeliu');
});
