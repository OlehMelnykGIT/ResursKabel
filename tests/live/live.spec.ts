import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { cspHash, inlineScripts } from '../../scripts/csp';
import { env, loadEnv, withAction } from '../../scripts/lib/env';
import { plural, pluralText } from '../../src/lib/plural';
import { DAYS_BY_KEY } from '../../src/lib/schedule';
import { gasScheduleSchema, toSiteSchedule } from '../../src/lib/schedule-data';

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
  '/tsina-midi',
  '/ru/tsina-kabeliu',
  '/pererobka',
  '/dlya-biznesu',
  '/postiyni-postachalnyky',
  '/ru/postiyni-postachalnyky',
  '/categories/recycle-cable-equipment',
  '/contacts',
  '/terms',
  '/privacy-policy',
  '/ru/personal-data',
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

test('заголовок CSP — той самий, що у vercel.json', async ({ request }) => {
  const { routes } = JSON.parse(readFileSync('vercel.json', 'utf8')) as {
    routes: { headers?: Record<string, string> }[];
  };
  const name = 'Content-Security-Policy-Report-Only';
  const res = await request.get('/price');
  expect(res.headers()[name.toLowerCase()]).toBe(routes[0]!.headers![name]);
  // Хеші — з локальної збірки: перевіряємо, що збірка Vercel дала ті самі inline-скрипти
  for (const code of inlineScripts(await res.text()))
    expect(res.headers()[name.toLowerCase()]).toContain(cspHash(code));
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

test('графік на сайті = графік CRM («Налаштування»)', async ({ request }) => {
  test.skip(!GAS, 'PUBLIC_GAS_URL не задано');
  const api = (await (await request.get(withAction(GAS, 'status'), { timeout: 30_000 })).json()) as {
    schedule?: unknown;
  };
  test.skip(!api.schedule, 'стара версія Apps Script не віддає графік');
  const crm = toSiteSchedule(gasScheduleSchema.parse(api.schedule));
  expect(crm, 'графік таблиці сайт показати не вміє').not.toBeNull();
  const text = await (await request.get('/contacts')).text();
  const spec = JSON.parse(text.match(/"openingHoursSpecification":(\[.*?\}\])/)![1]!) as {
    dayOfWeek: string[];
    opens: string;
    closes: string;
  }[];
  expect([spec[0]!.opens, spec[0]!.closes]).toEqual([crm!.from, crm!.to]);
  expect(spec[0]!.dayOfWeek).toHaveLength(DAYS_BY_KEY[crm!.days]!.length);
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
    `  ?action=prices: ${pluralText(api.items.length, 'позиція|позиції|позицій')}, оновлено ${api.updatedAt} (${Date.now() - t} мс)`,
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

test('/price і /ru/price: у тексті немає «|», «позиція / позиції / позицій» за числом', async ({
  request,
}) => {
  const forms = {
    uk: ['позиція', 'позиції', 'позицій'],
    ru: ['позиция', 'позиции', 'позиций'],
  } as const;
  for (const [path, lang] of [
    ['/price', 'uk'],
    ['/ru/price', 'ru'],
  ] as const) {
    const html = await (await request.get(path)).text();
    const text = html
      .slice(html.indexOf('<body'))
      .replace(/<(script|style|template|svg)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ');
    const i = text.indexOf('|');
    expect(i, `${path}: «…${text.slice(Math.max(0, i - 60), i + 60)}…»`).toBe(-1);
    const counts = [...text.matchAll(/(\d+)\s(позиці[яїй]|позици[яий])(?![а-яіїєґ])/giu)];
    expect(counts.length, `${path}: лічильники позицій`).toBeGreaterThan(0);
    for (const [all, n, word] of counts)
      expect(word, `${path}: «${all}»`).toBe(plural(Number(n), forms[lang]));
    console.log(`  ${path}: ${counts.map((m) => m[0]).join(', ')}`);
  }
});
