/**
 * Прайс з Google Таблиці → content/prices.json (запускається перед кожною збіркою).
 *
 *   PUBLIC_GAS_URL?action=prices  →  перевірка контракту API (prices-api.ts)
 *     →  переклад у внутрішній формат  →  перевірка (prices-schema.ts)  →  content/prices.json
 *
 * Збірка НЕ падає: якщо URL не задано, таблиця недоступна чи дані зламані —
 * попередження й збірка з наявного content/prices.json.
 *
 *   npx tsx scripts/sync-prices.ts            звичайний запуск
 *   npx tsx scripts/sync-prices.ts --strict   помилка замість попередження (для ручної перевірки)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnv, env, ROOT } from './lib/env';
import { pluralText } from '../src/lib/plural';
import { pricesSchema, type PricesData } from '../src/lib/prices-schema';
import { matchPrices, unplacedNew, type PriceMatch } from '../src/lib/price-match';
import { gasPricesSchema, toPricesData } from '../src/lib/prices-api';

const FILE = resolve(ROOT, 'content/prices.json');
const strict = process.argv.includes('--strict');

loadEnv();
const GAS = env('PUBLIC_GAS_URL');

const current = JSON.parse(readFileSync(FILE, 'utf8')) as PricesData;

// Підсумок для лога збірки — один рядок, який видно одразу:
//   Ціни: з таблиці (N позицій, оновлено …)   або   Ціни: ЗАПАСНИЙ файл (причина)
function fallback(reason: string): never {
  const short = reason.split('\n')[0];
  const msg = `Ціни: ЗАПАСНИЙ файл (${short}) — content/prices.json від ${current.updatedAt}`;
  if (reason.includes('\n')) console.warn(reason);
  if (strict) {
    console.error(`✘ ${msg}`);
    process.exit(1);
  }
  console.warn(`⚠ ${msg}`);
  process.exit(0);
}

if (!GAS) fallback('PUBLIC_GAS_URL не задано');
const t0 = Date.now();

let body: unknown;
try {
  const url = `${GAS}${GAS.includes('?') ? '&' : '?'}action=prices`;
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000), redirect: 'follow' });
  if (!res.ok) fallback(`Apps Script відповів ${res.status}`);
  body = await res.json();
} catch (e) {
  fallback(`не вдалося отримати прайс (${(e as Error).message})`);
}

const b = body as { ok?: boolean; error?: string };
if (!b || b.ok !== true) fallback(`таблиця повернула помилку: ${b?.error ?? 'невідома'}`);

const describe = (issues: { path: PropertyKey[]; message: string }[], items: unknown) =>
  issues
    .slice(0, 15)
    .map((i) => {
      const [, n, ...path] = i.path;
      const item = typeof n === 'number' ? (items as { id?: string }[] | undefined)?.[n] : undefined;
      const where = item?.id
        ? `позиція ${item.id}${path.length ? ` (${path.join('.')})` : ''}: `
        : i.path.length
          ? `${i.path.join('.')}: `
          : '';
      return `    ${where}${i.message}`;
    })
    .join('\n');

// 1) Контракт API
const api = gasPricesSchema.safeParse(body);
if (!api.success) {
  fallback(
    'відповідь таблиці не відповідає контракту API:\n' +
      describe(api.error.issues, (body as { items?: unknown }).items),
  );
}
// 2) Внутрішній формат сайту
const parsed = pricesSchema.safeParse(toPricesData(api.data, current._comment));
if (!parsed.success) {
  fallback('дані з таблиці не пройшли перевірку:\n' + describe(parsed.error.issues, api.data.items));
}

// Групи мають збігатися зі slug послуг, інакше позиції нікуди вивести
const services = JSON.parse(readFileSync(resolve(ROOT, 'content/services.json'), 'utf8')) as {
  slug: string;
}[];
const known = new Set(services.map((s) => s.slug));
const data = parsed.data;
const unknown = data.items.filter((i) => !known.has(i.group));
if (unknown.length) {
  console.warn(
    `⚠ sync-prices: невідома група у ${unknown.length} позиціях (${unknown
      .slice(0, 5)
      .map((i) => `${i.id}: «${i.group}»`)
      .join(', ')}) — їх пропущено. Можливі групи: ${[...known].join(', ')}`,
  );
  data.items = data.items.filter((i) => known.has(i.group));
}
const empty = [...known].filter((g) => !data.items.some((i) => i.group === g && i.visible));
if (empty.length) fallback(`немає жодної видимої позиції в групах: ${empty.join(', ')}`);

// Сторінки цін на метали беруть позиції за ID: порожня таблиця чи нова позиція поза ними — лише підказка
const metals = JSON.parse(readFileSync(resolve(ROOT, 'content/metal_prices.json'), 'utf8')) as {
  slug: string;
  tables: { name: { uk: string }; match: PriceMatch[] }[];
}[];
for (const m of metals)
  for (const t of m.tables)
    if (!matchPrices(data.items, t.match).length)
      console.warn(
        `⚠ sync-prices: /${m.slug}, «${t.name.uk}» — немає видимих позицій, таблиці на сторінці не буде`,
      );
const unplaced = unplacedNew(
  data.items,
  metals.flatMap((m) => m.tables.flatMap((t) => t.match)),
);
if (unplaced.length)
  console.warn(
    `⚠ sync-prices: нові позиції є на /price, але не на сторінках металів: ${unplaced
      .map((i) => `${i.id} «${i.name.uk}»`)
      .join(', ')}. Якщо потрібні — додати ID у content/metal_prices.json`,
  );

const next = JSON.stringify(data, null, 2) + '\n';
const same = next === readFileSync(FILE, 'utf8');
if (!same) writeFileSync(FILE, next);
console.log(
  `✓ Ціни: з таблиці (${pluralText(data.items.length, 'позиція|позиції|позицій')}, оновлено ${data.updatedAtIso ?? data.updatedAt}; ` +
    `${Date.now() - t0} мс; content/prices.json ${same ? 'без змін' : 'оновлено'})`,
);
