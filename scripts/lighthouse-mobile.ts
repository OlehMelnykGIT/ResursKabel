/**
 * npm run lighthouse:mobile — бюджет головної на телефоні (Lighthouse, mobile, симуляція 4G / Moto G Power).
 *   Performance ≥ 90, CLS < 0.05, JS головної ≤ 25 КБ gzip (передано по мережі, без сторонніх доменів).
 *   BASE_URL=… (за замовчуванням — production), LH_PATH=/ru/ — інша сторінка.
 *   LH_WARN_ONLY=1 — не падати, лише попередити (так у CI: оцінка Lighthouse «плаває» між запусками).
 * Lighthouse береться через npx (у залежності проєкту не додається), браузер — встановлений Chrome.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BASE = (process.env.BASE_URL || 'https://resurs-kabel.vercel.app').replace(/\/$/, '');
const url = BASE + (process.env.LH_PATH || '/');
const BUDGET = { performance: 90, cls: 0.05, jsKb: 25 };
const warnOnly = process.env.LH_WARN_ONLY === '1';

const out = join(mkdtempSync(join(tmpdir(), 'lh-')), 'report.json');
console.log(`Lighthouse (mobile): ${url}`);
execFileSync(
  'npx',
  [
    '-y',
    'lighthouse@12',
    url,
    '--form-factor=mobile',
    '--only-categories=performance',
    '--output=json',
    `--output-path=${out}`,
    '--quiet',
    '--chrome-flags=--headless=new --no-sandbox',
  ],
  { stdio: ['ignore', 'inherit', 'inherit'] },
);

type Req = { url: string; resourceType?: string; transferSize?: number };
const lhr = JSON.parse(readFileSync(out, 'utf8'));
if (lhr.runtimeError) console.warn(`⚠ Lighthouse: ${lhr.runtimeError.code} — ${lhr.runtimeError.message}`);
for (const id of ['largest-contentful-paint', 'total-blocking-time']) {
  const m = lhr.audits[id]?.errorMessage;
  if (m) console.warn(`⚠ ${id}: ${m}`);
}
const perf = Math.round(lhr.categories.performance.score * 100);
const cls = lhr.audits['cumulative-layout-shift'].numericValue as number;
const lcp = lhr.audits['largest-contentful-paint'].numericValue as number;
const host = new URL(url).host;
const reqs: Req[] = lhr.audits['network-requests'].details.items;
const js = reqs.filter((r) => r.resourceType === 'Script' && new URL(r.url).host === host);
const jsKb = js.reduce((s, r) => s + (r.transferSize ?? 0), 0) / 1024;
const mp4 = reqs.filter((r) => /\.mp4(\?|$)/.test(r.url));

const rows: [string, string, boolean][] = [
  ['Performance', `${perf} (≥ ${BUDGET.performance})`, perf >= BUDGET.performance],
  ['CLS', `${cls.toFixed(3)} (< ${BUDGET.cls})`, cls < BUDGET.cls],
  [
    'JS свого домену, gzip',
    `${jsKb.toFixed(1)} КБ у ${js.length} файлах (≤ ${BUDGET.jsKb})`,
    jsKb <= BUDGET.jsKb,
  ],
  ['Запитів .mp4 при завантаженні', String(mp4.length), mp4.length === 0],
];
const ms = (id: string) => Math.round(lhr.audits[id].numericValue as number);
console.log(
  `FCP ${ms('first-contentful-paint')} мс · LCP ${Math.round(lcp)} мс · TBT ${ms('total-blocking-time')} мс · SI ${ms('speed-index')} мс`,
);
const shifts = lhr.audits['layout-shifts']?.details?.items ?? [];
for (const s of shifts.slice(0, 3)) {
  console.log(`  зсув ${Number(s.score).toFixed(3)}: ${s.node?.selector ?? s.node?.snippet ?? '?'}`);
}
for (const [k, v, ok] of rows) console.log(`${ok ? '✓' : '✗'} ${k}: ${v}`);
const failed = rows.filter(([, , ok]) => !ok);
if (failed.length) {
  const msg = `Бюджет головної перевищено: ${failed.map(([k]) => k).join(', ')}`;
  if (warnOnly) console.warn(`⚠ ${msg} (LH_WARN_ONLY=1 — не блокуємо)`);
  else {
    console.error(`✗ ${msg}`);
    process.exit(1);
  }
}
