/**
 * Відповідь Apps Script `PUBLIC_GAS_URL?action=prices` — контракт API (apps-script/README.md, розділ «Контракт API»).
 * Одна схема для збірки (scripts/sync-prices.ts) і для `npm run gas:smoke`.
 * Браузерний оновлювач (src/scripts/prices-live.ts) перевіряє ті самі поля без Zod, щоб не тягнути його в бандл.
 *
 * Внутрішній формат сайту (content/prices.json, prices-schema.ts) лишається своїм; toPricesData() перекладає.
 */
import { z } from 'astro/zod';
import type { PricesData } from './prices-schema';

const l10n = z.object({ uk: z.string(), ru: z.string() });
const money = z.number().positive().nullable();

export const gasPriceItemSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  group: z.string().regex(/^[a-z0-9-]+$/),
  name: l10n,
  price: money,
  priceFrom: money,
  priceTo: money,
  note: l10n,
  sort: z.number(),
  home: z.boolean(),
  /** Розширення контракту: «На картці» — ціна цієї позиції на картці послуги. Старий бекенд може не віддавати. */
  card: z.boolean().optional(),
});

export const gasPricesSchema = z.object({
  ok: z.literal(true),
  /** ISO 8601 з поясом Києва: 2026-12-16T09:30:00+02:00 */
  updatedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[+-]\d{2}:\d{2}|Z)$/),
  groups: z.array(z.object({ slug: z.string().min(1), name: l10n, sort: z.number() })),
  items: z.array(gasPriceItemSchema),
});

export const gasStatusSchema = z.object({
  ok: z.literal(true),
  open: z.boolean(),
  nextOpen: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .nullable(),
  tz: z.string(),
});

export type GasPrices = z.infer<typeof gasPricesSchema>;

/** Дата за Києвом (РРРР-ММ-ДД) з ISO-рядка Apps Script. Бекенд віддає час уже з київським зсувом. */
export function kyivDate(iso: string): string {
  if (/[+-]\d{2}:\d{2}$/.test(iso)) return iso.slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' }).format(new Date(iso));
}

/** Контракт API → внутрішній формат content/prices.json. API віддає лише видимі позиції. */
export function toPricesData(g: GasPrices, comment?: string): PricesData {
  return {
    ...(comment ? { _comment: comment } : {}),
    updatedAt: kyivDate(g.updatedAt),
    updatedAtIso: g.updatedAt,
    items: g.items.map((i) => ({
      id: i.id,
      group: i.group,
      name: { uk: i.name.uk.trim(), ru: (i.name.ru || i.name.uk).trim() },
      price: i.price,
      price_from: i.price === null ? i.priceFrom : null,
      price_to: i.price === null ? i.priceTo : null,
      note: { uk: i.note.uk.trim(), ru: (i.note.ru || i.note.uk).trim() },
      sort: i.sort,
      visible: true,
      home: i.home,
      card: i.card ?? false,
    })),
  };
}
