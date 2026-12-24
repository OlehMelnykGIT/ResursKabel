/**
 * Свіжі ціни без перезбірки сайту.
 *
 * 1. Позначка «Уточнюйте актуальну ціну за телефоном» перераховується за поточною датою
 *    (сторінка могла бути зібрана давно).
 * 2. Якщо задано PUBLIC_GAS_URL — тягнемо прайс з Google Таблиці (`?action=prices`, контракт —
 *    src/lib/prices-api.ts) і, якщо його дата новіша за дату збірки, оновлюємо числа й дату.
 *    Нові позиції не додаються (лише HTML після перезбірки). Будь-яка помилка — мовчки лишаємо ціни зі збірки.
 */
import { formatDate, formatPrice, type PriceLike } from '~/lib/price';
import { isStale } from '~/lib/prices-stale';

interface LiveItem extends PriceLike {
  id: string;
}
interface LivePrices {
  /** РРРР-ММ-ДД за Києвом */
  updatedAt: string;
  /** Повний час з таблиці (ISO з поясом) */
  updatedAtIso: string;
  items: LiveItem[];
}
/** Відповідь API (лише поля, які тут потрібні). API віддає тільки видимі позиції. */
interface ApiItem {
  id: string;
  price: number | null;
  priceFrom: number | null;
  priceTo: number | null;
  note: { uk: string; ru: string };
}

// window.rkGasUrl — лише для e2e-тестів (tests/e2e/prices.spec.ts)
const GAS = ((window as { rkGasUrl?: string }).rkGasUrl ?? import.meta.env.PUBLIC_GAS_URL ?? '').trim();
const CACHE_KEY = 'rk-prices-v2';
const CACHE_MS = 5 * 60 * 1000;
// 2026-12-16T09:30:00+02:00 — київський час, тож перші 10 символів = дата за Києвом
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?[+-]\d{2}:\d{2}$/;

const lang = document.documentElement.lang === 'ru' ? 'ru' : 'uk';
const roots = [...document.querySelectorAll<HTMLElement>('[data-prices-updated]')];

const isNum = (v: unknown) => v === null || (typeof v === 'number' && v > 0 && Number.isFinite(v));
function valid(d: unknown): d is { ok: true; updatedAt: string; items: ApiItem[] } {
  if (!d || typeof d !== 'object') return false;
  const o = d as Record<string, unknown>;
  if (o.ok !== true || typeof o.updatedAt !== 'string' || !ISO.test(o.updatedAt) || !Array.isArray(o.items))
    return false;
  return o.items.every((it: Record<string, unknown>) => {
    const note = it?.note as Record<string, unknown> | undefined;
    return (
      typeof it?.id === 'string' &&
      isNum(it.price) &&
      isNum(it.priceFrom) &&
      isNum(it.priceTo) &&
      typeof note?.uk === 'string' &&
      typeof note?.ru === 'string'
    );
  });
}

/** Контракт API → те, що малює renderCell (формат content/prices.json). */
function toLive(d: { updatedAt: string; items: ApiItem[] }): LivePrices {
  return {
    updatedAt: d.updatedAt.slice(0, 10),
    updatedAtIso: d.updatedAt,
    items: d.items.map((i) => ({
      id: i.id,
      price: i.price,
      price_from: i.price === null ? i.priceFrom : null,
      price_to: i.price === null ? i.priceTo : null,
      note: i.note,
    })),
  };
}

function markStale(date: string) {
  const stale = isStale(date);
  for (const root of roots) root.querySelector('[data-prices-stale]')?.classList.toggle('hidden', !stale);
}

function setDate(date: string, iso = '') {
  for (const root of roots) {
    root.dataset.pricesUpdated = date;
    if (iso) root.dataset.pricesUpdatedAt = iso;
    const el = root.querySelector<HTMLElement>('[data-prices-date]');
    if (el?.dataset.label) el.textContent = el.dataset.label.replace('{date}', formatDate(date));
  }
}

const span = (cls: string, text: string) => {
  const s = document.createElement('span');
  s.className = cls;
  s.textContent = text;
  return s;
};

/** Класи як у розмітці: PriceTable (таблиця / картка), головна (темне тло). */
const STYLES: Record<string, { num: string; unit: string; text: string }> = {
  '': {
    num: 'font-semibold text-graphite tabular',
    unit: 'text-sm text-steel-ink',
    text: 'font-semibold text-copper-ink',
  },
  card: {
    num: 'font-display text-xl font-semibold text-graphite tabular',
    unit: 'text-sm text-steel-ink',
    text: 'font-display text-lg font-semibold text-copper-ink',
  },
  // Картка послуги на головній (ServiceCard): усе одним стилем
  svc: {
    num: 'font-display text-lg font-semibold text-graphite tabular',
    unit: 'font-display text-lg font-semibold text-graphite',
    text: 'font-display text-lg font-semibold text-graphite',
  },
  dark: {
    num: 'font-display font-semibold text-copper-light tabular',
    unit: 'text-sm text-steel',
    text: 'font-display font-semibold text-copper-light',
  },
};

function renderCell(cell: HTMLElement, item: LiveItem) {
  const p = formatPrice(item, lang);
  const st = STYLES[cell.dataset.priceCell ?? ''] ?? STYLES['']!;
  if (p.isNumeric) {
    cell.replaceChildren(span(st.num, p.value), document.createTextNode(' '), span(st.unit, p.unit));
  } else {
    cell.replaceChildren(span(st.text, p.value));
  }
}

function apply(data: LivePrices) {
  // Порівнюємо повний час: зміна ціни вдень після ранкової збірки теж має з'явитися.
  // Якщо збірка знає лише дату (прайс правили вручну) — беремо початок того дня за Києвом.
  const builtIso = roots[0]?.dataset.pricesUpdatedAt || '';
  const builtDate = roots[0]?.dataset.pricesUpdated ?? '';
  const builtMs = Date.parse(builtIso || (builtDate ? builtDate + 'T00:00:00+02:00' : ''));
  const liveMs = Date.parse(data.updatedAtIso);
  if (Number.isFinite(builtMs) && !(liveMs > builtMs)) return;
  const byId = new Map(data.items.map((i) => [i.id, i]));
  for (const row of document.querySelectorAll<HTMLElement>('[data-price-id]')) {
    const item = byId.get(row.dataset.priceId!);
    const cell = row.querySelector<HTMLElement>('[data-price-cell]');
    if (item && cell) renderCell(cell, item);
  }
  // Калькулятор на сторінках цін (PriceCalc.astro)
  document.dispatchEvent(new CustomEvent('rk:prices', { detail: data.items }));
  setDate(data.updatedAt, data.updatedAtIso);
  markStale(data.updatedAt);
}

async function load(): Promise<LivePrices | null> {
  try {
    const hit = JSON.parse(sessionStorage.getItem(CACHE_KEY) ?? 'null');
    if (hit && Date.now() - hit.t < CACHE_MS && valid(hit.d)) return toLive(hit.d);
  } catch {
    /* немає sessionStorage */
  }
  const ctrl = new AbortController();
  // Прайс зазвичай віддається з кешу таблиці за 1–2 с; без кешу — до ~7 с, тож запас 15 с.
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const url = `${GAS}${GAS.includes('?') ? '&' : '?'}action=prices`;
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    const d: unknown = await res.json();
    if (!valid(d)) return null;
    try {
      sessionStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), d }));
    } catch {
      /* переповнено */
    }
    return toLive(d);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

if (roots.length) {
  markStale(roots[0]!.dataset.pricesUpdated ?? '');
  if (GAS) {
    const run = () => load().then((d) => d && apply(d));
    if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 3000 });
    else setTimeout(run, 1500);
  }
}
