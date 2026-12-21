import { test, expect } from '@playwright/test';
import { env, loadEnv, withAction } from '../../scripts/lib/env';

/**
 * Розгорнутий сайт (BASE_URL) + бойовий Apps Script (PUBLIC_GAS_URL). Див. playwright.live.config.ts.
 * Нічого не записує: POST іде з неправильним ключем і має отримати { ok:false, error:"key" }.
 */
loadEnv();
const GAS = env('PUBLIC_GAS_URL');

const PAGES = [
  '/',
  '/price',
  '/ru/price',
  '/service/pryiom-kabeliu',
  '/pererobka',
  '/dlya-biznesu',
  '/categories/recycle-cable-equipment',
  '/contacts',
  '/ru/',
];

test('ключові сторінки відповідають 200', async ({ request }) => {
  for (const p of PAGES) {
    const t = Date.now();
    const r = await request.get(p, { maxRedirects: 0 });
    expect(r.status(), p).toBe(200);
    console.log(`  ${p} → 200 (${Date.now() - t} мс)`);
  }
});

test('форма бойова: endpoint = PUBLIC_GAS_URL, ключ задано, без «Тестового режиму»', async ({ page }) => {
  test.skip(!GAS, 'PUBLIC_GAS_URL не задано');
  await page.goto('/price');
  const form = page.locator('main [data-lead-form]').first();
  await expect(form).toHaveAttribute('data-endpoint', GAS);
  expect(((await form.getAttribute('data-key')) ?? '').length, 'data-key').toBeGreaterThan(0);
  await expect(page.getByText(/Тестовий режим/)).toHaveCount(0);
  await expect(page.locator('[data-form-disabled]')).toHaveCount(0);
});

test('/price: ціни й дата в HTML — з таблиці', async ({ request }) => {
  test.skip(!GAS, 'PUBLIC_GAS_URL не задано');
  const t = Date.now();
  const api = (await (await request.get(withAction(GAS, 'prices'), { timeout: 30_000 })).json()) as {
    ok: boolean;
    updatedAt: string;
    items: { id: string; price: number | null; priceFrom: number | null; priceTo: number | null }[];
  };
  console.log(
    `  ?action=prices: ${api.items.length} позицій, оновлено ${api.updatedAt} (${Date.now() - t} мс)`,
  );
  expect(api.ok).toBe(true);

  const html = await (await request.get('/price')).text();
  const builtIso = html.match(/data-prices-updated-at="([^"]*)"/)?.[1] ?? '';
  expect(
    builtIso,
    'у HTML немає часу з таблиці — збірка взяла ЗАПАСНИЙ файл (лог збірки: «Ціни: …»)',
  ).not.toBe('');
  expect(
    builtIso,
    `HTML зібрано з прайсу від ${builtIso}, а в таблиці ${api.updatedAt}: перезбірка через Deploy Hook ще не пройшла (~17 хв) або впала`,
  ).toBe(api.updatedAt);

  // Кожна позиція з числом — у рядку з її data-price-id є це число
  const fmt = (n: number) =>
    new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 2 })
      .format(n)
      .replace(/\s/g, '[\\s\\u00a0\\u202f]?');
  let checked = 0;
  for (const i of api.items) {
    const n = i.price ?? i.priceFrom ?? i.priceTo;
    if (n === null) continue;
    const row = html.match(new RegExp(`<tr[^>]*data-price-id="${i.id}"[^>]*>[\\s\\S]*?</tr>`))?.[0];
    if (!row) continue; // позиція не в таблиці /price (лише на картках)
    expect(row, i.id).toMatch(new RegExp(fmt(n)));
    checked++;
  }
  expect(checked, 'позицій звірено').toBeGreaterThan(10);
  console.log(`  звірено цін у HTML: ${checked}`);
});

test('CORS: браузер на сайті читає відповіді web app (GET прайс і POST)', async ({ page }) => {
  test.skip(!GAS, 'PUBLIC_GAS_URL не задано');
  await page.goto('/');
  const res = await page.evaluate(async (gas) => {
    const t = Date.now();
    const g = await (await fetch(gas + (gas.includes('?') ? '&' : '?') + 'action=prices')).json();
    const tg = Date.now() - t;
    const t2 = Date.now();
    // Неправильний ключ: сервер нічого не пише, але відповідь має бути прочитана (без помилки CORS)
    const p = await (
      await fetch(gas, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'lead', key: 'verify-live-wrong-key', phone: '' }),
      })
    ).json();
    return { getOk: g.ok, post: p, tg, tp: Date.now() - t2 };
  }, GAS);
  console.log(`  CORS GET ${res.tg} мс, POST ${res.tp} мс`);
  expect(res.getOk).toBe(true);
  expect(res.post).toEqual({ ok: false, error: 'key' });
});
