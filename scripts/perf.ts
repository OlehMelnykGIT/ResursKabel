/**
 * Швидкість сайту й одночасні запити. Нічого не записує: лише GET.
 *   npm run perf -- speed   кожна сторінка з sitemap, шрифти, скрипти, фото, відео: час і розмір
 *   npm run perf -- load    одночасні відвідувачі: 5 → 10 → 20
 *   npm run perf -- api     ціни й графік з Apps Script: по одному, далі 5 → 10 → 15 одночасно
 *   npm run perf            усе разом
 *
 *   PERF_STAGES     свої рівні для `load`, напр. PERF_STAGES=5,10,20,30
 *   PERF_URL        що міряти (за замовчуванням тестовий сайт https://test.resurskabel.com.ua)
 *   PUBLIC_GAS_URL  web app для `api` (з .env.local)
 *
 * Звіт — у консолі та perf-report.md. Код виходу 1 — якщо є помилки або перевищено межі.
 *
 * Навантаження навмисно мале: хостинг спільний із живим сайтом, а Apps Script має ліміт 30 одночасних
 * виконань на всіх, разом зі справжніми заявками. Щойно помилок понад 5% або p95 понад межу — зупиняємось.
 * Більше потоків з однієї адреси міряють уже не сайт, а захист хостингу: на 25–50 він відповідає 429/503 і не
 * пускає цю адресу ще кілька хвилин, а адреси хмарних сервісів вважає підозрілими й обмежує раніше (27.12.2026).
 * Швидкість запису заявок (пише в таблицю й Telegram) — окремо: npm run smoke:concurrency.
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import { env, loadEnv, withAction } from './lib/env';
import { overloaded, percentile, type Sample, summarize } from './lib/stats';

loadEnv();
const BASE = new URL(env('PERF_URL') || 'https://test.resurskabel.com.ua').origin;
const SITE = 'https://resurskabel.com.ua';
const GAS = env('PUBLIC_GAS_URL');
const MODES = ['speed', 'load', 'api'] as const;
const mode = process.argv[2];
if (mode && !(MODES as readonly string[]).includes(mode)) {
  console.error(`✘ perf: невідомий режим «${mode}» (${MODES.join(', ')} або без аргументу)`);
  process.exit(1);
}
// Чужі сайти не навантажуємо. Vercel — теж: він сприймає таке як атаку й показує перевірку браузера
if (!/^(localhost|127\.0\.0\.1|(test\.|www\.)?resurskabel\.com\.ua)$/.test(new URL(BASE).hostname)) {
  console.error(
    `✘ perf: PERF_URL — лише resurskabel.com.ua, test.resurskabel.com.ua або localhost, не ${BASE}`,
  );
  process.exit(1);
}

/** Межі: мс до кінця відповіді */
const PAGE_P95 = 1000;
const LOAD_P95 = 3000;
const API_P95 = 8000;
const LOAD_STAGES = (env('PERF_STAGES') || '5,10,20').split(',').map(Number);
if (LOAD_STAGES.some((n) => !Number.isInteger(n) || n < 1 || n > 50)) {
  console.error('✘ perf: PERF_STAGES — числа від 1 до 50 через кому');
  process.exit(1);
}
const LOAD_SECONDS = 8;
const API_STAGES = [5, 10, 15];

const report: string[] = [];
const problems: string[] = [];
const out = (line = '') => {
  console.log(line);
  report.push(line);
};
const problem = (line: string) => {
  problems.push(line);
  out(`- ⚠ ${line}`);
};
const kb = (b: number) => (b ? `${(b / 1024).toFixed(0)} КБ` : '—');
const errText = (e: unknown) => {
  const cause = (e as { cause?: { code?: string } }).cause;
  return cause?.code ?? (e as Error).message;
};

interface Hit extends Sample {
  /** Мілісекунди до перших байтів */
  ttfb: number;
  body: string;
  headers: Headers;
}
/** `bytes` — скільки прийшло мережею; 0, якщо відповідь стиснена, а розміру сервер не сказав. */
async function get(url: string, init?: RequestInit): Promise<Hit> {
  const t = performance.now();
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(30_000), ...init });
    const ttfb = performance.now() - t;
    const buf = Buffer.from(await r.arrayBuffer());
    const ms = performance.now() - t;
    const bytes =
      Number(r.headers.get('content-length')) || (r.headers.get('content-encoding') ? 0 : buf.length);
    return {
      ok: r.ok,
      ms,
      ttfb,
      bytes,
      body: buf.toString('utf8'),
      headers: r.headers,
      error: r.ok ? undefined : `HTTP ${r.status}`,
    };
  } catch (e) {
    return {
      ok: false,
      ms: performance.now() - t,
      ttfb: 0,
      bytes: 0,
      body: '',
      headers: new Headers(),
      error: errText(e),
    };
  }
}

const locs = (xml: string) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!);
const local = (u: string) => u.replace(SITE, BASE);
/** Адреси з sitemap (там завжди робочий домен) → на сайті, який міряємо */
async function sitemapPages(): Promise<string[]> {
  const index = await get(`${BASE}/sitemap-index.xml`);
  if (!index.ok) throw new Error(`${BASE}/sitemap-index.xml: ${index.error}`);
  const maps = await Promise.all(locs(index.body).map((u) => get(local(u))));
  const pages = maps.flatMap((m) => locs(m.body)).map(local);
  if (!pages.length) throw new Error('sitemap порожній');
  return pages;
}
/** Файли, на які посилається сторінка (без srcset: з нього браузер бере один варіант) */
const assetsOf = (html: string) => [
  ...new Set(
    [...html.matchAll(/(?:src|href|poster|data-src)="(\/(?:_astro|video)\/[^"]+)"/g)].map((m) => m[1]!),
  ),
];
const errorKinds = (samples: Sample[]) => {
  const kinds = new Map<string, number>();
  for (const s of samples) if (!s.ok) kinds.set(s.error!, (kinds.get(s.error!) ?? 0) + 1);
  return [...kinds].map(([k, n]) => `${k} ×${n}`).join(', ');
};
const path = (u: string) => decodeURIComponent(new URL(u).pathname);

/** Скільки файлів відкриває браузер разом зі сторінкою: чи не впирається одна людина в ліміт хостингу */
async function bursts(filesOf: Map<string, string[]>) {
  out('## Одна людина: сторінка й усі її файли разом');
  out();
  out('| Сторінка | Файлів | Помилок | Усе разом, мс |');
  out('| --- | ---: | ---: | ---: |');
  const notes: string[] = [];
  for (const [url, files] of [...filesOf].sort((a, b) => b[1].length - a[1].length).slice(0, 5)) {
    const t = performance.now();
    const hits = await Promise.all(
      [url, ...files].map((u) =>
        get(u, u.endsWith('.mp4') ? { headers: { Range: 'bytes=0-262143' } } : undefined),
      ),
    );
    const bad = hits.filter((h) => !h.ok).length;
    out(`| ${path(url)} | ${files.length} | ${bad} | ${Math.round(performance.now() - t)} |`);
    if (bad) notes.push(`${path(url)} з усіма файлами: помилок ${bad} (${errorKinds(hits)})`);
    await new Promise((r) => setTimeout(r, 1000));
  }
  out();
  notes.forEach(problem);
}

async function speed(pages: string[]) {
  out(`## Сторінки по одній (${pages.length})`);
  out();
  await get(BASE); // з'єднання (DNS, TLS) не рахуємо до першої сторінки
  const rows: { url: string; ttfb: number; ms: number; bytes: number }[] = [];
  const assets = new Set<string>();
  const filesOf = new Map<string, string[]>();
  for (const url of pages) {
    const tries = [await get(url), await get(url), await get(url)];
    const bad = tries.find((h) => !h.ok);
    if (bad) {
      problem(`${path(url)}: ${bad.error}`);
      continue;
    }
    rows.push({
      url,
      ttfb: percentile(
        tries.map((h) => h.ttfb),
        50,
      ),
      ms: percentile(
        tries.map((h) => h.ms),
        50,
      ),
      bytes: tries[0]!.bytes,
    });
    const files = assetsOf(tries[0]!.body).map((p) => BASE + p);
    filesOf.set(url, files);
    files.forEach((f) => assets.add(f));
  }
  const all = rows.map((r) => r.ms);
  const p95 = Math.round(percentile(all, 95));
  out(
    `Медіана ${Math.round(percentile(all, 50))} мс, p95 ${p95} мс, найдовша ${Math.round(percentile(all, 100))} мс.`,
  );
  if (p95 > PAGE_P95) problem(`сторінки: p95 ${p95} мс — понад ${PAGE_P95} мс`);
  out();
  out('| Найповільніші сторінки | Перші байти, мс | Уся сторінка, мс | Розмір HTML |');
  out('| --- | ---: | ---: | ---: |');
  for (const r of [...rows].sort((a, b) => b.ms - a.ms).slice(0, 10))
    out(`| ${path(r.url)} | ${Math.round(r.ttfb)} | ${Math.round(r.ms)} | ${kb(r.bytes)} |`);
  out();

  // Файли — по одному разу; відео лише перші 256 КБ, як робить браузер на старті
  out(`## Файли сторінок (${assets.size})`);
  out();
  const files: { url: string; hit: Hit }[] = [];
  const uncached: string[] = [];
  for (const url of assets) {
    const video = url.endsWith('.mp4');
    const hit = await get(url, video ? { headers: { Range: 'bytes=0-262143' } } : undefined);
    if (!hit.ok) problem(`${path(url)}: ${hit.error}`);
    else {
      files.push({ url, hit });
      // Імена з хешем: тиждень — мінімум, на Apache наш .htaccess дає рік
      const age = Number(/max-age=(\d+)/.exec(hit.headers.get('cache-control') ?? '')?.[1] ?? 0);
      if (age < 604_800) uncached.push(path(url));
    }
  }
  if (uncached.length)
    problem(
      `кеш браузера коротший за тиждень у ${uncached.length} з ${files.length} файлів (напр. ${uncached[0]}): ` +
        'панель хостингу → Налаштування сайту → Кешування',
    );
  out();
  out('| Тип | Файлів | Медіана, мс | p95, мс | Найбільший |');
  out('| --- | ---: | ---: | ---: | ---: |');
  const ext = (u: string) => path(u).split('.').pop()!;
  for (const type of [...new Set(files.map((f) => ext(f.url)))].sort()) {
    const list = files.filter((f) => ext(f.url) === type);
    const times = list.map((f) => f.hit.ms);
    const size = type === 'mp4' ? 'перші 256 КБ' : kb(Math.max(...list.map((f) => f.hit.bytes)));
    out(
      `| ${type} | ${list.length} | ${Math.round(percentile(times, 50))} | ${Math.round(percentile(times, 95))} | ${size} |`,
    );
  }
  out();
  await bursts(filesOf);
}

/** `users` потоків без пауз: кожен бере наступну сторінку, щойно отримав попередню */
async function stage(users: number, next: () => string, until: () => boolean): Promise<[Sample[], number]> {
  const samples: Sample[] = [];
  const t = performance.now();
  await Promise.all(
    Array.from({ length: users }, async () => {
      while (!until()) {
        const { ok, ms, bytes, error } = await get(next());
        samples.push({ ok, ms, bytes, error });
      }
    }),
  );
  return [samples, performance.now() - t];
}

const tableHead = (first: string) => {
  out(`| ${first} | Запитів | Помилок | За секунду | Медіана, мс | p95, мс | Найдовша, мс |`);
  out('| ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
};
/** Рядок таблиці; true — далі не навантажуємо */
function row(
  label: number,
  samples: Sample[],
  wall: number,
  limit: number,
  what: string,
  notes: string[],
): boolean {
  const s = summarize(samples, wall);
  out(`| ${label} | ${s.count} | ${s.errors} | ${s.rps} | ${s.p50} | ${s.p95} | ${s.max} |`);
  if (s.errors)
    notes.push(`${what}, ${label} одночасно: помилок ${s.errors} із ${s.count} (${errorKinds(samples)})`);
  if (s.p95 > limit) notes.push(`${what}, ${label} одночасно: p95 ${s.p95} мс — понад ${limit} мс`);
  return overloaded(s, limit);
}

async function load(pages: string[]) {
  out('## Одночасні відвідувачі');
  out();
  out(
    `Кожен без пауз відкриває сторінку за сторінкою, ${LOAD_SECONDS} с на рівень. Жива людина робить запит раз на 10–30 с,`,
  );
  out('тож 20 таких потоків — це сотні людей на сайті водночас.');
  out();
  tableHead('Потоків');
  const notes: string[] = [];
  let i = 0;
  for (const users of LOAD_STAGES) {
    const end = performance.now() + LOAD_SECONDS * 1000;
    const [samples, wall] = await stage(
      users,
      () => pages[i++ % pages.length]!,
      () => performance.now() > end,
    );
    if (row(users, samples, wall, LOAD_P95, 'сторінки', notes)) {
      notes.push(`навантаження зупинено на ${users} потоках`);
      break;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  out();
  notes.forEach(problem);
}

async function api() {
  out('## Таблиця (Apps Script)');
  out();
  if (!GAS) return problem('PUBLIC_GAS_URL не задано — ціни й графік не міряли');
  const call = async (action: string): Promise<Sample> => {
    const h = await get(withAction(GAS, action));
    // Apps Script віддає й помилки з кодом 200, тож дивимось на вміст
    const ok = h.ok && h.body.trimStart().startsWith('{') && !/^\s*\{\s*"ok"\s*:\s*false/.test(h.body);
    return { ok, ms: h.ms, bytes: h.bytes, error: ok ? undefined : (h.error ?? 'неправильна відповідь') };
  };
  const notes: string[] = [];
  for (const action of ['prices', 'status']) {
    const list: Sample[] = [];
    for (let i = 0; i < 5; i++) list.push(await call(action));
    const s = summarize(list, 1);
    out(
      `- ${action === 'prices' ? 'Ціни' : 'Графік'}, 5 разів по одному: медіана ${s.p50} мс, найдовше ${s.max} мс.`,
    );
    if (s.errors) notes.push(`${action}: помилок ${s.errors} (${errorKinds(list)})`);
  }
  out();
  tableHead('Одночасно');
  for (const n of API_STAGES) {
    const t = performance.now();
    const samples = await Promise.all(Array.from({ length: n }, (_, k) => call(k % 2 ? 'status' : 'prices')));
    if (row(n, samples, performance.now() - t, API_P95, 'Apps Script', notes)) break;
    await new Promise((r) => setTimeout(r, 3000));
  }
  out();
  notes.forEach(problem);
}

out(`# Швидкість: ${BASE}`);
out();
out(`${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC. Час залежить від відстані до сервера.`);
out();
try {
  const pages = mode === 'api' ? [] : await sitemapPages();
  if (!mode || mode === 'speed') await speed(pages);
  if (!mode || mode === 'load') await load(pages);
  if (!mode || mode === 'api') await api();
} catch (e) {
  problem(errText(e));
}
out(problems.length ? `**Зауважень: ${problems.length}**` : '**✓ Помилок немає, усі межі витримано**');
writeFileSync('perf-report.md', report.join('\n') + '\n');
if (process.env.GITHUB_STEP_SUMMARY)
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, report.join('\n') + '\n');
process.exit(problems.length ? 1 : 0);
