/**
 * npm run smoke:concurrency — живий тест приймання заявок на бойовому web app (входить у verify:live).
 *   1. 3 одиночні SMOKE-заявки без фото з різних номерів, по одній: кожна ≤ 3 с (падає, якщо понад 5 с);
 *   2. 1 заявка з 1 фото: ≤ 8 с (падає, якщо понад 12 с);
 *   3. 10 одночасних з 10 різних номерів: усі ok, номери унікальні;
 *   4. 6 одночасних з одного номера: рівно 3 ok і 3 rate;
 *   5. до 90 с: кожен номер з ok є в «Заявках» рівно один раз, у «Вхідних» — «перенесено», нових порожніх рядків немає.
 * Пише в таблицю 17 рядків «Спам» з [SMOKE] і 17 повідомлень «🧪 SMOKE» у Telegram.
 * SMOKE-заявки мають окремий загальний ліміт (40 за 10 хв), ліміт справжніх (15) не зачіпають. Повторний прогін — не раніше ніж за 10 хв.
 * Стан перевіряє GET ?action=status&id=…&key=… (відповідає лише про заявки [SMOKE], без доступу до таблиці).
 */
import { randomInt, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { env, loadEnv, withAction } from './lib/env';

loadEnv();
const GAS = env('PUBLIC_GAS_URL');
const KEY = env('PUBLIC_FORM_KEY');
// Окремий секрет для тестових заявок (Script Properties SMOKE_KEY, у .env.local — без PUBLIC_, у сайт не потрапляє)
const SMOKE_KEY = env('SMOKE_KEY');
if (!GAS || !KEY || SMOKE_KEY.length < 16) {
  console.error(
    '✘ smoke:concurrency: потрібні PUBLIC_GAS_URL, PUBLIC_FORM_KEY і SMOKE_KEY (≥ 16 символів, те саме, що в Script Properties)',
  );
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
  inbox: string[];
  blankTotal: number;
  blankTop: number[];
}
interface Sent {
  res: LeadRes;
  ms: number;
  label: string;
}

const run = String(randomInt(1, 10_000)).padStart(4, '0');
const phone = (i: number) => `+3809${run}${String(i).padStart(4, '0')}`.slice(0, 13);
const jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#c87533' } })
  .jpeg({ quality: 70 })
  .toBuffer();

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(120_000), ...init });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()) as T;
}

async function send(label: string, tel: string, withPhoto = false): Promise<Sent> {
  const t = Date.now();
  const res = await json<LeadRes>(GAS, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      action: 'lead',
      key: KEY,
      smoke: true,
      smokeKey: SMOKE_KEY,
      lang: 'uk',
      page: '/smoke',
      utm: { source: 'smoke' },
      type: 'person',
      name: 'SMOKE',
      phone: tel,
      group: 'pryiom-kabeliu',
      weight: '1',
      comment: `npm run smoke:concurrency ${run} · ${label}`,
      photos: withPhoto ? [{ name: 'smoke.jpg', mime: 'image/jpeg', data: jpeg.toString('base64') }] : [],
      submissionId: 'smoke-' + randomUUID(),
    }),
  }).catch((e: Error): LeadRes => ({ ok: false, error: e.message }));
  return { res, ms: Date.now() - t, label };
}

async function status(id: string): Promise<RowStatus> {
  const s = await json<RowStatus>(
    `${withAction(GAS, 'status')}&id=${encodeURIComponent(id)}&key=${encodeURIComponent(KEY)}`,
  );
  if (!s.ok || !Array.isArray(s.rows) || !Array.isArray(s.inbox))
    throw new Error(`?action=status&id=…: ${s.error ?? 'стара версія Apps Script — потрібен gas:push'}`);
  return s;
}

let failed = false;
const fail = (msg: string) => {
  failed = true;
  console.error(`✘ ${msg}`);
};
const sec = (ms: number) => (ms / 1000).toFixed(1) + ' с';
const show = (s: Sent) => console.log(`  ${s.label}: ${s.res.ok ? s.res.id : s.res.error} (${sec(s.ms)})`);
/** Час відповіді: ≤ target — ✓, до hard — ⚠, понад hard — ✘. */
function timing(s: Sent, target: number, hard: number) {
  if (!s.res.ok) return fail(`${s.label}: ${s.res.error}`);
  if (s.ms > hard) fail(`${s.label}: ${sec(s.ms)} — понад ${sec(hard)}`);
  else if (s.ms > target) console.warn(`⚠ ${s.label}: ${sec(s.ms)} — понад ціль ${sec(target)}`);
  else console.log(`✓ ${s.label}: ${sec(s.ms)}`);
}

const report: string[] = [];
try {
  const before = await status('-');
  const okIds: { id: string; at: number }[] = [];
  const keep = (s: Sent) => s.res.ok && s.res.id && okIds.push({ id: s.res.id, at: Date.now() });

  // 1. По одній, без фото
  for (let i = 1; i <= 3; i++) {
    const s = await send(`одна без фото #${i}`, phone(i));
    timing(s, 3000, 5000);
    keep(s);
    // Неправильний SMOKE_KEY → web app ігнорує smoke і приймає заявку як справжню: зупиняємось одразу
    if (i === 1 && s.res.ok && s.res.id) {
      const st = await status(s.res.id);
      if (!st.found && !st.inbox.length)
        throw new Error(
          `${s.res.id}: web app не бачить її як SMOKE-заявку. Або SMOKE_KEY у .env.local не збігається зі ` +
            'Script Properties (тоді вона прийнята як справжня — позначте «Спам»), або її не записано у «Вхідні» ' +
            '(тоді в Telegram «НЕ ЗАПИСАНО», а в «Журналі» — ERROR «Запис заявки»). Перевірте «Журнал».',
        );
    }
    report.push(`одна без фото #${i}: ${sec(s.ms)}`);
  }
  // 2. З фото
  const p = await send('одна з 1 фото', phone(4), true);
  timing(p, 8000, 12000);
  keep(p);
  report.push(`з 1 фото: ${sec(p.ms)}`);

  // 3. 10 одночасних з різних номерів
  const t10 = Date.now();
  const ten = await Promise.all(
    Array.from({ length: 10 }, (_, i) => send(`одночасна ${i + 1}/10`, phone(10 + i))),
  );
  ten.forEach(show);
  ten.forEach(keep);
  const tenIds = ten.flatMap((s) => (s.res.ok ? [s.res.id ?? ''] : []));
  const slowest = Math.max(...ten.map((s) => s.ms));
  if (tenIds.length === 10 && new Set(tenIds).size === 10)
    console.log(`✓ 10 одночасних: усі ok, номери унікальні, найповільніша ${sec(slowest)}`);
  else fail(`10 одночасних: ok ${tenIds.length}, унікальних ${new Set(tenIds).size}`);
  report.push(`10 одночасних: найповільніша ${sec(slowest)} (від старту ${sec(Date.now() - t10)})`);

  // 4. Ліміт на номер
  const same = phone(99);
  const six = await Promise.all(Array.from({ length: 6 }, (_, i) => send(`один номер ${i + 1}/6`, same)));
  six.forEach(show);
  six.forEach(keep);
  const sixOk = six.filter((s) => s.res.ok).length;
  const sixRate = six.filter((s) => s.res.error === 'rate').length;
  if (sixOk === 3 && sixRate === 3) console.log('✓ ліміт на номер: 3 ok, 3 rate');
  else fail(`ліміт на номер: ${sixOk} ok, ${sixRate} rate — очікували 3 і 3`);

  // 5. Перенесення в «Заявки» — до 90 с від останньої відповіді; поза графіком minuteTick працює раз на 10 хв
  const { open } = await json<{ open?: boolean }>(withAction(GAS, 'status'));
  const waitS = open === false ? 660 : 90;
  if (open === false) console.log('  зараз поза графіком: заявки переносяться раз на 10 хв, чекаю до 11 хв');
  const allIds = okIds.map((x) => x.id);
  if (new Set(allIds).size !== allIds.length) fail(`номери повторюються: ${allIds.join(', ')}`);
  const deadline = Date.now() + waitS * 1000;
  const pending = new Map(okIds.map((x) => [x.id, x.at]));
  const movedIn: number[] = [];
  let after = before;
  // Опитуємо всі номери паралельно: один запит status — 2–3 с, а по черзі 17 номерів не вкладались у 90 с
  // і тест помилково казав «не в «Заявках»» (24.12 14:34).
  const check = async (id: string, at: number) => {
    const s = await status(id).catch(() => null);
    if (!s) return;
    after = s;
    if (s.rows.length > 1) {
      fail(`${id} — кілька рядків у «Заявках»: ${s.rows.join(', ')}`);
      pending.delete(id);
    } else if (s.rows.length === 1 && s.inbox.length === 1 && s.inbox[0] === 'перенесено') {
      movedIn.push(Date.now() - at);
      pending.delete(id);
    }
  };
  while (pending.size && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, open === false ? 30_000 : 5000));
    await Promise.all([...pending].map(([id, at]) => check(id, at)));
  }
  for (const id of pending.keys()) {
    const s = await status(id);
    fail(
      `${id} — за ${waitS} с не в «Заявках» (рядків ${s.rows.length}, «Вхідні»: ${s.inbox.join(', ') || 'немає'})`,
    );
  }
  if (movedIn.length)
    console.log(
      `✓ у «Заявках» рівно по одному рядку: ${movedIn.length} заявок, найдовше ${sec(Math.max(...movedIn))}`,
    );
  report.push(
    `до появи в «Заявках»: до ${sec(Math.max(0, ...movedIn))} (точність — ${open === false ? 30 : 5} с опитування)`,
  );

  // Старі порожні рядки прибирає власник (removeBlankLeadRowsApply), тож помилка — лише якщо додалися нові
  if (after.blankTotal > before.blankTotal)
    fail(`додалися порожні рядки: було ${before.blankTotal}, стало ${after.blankTotal}`);
  else console.log(`✓ нових порожніх рядків немає (усього в «Заявках»: ${after.blankTotal})`);
  console.log('\nЗаміри:\n  ' + report.join('\n  '));
} catch (e) {
  fail(`smoke:concurrency: ${(e as Error).message}`);
}
process.exit(failed ? 1 : 0);
