/**
 * Формат прайсу — однаковий у content/prices.json, у відповіді Apps Script
 * (`PUBLIC_GAS_URL?action=prices`) і в браузерному оновлювачі цін.
 * Без залежностей від Astro: файл імпортують і збірка, і scripts/sync-prices.ts.
 */
import { z } from 'astro/zod';

const text = z.string().trim();
const money = z.number().positive().nullable();

export const priceItemSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/, 'id: латиниця, цифри, дефіс'),
    group: z.string().regex(/^[a-z0-9-]+$/),
    name: z.object({ uk: text.min(1), ru: text.min(1) }).strict(),
    price: money,
    price_from: money,
    price_to: money,
    note: z.object({ uk: text, ru: text }).strict(),
    sort: z.number(),
    visible: z.boolean(),
    home: z.boolean(),
    /** «на_картці»: ціна цієї позиції — на картці послуги (головна позиція групи) */
    card: z.boolean().default(false),
  })
  .strict()
  .refine((p) => p.price === null || (p.price_from === null && p.price_to === null), {
    message: 'або «ціна», або «ціна_від»–«ціна_до», не обидва',
  })
  .refine((p) => p.price_from === null || p.price_to === null || p.price_from <= p.price_to, {
    message: '«ціна_від» більша за «ціна_до»',
  });

export const pricesSchema = z
  .object({
    _comment: z.string().optional(),
    updatedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'дата оновлення у форматі РРРР-ММ-ДД'),
    /** Повний час оновлення з таблиці (ISO з поясом) — щоб браузер помічав зміни того самого дня. */
    updatedAtIso: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[+-]\d{2}:\d{2}|Z)$/)
      .optional(),
    items: z.array(priceItemSchema).min(1),
  })
  .strict()
  .superRefine((d, ctx) => {
    const seen = new Set<string>();
    for (const it of d.items) {
      if (seen.has(it.id)) ctx.addIssue({ code: 'custom', message: `id «${it.id}» повторюється` });
      seen.add(it.id);
    }
  });

export type PriceItem = z.infer<typeof priceItemSchema>;
export type PricesData = z.infer<typeof pricesSchema>;

export { PRICES_STALE_DAYS, isStale } from './prices-stale';
