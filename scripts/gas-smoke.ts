/**
 * npm run gas:smoke — перевірка живого web app Apps Script:
 *   GET ?action=prices і ?action=status на PUBLIC_GAS_URL + перевірка схеми (Zod, та сама, що в збірці:
 *   src/lib/prices-api.ts), а також що прайс перекладається у формат сайту (prices-schema.ts).
 * Нічого не записує. Код виходу 1 — якщо щось не так.
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { gasPricesSchema, gasStatusSchema, toPricesData } from '../src/lib/prices-api';
import { pricesSchema } from '../src/lib/prices-schema';

const ROOT = resolve(import.meta.dirname, '..');
if (existsSync(resolve(ROOT, '.env'))) process.loadEnvFile(resolve(ROOT, '.env'));
const GAS = (process.env.PUBLIC_GAS_URL ?? '').trim();
if (!GAS) {
  console.error('✘ gas:smoke: PUBLIC_GAS_URL не задано (.env або змінна середовища)');
  process.exit(1);
}

async function get(action: string): Promise<{ body: unknown; ms: number }> {
  const t = Date.now();
  const res = await fetch(`${GAS}${GAS.includes('?') ? '&' : '?'}action=${action}`, {
    redirect: 'follow',
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { body: await res.json(), ms: Date.now() - t };
}

const issues = (e: { issues: { path: PropertyKey[]; message: string }[] }) =>
  e.issues
    .slice(0, 10)
    .map((i) => `    ${i.path.join('.')}: ${i.message}`)
    .join('\n');

let failed = false;
const fail = (msg: string) => {
  failed = true;
  console.error(`✘ ${msg}`);
};

try {
  const { body, ms } = await get('prices');
  const api = gasPricesSchema.safeParse(body);
  if (!api.success) fail(`prices: не відповідає контракту API\n${issues(api.error)}`);
  else {
    const site = pricesSchema.safeParse(toPricesData(api.data));
    if (!site.success) fail(`prices: не перекладається у формат сайту\n${issues(site.error)}`);
    else
      console.log(
        `✓ prices (${ms} мс): груп ${api.data.groups.length}, позицій ${api.data.items.length}, оновлено ${api.data.updatedAt}`,
      );
  }
} catch (e) {
  fail(`prices: ${(e as Error).message}`);
}

try {
  const { body, ms } = await get('status');
  const st = gasStatusSchema.safeParse(body);
  if (!st.success) fail(`status: не відповідає контракту API\n${issues(st.error)}`);
  else
    console.log(`✓ status (${ms} мс): open=${st.data.open}, nextOpen=${st.data.nextOpen}, tz=${st.data.tz}`);
} catch (e) {
  fail(`status: ${(e as Error).message}`);
}

process.exit(failed ? 1 : 0);
