/**
 * Графік роботи з Google Таблиці → content/schedule.json (перед кожною збіркою, як і прайс).
 *
 *   PUBLIC_GAS_URL?action=status → schedule (аркуш «Налаштування», B3:C9) → content/schedule.json
 *
 * Збірка НЕ падає: таблиця недоступна чи графік незвичний (різні години за днями) — попередження й файл, що є.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnv, env, ROOT, withAction } from './lib/env';
import { gasScheduleSchema, toSiteSchedule, type SiteSchedule } from '../src/lib/schedule-data';

const FILE = resolve(ROOT, 'content/schedule.json');
const text = readFileSync(FILE, 'utf8');
const current = JSON.parse(text) as SiteSchedule;
const show = (s: SiteSchedule) => `${s.days} ${s.from}–${s.to}`;

function fallback(reason: string): never {
  console.warn(`⚠ Графік: ЗАПАСНИЙ файл (${reason}) — ${show(current)}`);
  process.exit(0);
}

loadEnv();
const GAS = env('PUBLIC_GAS_URL');
if (!GAS) fallback('PUBLIC_GAS_URL не задано');

let body: { ok?: boolean; schedule?: unknown };
try {
  const res = await fetch(withAction(GAS, 'status'), { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) fallback(`Apps Script відповів ${res.status}`);
  body = (await res.json()) as typeof body;
} catch (e) {
  fallback(`не вдалося отримати графік (${(e as Error).message})`);
}
if (body.schedule === undefined) fallback('стара версія Apps Script не віддає графік — потрібен gas:push');
const week = gasScheduleSchema.safeParse(body.schedule);
if (!week.success) fallback('відповідь таблиці не за контрактом');
const next = toSiteSchedule(week.data);
if (!next)
  fallback(
    'у «Налаштуваннях» різні години за днями або дні не Пн–Нд / Пн–Пт / Пн–Сб: сайт такого не показує',
  );

const out = JSON.stringify({ _comment: current._comment, ...next }, null, 2) + '\n';
if (out !== text) writeFileSync(FILE, out);
console.log(
  `✓ Графік: з таблиці (${show(next)}; content/schedule.json ${out === text ? 'без змін' : 'оновлено'})`,
);
