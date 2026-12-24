import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/**
 * <title> кожної сторінки — 35–65 символів (коротші не пояснюють сторінку, довші обрізає Google).
 * Джерело те саме, що у збірки (titleFor у src/lib/data.ts): content/seo_titles.json, інакше title з контенту.
 * Повністю зібрані сторінки перевіряє tests/e2e/seo.spec.ts, а Base.astro зупиняє збірку.
 */
type L = 'uk' | 'ru';
type Titled = { slug: string; is_published?: boolean; i18n: Record<L, { title: string }> };
const json = <T>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;
const seo = json<Record<string, Record<L, string>>>('content/seo_titles.json');
const brand = (s: string) => {
  const t = s.replace(/&#0?39;/g, "'").replace(/&amp;/g, '&');
  return t.includes('Ресурс Кабель') ? t : `${t} | Ресурс Кабель`;
};

for (const lang of ['uk', 'ru'] as const) {
  const ui = json<Record<'tolling' | 'business' | 'suppliers', { title: string }>>(`src/i18n/${lang}.json`);
  const titles: [string, string][] = [
    ['tolling', brand(ui.tolling.title)],
    ['business', brand(ui.business.title)],
    ['suppliers', brand(ui.suppliers.title)],
  ];
  for (const [kind, file] of [
    ['page', 'pages'],
    ['service', 'services'],
    ['product', 'products'],
    ['category', 'product_categories'],
  ] as const) {
    for (const x of json<Titled[]>(`content/${file}.json`)) {
      if (x.is_published === false) continue;
      const key = `${kind}:${x.slug}`;
      titles.push([key, seo[key]?.[lang] ?? brand(x.i18n[lang].title)]);
    }
  }
  test(`title ${lang}: 35–65 символів, /price і /about — 45–60`, () => {
    for (const [key, title] of titles) {
      const [min, max] = key === 'page:price' || key === 'page:about' ? [45, 60] : [35, 65];
      assert.ok(title.length >= min && title.length <= max, `${key}: ${title.length} — «${title}»`);
    }
  });
}
