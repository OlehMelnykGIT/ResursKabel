/**
 * npm run smoke:concurrency — 6 одночасних SMOKE-заявок з одного випадкового номера на бойовий web app:
 *   рівно 3 ok і 3 rate; кожен номер з відповіді ok є в «Заявках» рівно в одному рядку; порожніх рядків не додалося.
 * Пише в таблицю 3 рядки «Спам» і 3 повідомлення «🧪 SMOKE» у Telegram. Входить у verify:live.
 * Рядки перевіряє GET ?action=status&id=…&key=… (відповідає лише про заявки [SMOKE]).
 */
import { randomInt, randomUUID } from 'node:crypto';
import { env, loadEnv, withAction } from './lib/env';

loadEnv();
const GAS = env('PUBLIC_GAS_URL');
const KEY = env('PUBLIC_FORM_KEY');
if (!GAS || !KEY) {
  console.error('✘ smoke:concurrency: потрібні PUBLIC_GAS_URL і PUBLIC_FORM_KEY');
  process.exit(1);
}

interface LeadRes {
  ok?: boolean;
  id?: string;
  error?: string;
}
interface RowStatus extends LeadRes {
  found: boolean;
  rows: number[];
  blankTotal: number;
  blankTop: number[];
}

const TOTAL = 6;
const ALLOWED = 3;
const phone = '+38099000' + String(randomInt(1, 10_000)).padStart(4, '0');

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(120_000), ...init });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()) as T;
}

async function send(n: number): Promise<{ res: LeadRes; ms: number }> {
  const t = Date.now();
  const res = await json<LeadRes>(GAS, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'lead',
      key: KEY,
      smoke: true,
      lang: 'uk',
      page: '/smoke',
      utm: { source: 'smoke' },
      type: 'person',
      name: 'SMOKE',
      phone,
      group: 'pryiom-kabeliu',
      weight: '1',
      comment: `npm run smoke:concurrency ${n}/${TOTAL}`,
      photos: [],
      submissionId: 'smoke-' + randomUUID(),
    }),
  }).catch((e: Error): LeadRes => ({ ok: false, error: e.message }));
  return { res, ms: Date.now() - t };
}

async function status(id: string): Promise<RowStatus> {
  const s = await json<RowStatus>(
    `${withAction(GAS, 'status')}&id=${encodeURIComponent(id)}&key=${encodeURIComponent(KEY)}`,
  );
  if (!s.ok || !Array.isArray(s.rows))
    throw new Error(`?action=status&id=…: ${s.error ?? 'стара версія Apps Script — потрібен gas:push'}`);
  return s;
}

let failed = false;
const fail = (msg: string) => {
  failed = true;
  console.error(`✘ ${msg}`);
};

try {
  const before = await status('-');
  const all = await Promise.all(Array.from({ length: TOTAL }, (_, i) => send(i + 1)));
  for (const { res, ms } of all) console.log(`  ${res.ok ? res.id : res.error} (${ms} мс)`);

  const ids = all.flatMap(({ res }) => (res.ok ? [res.id ?? ''] : []));
  const rate = all.filter(({ res }) => res.error === 'rate').length;
  if (ids.length === ALLOWED && rate === TOTAL - ALLOWED)
    console.log(`✓ ліміт: ${ids.length} ok, ${rate} rate`);
  else fail(`ліміт: ${ids.length} ok, ${rate} rate — очікували ${ALLOWED} і ${TOTAL - ALLOWED}`);
  if (new Set(ids).size !== ids.length) fail(`номери повторюються: ${ids.join(', ')}`);

  let after = before;
  for (const id of ids) {
    after = await status(id);
    if (after.rows.length === 1) console.log(`✓ ${id} — рядок ${after.rows[0]}`);
    else if (after.rows.length) fail(`${id} — кілька рядків: ${after.rows.join(', ')}`);
    else fail(`${id} — сайт отримав ok, але в «Заявках» рядка НЕМАЄ`);
  }

  // Старі порожні рядки прибирає власник (removeBlankLeadRowsApply), тож помилка — лише якщо додалися нові
  if (after.blankTotal > before.blankTotal)
    fail(`додалися порожні рядки: було ${before.blankTotal}, стало ${after.blankTotal}`);
  else if (after.blankTop.length)
    console.warn(
      `⚠ нових порожніх рядків немає, але лишилися старі: серед перших 20 — ${after.blankTop.length}, ` +
        `усього ${after.blankTotal}. Прибрати: removeBlankLeadRows у редакторі Apps Script`,
    );
  else console.log(`✓ порожніх рядків серед перших 20 немає (усього в «Заявках»: ${after.blankTotal})`);
} catch (e) {
  fail(`smoke:concurrency: ${(e as Error).message}`);
}
process.exit(failed ? 1 : 0);
