import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { test, expect, type Page } from '@playwright/test';

/**
 * CSP, екранування JSON у <script> і Turnstile.
 * Заголовок CSP — справжній, із vercel.json (astro preview заголовків не додає, тож підставляємо самі).
 * dist-e2e-keys — друга збірка: ключ Turnstile і назва позиції `</script><script>alert(1)</script>` (astro.config.mjs).
 */
const KEYS_DIST = 'dist-e2e-keys';
const CSP = 'Content-Security-Policy-Report-Only';
const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as {
  routes: { headers?: Record<string, string> }[];
};
const csp = vercel.routes[0]!.headers![CSP]!;

/** Сторінки — із заголовком CSP; порушення збираються ще до першого скрипта сторінки. */
async function withCsp(page: Page): Promise<() => Promise<string[]>> {
  await page.addInitScript(() => {
    const w = window as unknown as { cspLog: string[] };
    w.cspLog = [];
    document.addEventListener('securitypolicyviolation', (e) =>
      w.cspLog.push(`${e.effectiveDirective}: ${e.blockedURI} ${e.sample}`),
    );
  });
  await page.route('http://localhost:4329/**', async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), [CSP]: csp } });
  });
  // Сторонні сервіси не чіпаємо: CSP перевіряє адресу ще до запиту
  await page.route(/googletagmanager\.com|google-analytics\.com|www\.google\.com/, (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '' }),
  );
  return () => page.evaluate(() => (window as unknown as { cspLog: string[] }).cspLog);
}

test.describe('CSP', () => {
  for (const path of ['/', '/contacts', '/price', '/pererobka']) {
    test(`${path}: немає порушень, також після згоди на cookies`, async ({ page }) => {
      const violations = await withCsp(page);
      const res = await page.goto(path);
      expect(res!.headers()[CSP.toLowerCase()]).toBe(csp);
      const gtag = page.waitForRequest(/googletagmanager\.com\/gtag\/js/);
      await page.locator('[data-consent=all]').click();
      await gtag;
      if (path === '/contacts') await expect(page.locator('[data-map] iframe')).toBeAttached();
      // Прокрутка запускає відкладені скрипти (карта, відео)
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 600) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 40));
        }
      });
      expect(await violations()).toEqual([]);
    });
  }

  test('перевірка справді ловить чужий inline-скрипт', async ({ page }) => {
    const violations = await withCsp(page);
    await page.goto('/price');
    await page.evaluate(() => {
      const s = document.createElement('script');
      s.textContent = 'window.evil = 1';
      document.head.appendChild(s);
    });
    await expect.poll(async () => (await violations()).join()).toContain('script-src-elem: inline');
  });
});

test('назва позиції з </script> не виривається з JSON-LD', async ({ page }) => {
  const pages = readdirSync(KEYS_DIST, { recursive: true, encoding: 'utf8' }).filter((f) =>
    f.endsWith('.html'),
  );
  // В атрибутах (data-name="…", aria-label="…") символ < безпечний; у <script> його бути не повинно
  for (const f of pages) {
    const html = readFileSync(join(KEYS_DIST, f), 'utf8');
    for (const [, json] of html.matchAll(
      /<script\b[^>]*type="application\/(?:ld\+)?json"[^>]*>(.*?)<\/script>/gs,
    ))
      expect(() => JSON.parse(json!), `${f}: ${json!.slice(0, 80)}`).not.toThrow();
  }
  const html = readFileSync(join(KEYS_DIST, 'price.html'), 'utf8');
  expect(html).toContain('\\u003c/script>\\u003cscript>alert(1)');

  let alerted = false;
  page.on('dialog', (d) => {
    alerted = true;
    void d.dismiss();
  });
  await serveKeysBuild(page);
  await page.goto('/price');
  await expect(page.getByText('</script><script>alert(1)</script>').first()).toBeAttached();
  const catalogs = await page
    .locator('script[type="application/ld+json"]')
    .evaluateAll((els) => els.map((e) => JSON.parse(e.textContent!) as { '@type': string }));
  expect(catalogs.map((c) => c['@type'])).toContain('OfferCatalog');
  const evil = page.locator('script', { hasText: /^alert\(1\)$/ });
  await expect(evil).toHaveCount(0);
  expect(alerted).toBe(false);
});

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
};
/** Віддає dist-e2e-keys замість основної тестової збірки. */
async function serveKeysBuild(page: Page): Promise<void> {
  await page.route('http://localhost:4329/**', (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname);
    const file = join(KEYS_DIST, path === '/' ? 'index.html' : extname(path) ? path : `${path}.html`);
    if (!existsSync(file)) return route.fulfill({ status: 404 });
    return route.fulfill({
      path: file,
      contentType: MIME[extname(file)],
      headers: { [CSP]: csp },
    });
  });
}

test.describe('Turnstile', () => {
  const GAS = 'https://gas.test/exec';
  const FILL = async (page: Page) => {
    const form = page.locator('main [data-lead-form][data-steps]').first();
    await form.evaluate((f, u) => ((f as HTMLElement).dataset.endpoint = u), GAS);
    await form.locator('[data-next]').click();
    await form.locator('input[name=phone]').fill('0671234567');
    return form;
  };

  test('без ключа: віджета й запитів до Cloudflare немає', async ({ page }) => {
    const cf: string[] = [];
    page.on('request', (r) => {
      if (r.url().includes('challenges.cloudflare.com')) cf.push(r.url());
    });
    let token: unknown;
    await page.route(`${GAS}**`, (route) => {
      token = (route.request().postDataJSON() as { turnstile: string }).turnstile;
      return route.fulfill({ json: { ok: true, id: 'RK-2026-0001' } });
    });
    await page.goto('/price');
    await expect(page.locator('.cf-turnstile')).toHaveCount(0);
    const form = await FILL(page);
    await form.locator('[data-submit]').click();
    await expect(form.locator('[data-success]')).toHaveAttribute('data-state', 'success');
    expect(token).toBe('');
    expect(cf).toEqual([]);
  });

  test('з ключем: віджет є, токен передається, після відмови — новий', async ({ page }) => {
    // Замінник api.js: як справжній, додає приховане поле з токеном (із затримкою) і вміє reset
    const loads: string[] = [];
    await page.route('https://challenges.cloudflare.com/**', (route) => {
      loads.push(route.request().url());
      return route.fulfill({
        contentType: 'text/javascript',
        body: `let n=0;const issue=(el)=>{let i=el.querySelector('input');if(!i){i=document.createElement('input');
          i.type='hidden';i.name='cf-turnstile-response';el.append(i)}i.value='';
          setTimeout(()=>{i.value='token-'+(++n)+'-'+el.dataset.sitekey},700)};
          window.turnstile={reset:issue};
          document.querySelectorAll('main .cf-turnstile').forEach(issue);`,
      });
    });
    const tokens: string[] = [];
    await page.route(`${GAS}**`, (route) => {
      tokens.push((route.request().postDataJSON() as { turnstile: string }).turnstile);
      return route.fulfill({
        json: tokens.length === 1 ? { ok: false, error: 'server' } : { ok: true, id: 'RK-2026-0001' },
      });
    });
    await serveKeysBuild(page);
    await page.goto('/price');
    await expect(page.locator('main .cf-turnstile').first()).toHaveAttribute('data-sitekey', /^1x0+AA$/);
    const form = await FILL(page);
    await form.locator('[data-submit]').click();
    await expect(form.locator('[data-form-error]')).toBeVisible();
    await form.locator('[data-submit]').click();
    await expect(form.locator('[data-success]')).toHaveAttribute('data-state', 'success');
    expect(tokens).toEqual(['token-1-1x00000000000000000000AA', 'token-2-1x00000000000000000000AA']);
    expect(loads, 'api.js — один раз на сторінку').toHaveLength(1);
  });
});
