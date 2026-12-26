/**
 * Графік роботи сайту — content/schedule.json. Його джерело — аркуш «Налаштування» таблиці (той самий графік
 * використовує CRM): scripts/sync-schedule.ts забирає його через `?action=status` перед збіркою.
 */
import { z } from 'astro/zod';
import raw from '../../content/schedule.json' with { type: 'json' };
import { DAYS_BY_KEY } from './schedule.ts';

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'час у форматі 08:00');

export const siteScheduleSchema = z
  .object({
    _comment: z.string().optional(),
    /** Дні роботи — одне значення для обох мов (підписи — schedule.days в i18n) */
    days: z.enum(['mo-su', 'mo-fr', 'mo-sa']),
    from: hhmm,
    to: hhmm,
  })
  .strict()
  .refine((s) => s.from < s.to, { message: 'початок має бути раніше за кінець' });
export type SiteSchedule = z.infer<typeof siteScheduleSchema>;

/** Пн…Нд з `?action=status`: години або null (вихідний). */
export const gasScheduleSchema = z.array(z.object({ from: hhmm, to: hhmm }).nullable()).length(7);

/**
 * Графік таблиці → формат сайту. null — сайт такого показати не вміє: він має один рядок
 * «Пн – Нд / Пн – Пт / Пн – Сб, від–до», а в таблиці години різні за днями або інший набір днів.
 */
export function toSiteSchedule(week: z.infer<typeof gasScheduleSchema>): SiteSchedule | null {
  const open = week.flatMap((d, i) => (d ? [{ ...d, day: i + 1 }] : []));
  const first = open[0];
  if (!first || open.some((d) => d.from !== first.from || d.to !== first.to)) return null;
  const key = Object.keys(DAYS_BY_KEY).find((k) => DAYS_BY_KEY[k]!.join() === open.map((d) => d.day).join());
  const res = siteScheduleSchema.safeParse({ days: key, from: first.from, to: first.to });
  return res.success ? res.data : null;
}

export const SCHEDULE: SiteSchedule = siteScheduleSchema.parse(raw);
