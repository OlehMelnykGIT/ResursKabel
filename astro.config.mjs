// @ts-check
import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import sitemap from '@astrojs/sitemap';
import icon from 'astro-icon';
import { readFileSync } from 'node:fs';
import { applyEnvAliases } from './scripts/lib/env-aliases.mjs';

// GAS_URL / FORM_KEY без префікса (Vercel) → PUBLIC_*, до того як Vite збере import.meta.env
applyEnvAliases();

/**
 * PLAYWRIGHT=1 — збірка для e2e: завжди тестовий режим форми (моки Apps Script), що б не лежало
 * в .env.local, і окрема тека dist-e2e, щоб не перетирати бойову dist/. Змінні процесу мають
 * пріоритет над .env-файлами у Vite, тож порожні значення тут перекривають .env.local.
 */
const E2E = process.env.PLAYWRIGHT === '1';
if (E2E) {
  for (const k of ['PUBLIC_GAS_URL', 'PUBLIC_FORM_KEY', 'PUBLIC_TURNSTILE_SITEKEY', 'PUBLIC_FORM_DISABLED']) {
    process.env[k] = '';
  }
}

/**
 * E2E_KEYS=1 — друга тестова збірка (dist-e2e-keys): з тестовим ключем Turnstile і «ворожою» назвою в прайсі.
 * Її читає tests/e2e/security.spec.ts.
 */
const E2E_KEYS = E2E && process.env.E2E_KEYS === '1';
if (E2E_KEYS) process.env.PUBLIC_TURNSTILE_SITEKEY = '1x00000000000000000000AA';
const hostilePrices = () => ({
  name: 'rk-e2e-hostile-prices',
  enforce: /** @type {const} */ ('pre'),
  load(/** @type {string} */ id) {
    if (!id.endsWith('/content/prices.json')) return;
    const data = JSON.parse(readFileSync(id, 'utf8'));
    const evil = '</script><script>alert(1)</script>';
    data.items.find((/** @type {{visible: boolean}} */ i) => i.visible).name = { uk: evil, ru: evil };
    return JSON.stringify(data);
  },
});

const SITE = 'https://resurskabel.com.ua';
/** `astro dev` (а не build/preview/check) */
const IS_DEV = process.argv.includes('dev');

/**
 * Службові сторінки /dev/* (стайлгайд, огляд контенту) — лише в `astro dev`
 * або зі змінною PUBLIC_DEV_PAGES=1. У продакшн-збірку (dist/) вони не потрапляють.
 * @returns {import('astro').AstroIntegration}
 */
const devPages = () => ({
  name: 'rk-dev-pages',
  hooks: {
    'astro:config:setup': ({ command, injectRoute }) => {
      if (command !== 'dev' && process.env.PUBLIC_DEV_PAGES !== '1') return;
      for (const page of ['styleguide', 'content']) {
        injectRoute({ pattern: `/dev/${page}`, entrypoint: `./src/dev-pages/${page}.astro` });
      }
    },
  },
});

/** Неопубліковані машини — не потрапляють у sitemap (сторінки для них і так не генеруються). */
const products = JSON.parse(readFileSync(new URL('./content/products.json', import.meta.url), 'utf8'));
const hiddenProductPaths = products
  .filter((/** @type {{is_published: boolean}} */ p) => !p.is_published)
  .map((/** @type {{slug: string}} */ p) => `/products/${p.slug}`);

/** Коли змінився прайс: дата для сторінок із цінами. Де справжньої дати зміни немає — lastmod не пишемо:
 *  вигаданим датам Google перестає вірити. */
const pricesUpdated = JSON.parse(
  readFileSync(new URL('./content/prices.json', import.meta.url), 'utf8'),
).updatedAtIso;
const HAS_PRICES = /^\/(ru\/)?($|price$|tsina-|service\/)/;

/** Сторінки з is_indexed: false (cookies-terms, 404) — без sitemap і з noindex. */
const NOINDEX = ['/cookies-terms', '/404'];

export default defineConfig({
  site: SITE,
  output: 'static',
  outDir: E2E_KEYS ? './dist-e2e-keys' : E2E ? './dist-e2e' : './dist',
  // URL без слеша в кінці: /price, /service/…; .htaccess віддає відповідний .html без редіректу.
  // Головна RU — /ru/ (як на старому сайті), див. scripts/build-htaccess.ts.
  // У dev — 'ignore': інакше dev-сервер віддає 404 на /ru/, куди веде перемикач мов
  // (на хостингу /ru/ обслуговує .htaccess, на Vercel — vercel.json). На збірку не впливає.
  trailingSlash: IS_DEV ? 'ignore' : 'never',
  // Astro 7 за замовчуванням ('jsx') прибирає пробіли між рядковими елементами — лишаємо як було
  compressHTML: true,
  build: {
    format: 'file',
    // Увесь CSS інлайниться — немає блокуючих запитів (Lighthouse/LCP).
    inlineStylesheets: 'always',
  },
  i18n: {
    locales: ['uk', 'ru'],
    defaultLocale: 'uk',
    routing: { prefixDefaultLocale: false },
  },
  prefetch: { prefetchAll: false, defaultStrategy: 'hover' },
  integrations: [
    devPages(),
    icon({ include: { lucide: ['*'] } }),
    sitemap({
      i18n: { defaultLocale: 'uk', locales: { uk: 'uk', ru: 'ru' } },
      filter: (page) => {
        const path = new URL(page).pathname.replace(/^\/ru(?=\/|$)/, '') || '/';
        if (path.startsWith('/dev')) return false;
        if (NOINDEX.includes(path)) return false;
        if (hiddenProductPaths.includes(path)) return false;
        return true;
      },
      serialize: (item) => {
        // Канонічна адреса головної RU — зі слешем: /ru/
        const fix = (/** @type {string} */ u) => (u === `${SITE}/ru` ? `${SITE}/ru/` : u);
        item.url = fix(item.url);
        if (item.links) {
          item.links = item.links.map((l) => ({ ...l, url: fix(l.url) }));
          // Як у <head>: для решти мов — українська версія
          const uk = item.links.find((l) => l.lang === 'uk');
          if (uk) item.links.push({ lang: 'x-default', url: uk.url });
        }
        if (HAS_PRICES.test(new URL(item.url).pathname)) item.lastmod = pricesUpdated;
        return item;
      },
    }),
  ],
  vite: {
    // Ті самі браузери, що й до Vite 8: інакше @media (width >= …) не працює в Safari до 16.4
    build: {
      target: ['edge88', 'firefox78', 'chrome87', 'safari14'],
      cssTarget: ['edge88', 'firefox78', 'chrome87', 'safari14'],
    },
    plugins: [tailwindcss(), ...(E2E_KEYS ? [hostilePrices()] : [])],
  },
});
